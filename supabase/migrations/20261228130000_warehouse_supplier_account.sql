begin;

-- Warehouse supplier account: what was bought from each supplier (posted receipt lines), what was paid and on which line.
-- Payments are stored per receipt LINE. A payment on a whole document is just several line allocations made by the screen,
-- so "pay the whole receipt" and "pay for one item" use one mechanism and the statement always shows the same per-line truth.
-- Nothing is stored twice: the amount owed is receipt value minus posted allocations (there is no separate balance table to drift).
-- Reuses the immutability triggers of the beneficiary account. Rollback: drop the two tables, the view and the four functions;
-- the previous post_reversal body is in 20261227100000_warehouse_beneficiary_account.sql.

create table warehouse.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  supplier_party_id uuid not null references warehouse.parties(id) on delete restrict,
  payment_date date not null,
  notes text check(notes is null or (notes=btrim(notes) and char_length(notes)<=2000)),
  total_amount numeric not null check(total_amount>0),
  status text not null default 'posted' check(status in ('posted','cancelled')),
  operation_id uuid not null unique,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  actor_device_id uuid not null,
  created_at timestamptz not null default statement_timestamp(),
  cancelled_at timestamptz,
  cancel_reason text check(cancel_reason is null or (cancel_reason=btrim(cancel_reason) and char_length(cancel_reason) between 3 and 500)),
  cancel_operation_id uuid unique,
  cancelled_by uuid references auth.users(id) on delete restrict,
  check((status='posted' and cancelled_at is null and cancel_reason is null and cancel_operation_id is null and cancelled_by is null)
     or (status='cancelled' and cancelled_at is not null and cancel_reason is not null and cancel_operation_id is not null and cancelled_by is not null))
);
create index supplier_payments_party_idx on warehouse.supplier_payments(supplier_party_id,payment_date,created_at);

create table warehouse.supplier_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references warehouse.supplier_payments(id) on delete restrict,
  receipt_line_id uuid not null references warehouse.receipt_lines(id) on delete restrict,
  amount numeric not null check(amount>0),
  unique(payment_id,receipt_line_id)
);
create index supplier_payment_allocations_line_idx on warehouse.supplier_payment_allocations(receipt_line_id);

alter table warehouse.supplier_payments enable row level security;
alter table warehouse.supplier_payment_allocations enable row level security;

create trigger supplier_payments_immutable before update or delete on warehouse.supplier_payments
  for each row execute function warehouse_private.protect_beneficiary_payment();
create trigger supplier_payment_allocations_immutable before update or delete on warehouse.supplier_payment_allocations
  for each row execute function warehouse_private.reject_immutable_mutation();

-- What every posted receipt line costs and how much of it is paid. Never granted to API roles.
create view warehouse_private.supplier_line_accounts as
select x.*, coalesce((select sum(a.amount) from warehouse.supplier_payment_allocations a
                      join warehouse.supplier_payments p on p.id=a.payment_id and p.status='posted'
                      where a.receipt_line_id=x.line_id),0) as paid
from (select l.id as line_id, d.id as receipt_document_id, d.supplier_party_id, d.document_number, d.document_date, d.destination_store_id as store_id, l.item_id,
             case when l.entered_quantity is not null and l.selected_unit_cost is not null then l.entered_quantity*l.selected_unit_cost else l.quantity*l.unit_cost end as line_total
      from warehouse.receipt_lines l join warehouse.receipt_documents d on d.id=l.document_id
      where d.status='posted' and d.supplier_party_id is not null) x
where x.line_total>0;

create function warehouse.record_supplier_payment(p_device_id uuid, p_operation_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare context jsonb; replay jsonb; actor uuid; party_id uuid; pay_date date; notes text; allocation jsonb; line_ref uuid; amount numeric; account warehouse_private.supplier_line_accounts%rowtype; payment_id uuid:=gen_random_uuid(); total numeric:=0; seen uuid[]:='{}'; result jsonb;
begin
  context:=warehouse_private.require_permission(p_device_id,'warehouse.account.settle'); actor:=(context->>'actorUserId')::uuid;
  replay:=warehouse_private.begin_operation(p_operation_id,context,'record_supplier_payment',null,'{}',p_payload); if replay is not null then return replay; end if;
  perform warehouse_private.require_master_payload(p_payload,array['supplierPartyId','allocations'],array['supplierPartyId','allocations','paymentDate','notes']);
  party_id:=nullif(p_payload->>'supplierPartyId','')::uuid; perform warehouse_private.require_active_party(party_id,'supplier');
  pay_date:=coalesce(nullif(p_payload->>'paymentDate','')::date,current_date); if pay_date>current_date then raise exception 'WAREHOUSE_PAYMENT_DATE_INVALID' using errcode='22023'; end if;
  notes:=nullif(btrim(p_payload->>'notes'),''); if notes is not null and char_length(notes)>2000 then raise exception 'WAREHOUSE_PAYMENT_NOTES_INVALID' using errcode='22023'; end if;
  if jsonb_typeof(p_payload->'allocations')<>'array' or jsonb_array_length(p_payload->'allocations') not between 1 and 200 then raise exception 'WAREHOUSE_PAYMENT_ALLOCATIONS_INVALID' using errcode='22023'; end if;
  for allocation in select * from jsonb_array_elements(p_payload->'allocations') loop
    amount:=(allocation->>'amount')::numeric; if amount is null or amount<=0 then raise exception 'WAREHOUSE_PAYMENT_ALLOCATIONS_INVALID' using errcode='22023'; end if; total:=total+amount;
  end loop;
  insert into warehouse.supplier_payments(id,supplier_party_id,payment_date,notes,total_amount,operation_id,actor_user_id,actor_device_id) values(payment_id,party_id,pay_date,notes,total,p_operation_id,actor,(context->>'actorDeviceId')::uuid);
  for allocation in select * from jsonb_array_elements(p_payload->'allocations') loop
    line_ref:=nullif(allocation->>'receiptLineId','')::uuid; amount:=(allocation->>'amount')::numeric;
    if line_ref is null or line_ref=any(seen) then raise exception 'WAREHOUSE_PAYMENT_ALLOCATIONS_INVALID' using errcode='22023'; end if;
    seen:=seen||line_ref;
    select * into account from warehouse_private.supplier_line_accounts where line_id=line_ref and supplier_party_id=party_id;
    if not found then raise exception 'WAREHOUSE_PAYMENT_LINE_NOT_PAYABLE' using errcode='22023'; end if;
    if amount>account.line_total-account.paid then raise exception 'WAREHOUSE_PAYMENT_EXCEEDS_REMAINING' using errcode='22023'; end if;
    insert into warehouse.supplier_payment_allocations(payment_id,receipt_line_id,amount) values(payment_id,line_ref,amount);
  end loop;
  result:=jsonb_build_object('paymentId',payment_id,'totalAmount',total);
  perform warehouse_private.write_audit(context,'supplier.payment_recorded','warehouse.account.settle','{}',p_operation_id,null,'payment',null,'posted',1,null,null,null,null,jsonb_build_object('paymentId',payment_id,'supplierPartyId',party_id,'totalAmount',total,'lines',jsonb_array_length(p_payload->'allocations')));
  return warehouse_private.complete_operation(p_operation_id,result);
end; $fn$;

create function warehouse.cancel_supplier_payment(p_device_id uuid, p_operation_id uuid, p_payment_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare context jsonb; replay jsonb; actor uuid; pay warehouse.supplier_payments%rowtype; reason text; result jsonb;
begin
  context:=warehouse_private.require_permission(p_device_id,'warehouse.account.settle'); actor:=(context->>'actorUserId')::uuid;
  replay:=warehouse_private.begin_operation(p_operation_id,context,'cancel_supplier_payment',p_payment_id,'{}',jsonb_build_object('paymentId',p_payment_id,'reason',p_reason)); if replay is not null then return replay; end if;
  reason:=btrim(coalesce(p_reason,'')); if char_length(reason) not between 3 and 500 then raise exception 'WAREHOUSE_PAYMENT_CANCEL_REASON_INVALID' using errcode='22023'; end if;
  select * into pay from warehouse.supplier_payments where id=p_payment_id for update; if not found then raise exception 'WAREHOUSE_PAYMENT_REQUIRED' using errcode='22023'; end if;
  if pay.status<>'posted' then raise exception 'WAREHOUSE_PAYMENT_NOT_CANCELLABLE' using errcode='55000'; end if;
  update warehouse.supplier_payments set status='cancelled',cancelled_at=statement_timestamp(),cancel_reason=reason,cancel_operation_id=p_operation_id,cancelled_by=actor where id=p_payment_id;
  result:=jsonb_build_object('paymentId',p_payment_id,'restoredAmount',pay.total_amount);
  perform warehouse_private.write_audit(context,'supplier.payment_cancelled','warehouse.account.settle','{}',p_operation_id,null,'payment','posted','cancelled',1,reason,null,null,null,jsonb_build_object('paymentId',p_payment_id,'supplierPartyId',pay.supplier_party_id,'totalAmount',pay.total_amount));
  return warehouse_private.complete_operation(p_operation_id,result);
end; $fn$;

create function warehouse.get_supplier_statement(p_device_id uuid, p_party_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare party warehouse.parties%rowtype; documents jsonb; payments jsonb; totals jsonb;
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  select p.* into party from warehouse.parties p where p.id=p_party_id and exists(select 1 from warehouse.party_roles r where r.party_id=p.id and r.role='supplier');
  if not found then raise exception 'WAREHOUSE_PARTY_ROLE_MISMATCH' using errcode='55000'; end if;
  select coalesce(jsonb_agg(d order by d->>'documentDate',d->>'documentNumber'),'[]') into documents from (
    select jsonb_build_object('documentId',doc.id,'documentNumber',doc.document_number,'documentDate',doc.document_date,'status',doc.status,'storeId',doc.destination_store_id,
      'lines',(select coalesce(jsonb_agg(jsonb_build_object('lineId',l.id,'itemId',l.item_id,'itemName',i.name,'unitName',u.name,'quantity',coalesce(l.entered_quantity,l.quantity),'unitCost',coalesce(l.selected_unit_cost,l.unit_cost),
          'lineTotal',case when l.entered_quantity is not null and l.selected_unit_cost is not null then l.entered_quantity*l.selected_unit_cost else l.quantity*l.unit_cost end,
          'paid',coalesce((select sum(a.amount) from warehouse.supplier_payment_allocations a join warehouse.supplier_payments pm on pm.id=a.payment_id and pm.status='posted' where a.receipt_line_id=l.id),0)) order by i.name,l.id),'[]')
        from warehouse.receipt_lines l join warehouse.items i on i.id=l.item_id left join warehouse.units u on u.id=coalesce(l.selected_unit_id,i.base_unit_id) where l.document_id=doc.id)) as d
    from warehouse.receipt_documents doc where doc.supplier_party_id=p_party_id and doc.status in ('posted','reversed')) q;
  select coalesce(jsonb_agg(jsonb_build_object('paymentId',pm.id,'paymentDate',pm.payment_date,'status',pm.status,'totalAmount',pm.total_amount,'notes',pm.notes,'cancelReason',pm.cancel_reason,
      'allocations',(select coalesce(jsonb_agg(jsonb_build_object('lineId',a.receipt_line_id,'itemName',i.name,'documentNumber',doc.document_number,'amount',a.amount) order by doc.document_number,i.name),'[]')
        from warehouse.supplier_payment_allocations a join warehouse.receipt_lines l on l.id=a.receipt_line_id join warehouse.receipt_documents doc on doc.id=l.document_id join warehouse.items i on i.id=l.item_id where a.payment_id=pm.id)) order by pm.payment_date,pm.created_at),'[]') into payments
    from warehouse.supplier_payments pm where pm.supplier_party_id=p_party_id;
  select jsonb_build_object('purchased',coalesce(sum(line_total),0),'paid',coalesce(sum(paid),0),'remaining',coalesce(sum(line_total-paid),0)) into totals from warehouse_private.supplier_line_accounts where supplier_party_id=p_party_id;
  return jsonb_build_object('party',jsonb_build_object('id',party.id,'name',party.name,'phone',party.phone,'status',party.status),'totals',totals,'documents',documents,'payments',payments);
end; $fn$;

create function warehouse.list_supplier_balances(p_device_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  return (select coalesce(jsonb_agg(jsonb_build_object('partyId',p.id,'name',p.name,'phone',p.phone,'status',p.status,
      'purchased',coalesce(t.purchased,0),'paid',coalesce(t.paid,0),'remaining',coalesce(t.purchased-t.paid,0),'unpaidLines',coalesce(t.unpaid,0)) order by p.name),'[]')
    from warehouse.parties p join warehouse.party_roles r on r.party_id=p.id and r.role='supplier'
    left join (select supplier_party_id,sum(line_total) purchased,sum(paid) paid,count(*) filter (where line_total-paid>0) unpaid from warehouse_private.supplier_line_accounts group by 1) t on t.supplier_party_id=p.id);
end; $fn$;

-- A receipt that already has supplier payments cannot be reversed until those payments are cancelled.
do $mig$
declare def text; marker text:='  result:=warehouse.post_reversal_inventory_core(p_device_id,p_operation_id,p_request_id,p_expected_revision);'; guard text;
begin
  select pg_get_functiondef('warehouse.post_reversal(uuid,uuid,uuid,bigint)'::regprocedure) into def;
  if position('supplier_payment_allocations' in def)>0 then return; end if;
  if position(marker in def)=0 then raise exception 'post_reversal marker not found'; end if;
  guard:='  if request.original_document_kind=''receipt'' and exists(select 1 from warehouse.supplier_payment_allocations a join warehouse.supplier_payments p on p.id=a.payment_id and p.status=''posted'' join warehouse.receipt_lines l on l.id=a.receipt_line_id where l.document_id=request.original_document_id) then'||chr(10)||
         '    raise exception ''WAREHOUSE_REVERSAL_BLOCKED_BY_SUPPLIER_PAYMENTS'' using errcode=''55000'';'||chr(10)||'  end if;'||chr(10);
  execute replace(def,marker,guard||marker);
end $mig$;

revoke all on function warehouse.record_supplier_payment(uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function warehouse.cancel_supplier_payment(uuid,uuid,uuid,text) from public, anon, authenticated;
revoke all on function warehouse.get_supplier_statement(uuid,uuid) from public, anon, authenticated;
revoke all on function warehouse.list_supplier_balances(uuid) from public, anon, authenticated;
revoke all on warehouse_private.supplier_line_accounts from public, anon, authenticated;

commit;
