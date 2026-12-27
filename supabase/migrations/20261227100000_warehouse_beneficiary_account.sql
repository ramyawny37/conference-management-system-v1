begin;

-- Warehouse beneficiary account: what each beneficiary took, what was paid for which line, and what is still owed.
--
-- Money is tracked per issue LINE (one item on one issue document):
--   issue_lines.line_total   single definition of a line's value (replaces the formula that was repeated in every function)
--   issue_lines.paid_amount  what the beneficiary paid for exactly this line while the document was issued
--   beneficiary_payments + beneficiary_payment_allocations  later payments, each allocated to chosen lines
-- The ledger (beneficiary_financial_entries) stays the single source of truth for the running balance.
--
-- This replaces the document-level "paid now" lump sum: a payment always belongs to a named line, never split across lines.
-- Rollback: this migration only adds columns/tables/functions and replaces six function bodies; the previous bodies are in
-- 20260904143412, 20260904221256 and 20260905171853.

-- 0. Two permissions shown in the Warehouse permissions tab (section "حسابات المستفيدين": قراءة = view, تشغيل = settle).
insert into platform.permissions(code,domain,description,is_system,status,allowed_scope_mode,allowed_resource_type,sensitive_mutation) values
 ('warehouse.account.view','warehouse','عرض أرصدة المستفيدين وكشف حساب كل مستفيد.',true,'active','both','store',false),
 ('warehouse.account.settle','warehouse','تسجيل سداد المستفيدين على أصناف محددة وإلغاؤه.',true,'active','both','store',true)
on conflict (code) do update set domain=excluded.domain,description=excluded.description,status='active',allowed_scope_mode='both',allowed_resource_type='store',sensitive_mutation=excluded.sensitive_mutation,updated_at=statement_timestamp();

-- 1. Lines: one definition of the line value and the per-line paid amount.
alter table warehouse.issue_lines
  add column line_total numeric generated always as (
    case when entered_quantity is not null and selected_unit_price is not null
         then entered_quantity*selected_unit_price
         else quantity*unit_price end) stored,
  add column paid_amount numeric not null default 0;

alter table warehouse.issue_lines
  add constraint issue_lines_paid_amount_check check (paid_amount>=0 and paid_amount<=line_total);

-- 2. Later payments and how they are spread over lines.
create table warehouse.beneficiary_payments (
  id uuid primary key default gen_random_uuid(),
  beneficiary_party_id uuid not null references warehouse.parties(id) on delete restrict,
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
create index beneficiary_payments_party_idx on warehouse.beneficiary_payments(beneficiary_party_id,payment_date,created_at);

create table warehouse.beneficiary_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references warehouse.beneficiary_payments(id) on delete restrict,
  issue_line_id uuid not null references warehouse.issue_lines(id) on delete restrict,
  amount numeric not null check(amount>0),
  unique(payment_id,issue_line_id)
);
create index beneficiary_payment_allocations_line_idx on warehouse.beneficiary_payment_allocations(issue_line_id);

alter table warehouse.beneficiary_payments enable row level security;
alter table warehouse.beneficiary_payment_allocations enable row level security;

create function warehouse_private.protect_beneficiary_payment()
returns trigger language plpgsql set search_path to 'pg_catalog' as $fn$
begin
  if tg_op='DELETE' then raise exception 'WAREHOUSE_PAYMENT_DELETE_PROHIBITED' using errcode='55000'; end if;
  if old.status='posted' and new.status='cancelled'
     and (to_jsonb(new)-array['status','cancelled_at','cancel_reason','cancel_operation_id','cancelled_by'])
       = (to_jsonb(old)-array['status','cancelled_at','cancel_reason','cancel_operation_id','cancelled_by']) then
    return new;
  end if;
  raise exception 'WAREHOUSE_PAYMENT_IMMUTABLE' using errcode='55000';
end; $fn$;
create trigger beneficiary_payments_immutable before update or delete on warehouse.beneficiary_payments
  for each row execute function warehouse_private.protect_beneficiary_payment();
create trigger beneficiary_payment_allocations_immutable before update or delete on warehouse.beneficiary_payment_allocations
  for each row execute function warehouse_private.reject_immutable_mutation();

-- 3. Ledger: entries can now belong to a payment instead of an issue document.
alter table warehouse.beneficiary_financial_entries
  alter column issue_document_id drop not null,
  add column payment_id uuid references warehouse.beneficiary_payments(id) on delete restrict;
alter table warehouse.beneficiary_financial_entries drop constraint beneficiary_financial_entries_entry_type_check;
alter table warehouse.beneficiary_financial_entries
  add constraint beneficiary_financial_entries_entry_type_check
    check(entry_type in ('issue_charge','issue_payment','reversal_charge','reversal_payment','settlement_payment','reversal_settlement_payment')),
  add constraint beneficiary_financial_entries_owner_check
    check((issue_document_id is null) <> (payment_id is null)),
  add constraint beneficiary_financial_entries_owner_type_check
    check((payment_id is not null) = (entry_type in ('settlement_payment','reversal_settlement_payment')));
create unique index beneficiary_financial_entries_operation_payment_key
  on warehouse.beneficiary_financial_entries(operation_id,entry_type,payment_id) where payment_id is not null;

-- 4. What every posted issue line owes today (paid at issue + paid later). Never granted to API roles.
create view warehouse_private.beneficiary_line_accounts as
select l.id as line_id, d.id as issue_document_id, d.beneficiary_party_id, d.document_number, d.document_date, d.posted_at,
       d.source_store_id, l.item_id, l.line_total, l.paid_amount as paid_at_issue,
       coalesce((select sum(a.amount) from warehouse.beneficiary_payment_allocations a
                 join warehouse.beneficiary_payments p on p.id=a.payment_id
                 where a.issue_line_id=l.id and p.status='posted'),0) as paid_later
from warehouse.issue_lines l
join warehouse.issue_documents d on d.id=l.document_id
where d.status='posted' and d.beneficiary_party_id is not null and l.line_total>0;

-- 5. One place that validates and stores the commercial terms of an issue line (create and update used two diverging copies).
create function warehouse_private.apply_issue_line_terms(p_document_id uuid, p_line jsonb)
returns void language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
#variable_conflict use_variable
declare item record; issue_line warehouse.issue_lines%rowtype; issue_type text; selected_reference numeric; selected_actual numeric; actual numeric; reason text; gift_mode text; gift_party uuid; gift_name text; paid numeric;
begin
  select i.id,i.default_issue_price into item from warehouse.items i where i.id=(p_line->>'itemId')::uuid for key share;
  select l.* into issue_line from warehouse.issue_lines l where l.document_id=p_document_id and l.item_id=item.id;
  if issue_line.id is null then raise exception 'WAREHOUSE_ISSUE_LINE_REQUIRED' using errcode='22023'; end if;
  issue_type:=coalesce(p_line->>'issueType','paid'); if issue_type not in ('paid','subsidized','free','gift') then raise exception 'WAREHOUSE_ISSUE_TYPE_INVALID' using errcode='22023'; end if;
  selected_reference:=item.default_issue_price*issue_line.conversion_factor_snapshot;
  selected_actual:=case when issue_type in ('free','gift') then 0 else coalesce((p_line->>'actualUnitPrice')::numeric,(p_line->>'unitPrice')::numeric,selected_reference) end;
  if selected_actual<0 then raise exception 'WAREHOUSE_ISSUE_PRICE_INVALID' using errcode='22023'; end if;
  actual:=round(selected_actual/issue_line.conversion_factor_snapshot,6);
  reason:=nullif(btrim(p_line->>'priceOverrideReason'),'');
  if issue_type in ('paid','subsidized') and selected_actual<>selected_reference and (reason is null or char_length(reason)>500) then raise exception 'WAREHOUSE_PRICE_OVERRIDE_REASON_REQUIRED' using errcode='22023'; end if;
  gift_mode:=case when issue_type='gift' then coalesce(p_line->>'giftRecipientMode','unknown') else 'unknown' end; gift_party:=nullif(p_line->>'giftRecipientPartyId','')::uuid; gift_name:=nullif(btrim(p_line->>'giftRecipientName'),'');
  if gift_mode not in ('unknown','registered_person','manual_recipient') or (gift_mode='registered_person' and gift_party is null) or (gift_mode='manual_recipient' and gift_name is null) or (gift_mode='unknown' and (gift_party is not null or gift_name is not null)) then raise exception 'WAREHOUSE_GIFT_RECIPIENT_INVALID' using errcode='22023'; end if;
  if gift_mode='registered_person' then perform warehouse_private.require_active_party(gift_party,null); gift_name:=null; elsif gift_mode='manual_recipient' then gift_party:=null; else gift_party:=null; gift_name:=null; end if;
  paid:=coalesce((p_line->>'paidAmount')::numeric,0);
  if paid<0 or paid>issue_line.entered_quantity*selected_actual then raise exception 'WAREHOUSE_LINE_PAID_INVALID' using errcode='22023'; end if;
  update warehouse.issue_lines set unit_price=actual,selected_unit_price=selected_actual,issue_type=issue_type,reference_unit_price=item.default_issue_price,price_override_reason=reason,gift_recipient_mode=gift_mode,gift_recipient_party_id=gift_party,gift_recipient_name=gift_name,paid_amount=paid where id=issue_line.id;
end; $fn$;

-- 6. Issue drafts: beneficiary + per-line terms (replaces the lump-sum "paidNow").
create or replace function warehouse.create_issue_draft(p_device_id uuid, p_operation_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
#variable_conflict use_variable
declare result jsonb; created_document_id uuid; beneficiary warehouse.parties%rowtype; beneficiary_id uuid; line jsonb; paid numeric; context jsonb;
begin
  beneficiary_id:=nullif(p_payload->>'beneficiaryPartyId','')::uuid; if beneficiary_id is null then raise exception 'WAREHOUSE_BENEFICIARY_REQUIRED' using errcode='22023'; end if;
  result:=warehouse.create_issue_draft_inventory_core(p_device_id,p_operation_id,p_payload); created_document_id:=(result->>'documentId')::uuid;
  if exists(select 1 from warehouse.issue_documents where id=created_document_id and finance_extension_version=1) then return result; end if;
  beneficiary:=warehouse_private.require_active_party(beneficiary_id,'beneficiary');
  for line in select * from jsonb_array_elements(p_payload->'lines') loop perform warehouse_private.apply_issue_line_terms(created_document_id,line); end loop;
  select coalesce(sum(paid_amount),0) into paid from warehouse.issue_lines where document_id=created_document_id;
  update warehouse.issue_documents set beneficiary_party_id=beneficiary_id,paid_now=paid,beneficiary_name_snapshot=beneficiary.name,beneficiary_phone_snapshot=beneficiary.phone,finance_extension_version=1,finance_extension_operation_id=p_operation_id where id=created_document_id and status='draft';
  context:=warehouse_private.require_permission(p_device_id,'warehouse.stock.issue',(select source_store_id from warehouse.issue_documents where id=created_document_id));
  perform warehouse_private.write_audit(context,'issue.financial_intent_assigned','warehouse.stock.issue',array[(select source_store_id from warehouse.issue_documents where id=created_document_id)],p_operation_id,created_document_id,'issue',null,'draft',1,null,null,null,null,jsonb_build_object('beneficiaryAssigned',true,'paidNow',paid,'priceOverrides',(select count(*) from warehouse.issue_lines l where l.document_id=created_document_id and l.price_override_reason is not null),'giftLines',(select count(*) from warehouse.issue_lines l where l.document_id=created_document_id and l.issue_type='gift')));
  return result;
end; $fn$;

create or replace function warehouse.update_document_draft_pre_unit_conversion(p_device_id uuid, p_operation_id uuid, p_document_kind text, p_document_id uuid, p_expected_revision bigint, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare result jsonb; party warehouse.parties%rowtype; party_id uuid; line jsonb; paid numeric; context jsonb;
begin
  result:=warehouse.update_document_draft_inventory_core(p_device_id,p_operation_id,p_document_kind,p_document_id,p_expected_revision,p_payload);
  if p_document_kind='receipt' then
    if exists(select 1 from warehouse.receipt_documents where id=p_document_id and party_extension_operation_id=p_operation_id) then return result; end if;
    party_id:=nullif(p_payload->>'supplierPartyId','')::uuid; if party_id is not null then party:=warehouse_private.require_active_party(party_id,'supplier'); end if;
    update warehouse.receipt_documents set supplier_party_id=party_id,supplier_name_snapshot=party.name,supplier_phone_snapshot=party.phone,supplier_governorate_snapshot=party.governorate,supplier_city_snapshot=party.city,party_extension_version=1,party_extension_operation_id=p_operation_id where id=p_document_id and status='draft';
    context:=warehouse_private.require_permission(p_device_id,'warehouse.stock.receive',(select destination_store_id from warehouse.receipt_documents where id=p_document_id)); perform warehouse_private.write_audit(context,'receipt.supplier_assigned','warehouse.stock.receive',array[(select destination_store_id from warehouse.receipt_documents where id=p_document_id)],p_operation_id,p_document_id,'receipt','draft','draft',(result->>'revision')::bigint,null,null,null,null,jsonb_build_object('supplierAssigned',party_id is not null));
  elsif p_document_kind='issue' then
    if exists(select 1 from warehouse.issue_documents where id=p_document_id and finance_extension_operation_id=p_operation_id) then return result; end if;
    party_id:=nullif(p_payload->>'beneficiaryPartyId','')::uuid; if party_id is null then raise exception 'WAREHOUSE_BENEFICIARY_REQUIRED' using errcode='22023'; end if; party:=warehouse_private.require_active_party(party_id,'beneficiary');
    for line in select * from jsonb_array_elements(p_payload->'lines') loop perform warehouse_private.apply_issue_line_terms(p_document_id,line); end loop;
    select coalesce(sum(paid_amount),0) into paid from warehouse.issue_lines where document_id=p_document_id;
    update warehouse.issue_documents set beneficiary_party_id=party_id,paid_now=paid,beneficiary_name_snapshot=party.name,beneficiary_phone_snapshot=party.phone,finance_extension_version=1,finance_extension_operation_id=p_operation_id where id=p_document_id and status='draft';
    context:=warehouse_private.require_permission(p_device_id,'warehouse.stock.issue',(select source_store_id from warehouse.issue_documents where id=p_document_id)); perform warehouse_private.write_audit(context,'issue.financial_intent_assigned','warehouse.stock.issue',array[(select source_store_id from warehouse.issue_documents where id=p_document_id)],p_operation_id,p_document_id,'issue','draft','draft',(result->>'revision')::bigint,null,null,null,null,jsonb_build_object('beneficiaryAssigned',true,'paidNow',paid,'priceOverrides',(select count(*) from warehouse.issue_lines where document_id=p_document_id and price_override_reason is not null),'giftLines',(select count(*) from warehouse.issue_lines where document_id=p_document_id and issue_type='gift')));
  end if;
  return result;
end; $fn$;

-- 7. Posting: the ledger charge is the sum of the lines; the payment is the sum of the per-line paid amounts.
create or replace function warehouse.post_issue(p_device_id uuid, p_operation_id uuid, p_document_id uuid, p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare result jsonb; document warehouse.issue_documents%rowtype; context jsonb; actor uuid; previous numeric; total numeric; paid numeric; entry_id uuid;
begin
  result:=warehouse.post_issue_inventory_core(p_device_id,p_operation_id,p_document_id,p_expected_revision);
  select * into document from warehouse.issue_documents where id=p_document_id;
  if document.beneficiary_party_id is null then raise exception 'WAREHOUSE_BENEFICIARY_REQUIRED' using errcode='22023'; end if;
  if document.operation_total_snapshot is not null then return result; end if;
  context:=warehouse_private.require_permission(p_device_id,'warehouse.stock.issue',document.source_store_id); actor:=(context->>'actorUserId')::uuid;
  perform warehouse_private.require_active_party(document.beneficiary_party_id,'beneficiary');
  insert into warehouse.beneficiary_balances(beneficiary_party_id) values(document.beneficiary_party_id) on conflict do nothing;
  select balance into previous from warehouse.beneficiary_balances where beneficiary_party_id=document.beneficiary_party_id for update;
  select coalesce(sum(line_total),0),coalesce(sum(paid_amount),0) into total,paid from warehouse.issue_lines where document_id=p_document_id;
  if total>0 then insert into warehouse.beneficiary_financial_entries(beneficiary_party_id,issue_document_id,entry_type,amount,operation_id,actor_user_id,actor_device_id) values(document.beneficiary_party_id,p_document_id,'issue_charge',total,p_operation_id,actor,p_device_id) returning id into entry_id; end if;
  if paid>0 then insert into warehouse.beneficiary_financial_entries(beneficiary_party_id,issue_document_id,entry_type,amount,operation_id,actor_user_id,actor_device_id) values(document.beneficiary_party_id,p_document_id,'issue_payment',-paid,p_operation_id,actor,p_device_id) returning id into entry_id; end if;
  update warehouse.beneficiary_balances set balance=previous+total-paid,revision=revision+1,last_entry_id=coalesce(entry_id,last_entry_id),calculated_at=statement_timestamp() where beneficiary_party_id=document.beneficiary_party_id;
  update warehouse.issue_documents set previous_balance_snapshot=previous,operation_total_snapshot=total,remaining_snapshot=total-paid,resulting_balance_snapshot=previous+total-paid where id=p_document_id;
  perform warehouse_private.write_audit(context,'issue.finance_applied','warehouse.stock.issue',array[document.source_store_id],p_operation_id,p_document_id,'issue','draft','posted',p_expected_revision+1,null,null,null,null,jsonb_build_object('paidNow',paid,'operationTotal',total,'priceOverrides',(select count(*) from warehouse.issue_lines where document_id=p_document_id and price_override_reason is not null),'giftLines',(select count(*) from warehouse.issue_lines where document_id=p_document_id and issue_type='gift')));
  return result||jsonb_build_object('previousBalance',previous,'operationTotal',total,'paidNow',paid,'remaining',total-paid,'resultingBalance',previous+total-paid);
end; $fn$;

-- 8. Reading a document: the draft total uses the same line_total as posting.
create or replace function warehouse.get_document(p_device_id uuid, p_document_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog','warehouse' as $fn$
declare result jsonb; header jsonb; current_balance numeric:=0; draft_total numeric:=0; paid numeric:=0;
begin
  result:=warehouse.get_document_inventory_core(p_device_id,p_document_id); header:=result->'header';
  if header->>'document_kind'='issue' then
    paid:=coalesce((header->>'paid_now')::numeric,0);
    if header->>'status'='draft' then
      if nullif(header->>'beneficiary_party_id','') is not null then select coalesce(balance,0) into current_balance from warehouse.beneficiary_balances where beneficiary_party_id=(header->>'beneficiary_party_id')::uuid; end if;
      select coalesce(sum((x->>'line_total')::numeric),0) into draft_total from jsonb_array_elements(result->'lines') x;
    end if;
    result:=result||jsonb_build_object('financial',jsonb_build_object('previousBalance',case when header->>'status'='draft' then current_balance else (header->>'previous_balance_snapshot')::numeric end,'operationTotal',case when header->>'status'='draft' then draft_total else (header->>'operation_total_snapshot')::numeric end,'paidNow',paid,'remaining',case when header->>'status'='draft' then draft_total-paid else (header->>'remaining_snapshot')::numeric end,'resultingBalance',case when header->>'status'='draft' then current_balance+draft_total-paid else (header->>'resulting_balance_snapshot')::numeric end));
  end if;
  return result;
end; $fn$;

-- 9. Reversing an issue is refused while later payments are allocated to its lines (cancel those payments first).
create or replace function warehouse.post_reversal(p_device_id uuid, p_operation_id uuid, p_request_id uuid, p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare result jsonb; request warehouse.reversal_requests%rowtype; original_entry warehouse.beneficiary_financial_entries%rowtype; balance_row warehouse.beneficiary_balances%rowtype; context jsonb; actor uuid; compensation_id uuid;
begin
  select * into request from warehouse.reversal_requests where id=p_request_id;
  if found and request.original_document_kind='issue' and exists(
       select 1 from warehouse.beneficiary_payment_allocations a
       join warehouse.beneficiary_payments p on p.id=a.payment_id and p.status='posted'
       join warehouse.issue_lines l on l.id=a.issue_line_id
       where l.document_id=request.original_document_id) then
    raise exception 'WAREHOUSE_REVERSAL_BLOCKED_BY_PAYMENTS' using errcode='55000';
  end if;
  result:=warehouse.post_reversal_inventory_core(p_device_id,p_operation_id,p_request_id,p_expected_revision);
  select * into request from warehouse.reversal_requests where id=p_request_id;
  if request.original_document_kind<>'issue' then return result; end if;
  if exists(select 1 from warehouse.beneficiary_financial_entries e join warehouse.beneficiary_financial_entries r on r.reversal_of_entry_id=e.id where e.issue_document_id=request.original_document_id) then return result; end if;
  select * into original_entry from warehouse.beneficiary_financial_entries where issue_document_id=request.original_document_id order by occurred_at,id limit 1;
  if not found then return result; end if;
  context:=warehouse_private.require_permission(p_device_id,'warehouse.stock.adjust',(select source_store_id from warehouse.issue_documents where id=request.original_document_id)); actor:=(context->>'actorUserId')::uuid;
  select * into balance_row from warehouse.beneficiary_balances where beneficiary_party_id=original_entry.beneficiary_party_id for update;
  for original_entry in select * from warehouse.beneficiary_financial_entries where issue_document_id=request.original_document_id and reversal_of_entry_id is null order by occurred_at,id loop
    insert into warehouse.beneficiary_financial_entries(beneficiary_party_id,issue_document_id,entry_type,amount,operation_id,actor_user_id,actor_device_id,reversal_of_entry_id)
    values(original_entry.beneficiary_party_id,original_entry.issue_document_id,case original_entry.entry_type when 'issue_charge' then 'reversal_charge' else 'reversal_payment' end,-original_entry.amount,p_operation_id,actor,p_device_id,original_entry.id) returning id into compensation_id;
  end loop;
  update warehouse.beneficiary_balances set balance=balance_row.balance-(select coalesce(sum(amount),0) from warehouse.beneficiary_financial_entries where issue_document_id=request.original_document_id and reversal_of_entry_id is null),revision=revision+1,last_entry_id=compensation_id,calculated_at=statement_timestamp() where beneficiary_party_id=original_entry.beneficiary_party_id;
  perform warehouse_private.write_audit(context,'issue.finance_reversed','warehouse.stock.adjust',array[(select source_store_id from warehouse.issue_documents where id=request.original_document_id)],p_operation_id,request.original_document_id,'issue','posted','reversed',p_expected_revision+1,request.reason,'warehouse_approval_policy_v1',request.original_document_id,p_request_id,jsonb_build_object('financialCompensated',true));
  return result||jsonb_build_object('financialCompensated',true);
end; $fn$;

-- 10. New operations.
create function warehouse.record_beneficiary_payment(p_device_id uuid, p_operation_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare context jsonb; replay jsonb; actor uuid; party_id uuid; pay_date date; notes text; allocation jsonb; line_ref uuid; amount numeric; account warehouse_private.beneficiary_line_accounts%rowtype; payment_id uuid:=gen_random_uuid(); total numeric:=0; seen uuid[]:='{}'; previous numeric; entry_id uuid; result jsonb;
begin
  context:=warehouse_private.require_permission(p_device_id,'warehouse.account.settle'); actor:=(context->>'actorUserId')::uuid;
  replay:=warehouse_private.begin_operation(p_operation_id,context,'record_beneficiary_payment',null,'{}',p_payload); if replay is not null then return replay; end if;
  perform warehouse_private.require_master_payload(p_payload,array['beneficiaryPartyId','allocations'],array['beneficiaryPartyId','allocations','paymentDate','notes']);
  party_id:=nullif(p_payload->>'beneficiaryPartyId','')::uuid; perform warehouse_private.require_active_party(party_id,'beneficiary');
  pay_date:=coalesce(nullif(p_payload->>'paymentDate','')::date,current_date); if pay_date>current_date then raise exception 'WAREHOUSE_PAYMENT_DATE_INVALID' using errcode='22023'; end if;
  notes:=nullif(btrim(p_payload->>'notes'),''); if notes is not null and char_length(notes)>2000 then raise exception 'WAREHOUSE_PAYMENT_NOTES_INVALID' using errcode='22023'; end if;
  if jsonb_typeof(p_payload->'allocations')<>'array' or jsonb_array_length(p_payload->'allocations') not between 1 and 200 then raise exception 'WAREHOUSE_PAYMENT_ALLOCATIONS_INVALID' using errcode='22023'; end if;
  for allocation in select * from jsonb_array_elements(p_payload->'allocations') loop
    amount:=(allocation->>'amount')::numeric; if amount is null or amount<=0 then raise exception 'WAREHOUSE_PAYMENT_ALLOCATIONS_INVALID' using errcode='22023'; end if; total:=total+amount;
  end loop;
  insert into warehouse.beneficiary_balances(beneficiary_party_id) values(party_id) on conflict do nothing;
  select balance into previous from warehouse.beneficiary_balances where beneficiary_party_id=party_id for update;
  insert into warehouse.beneficiary_payments(id,beneficiary_party_id,payment_date,notes,total_amount,operation_id,actor_user_id,actor_device_id) values(payment_id,party_id,pay_date,notes,total,p_operation_id,actor,(context->>'actorDeviceId')::uuid);
  for allocation in select * from jsonb_array_elements(p_payload->'allocations') loop
    line_ref:=nullif(allocation->>'issueLineId','')::uuid; amount:=(allocation->>'amount')::numeric;
    if line_ref is null or line_ref=any(seen) then raise exception 'WAREHOUSE_PAYMENT_ALLOCATIONS_INVALID' using errcode='22023'; end if;
    seen:=seen||line_ref;
    select * into account from warehouse_private.beneficiary_line_accounts where line_id=line_ref and beneficiary_party_id=party_id;
    if not found then raise exception 'WAREHOUSE_PAYMENT_LINE_NOT_PAYABLE' using errcode='22023'; end if;
    if amount>account.line_total-account.paid_at_issue-account.paid_later then raise exception 'WAREHOUSE_PAYMENT_EXCEEDS_REMAINING' using errcode='22023'; end if;
    insert into warehouse.beneficiary_payment_allocations(payment_id,issue_line_id,amount) values(payment_id,line_ref,amount);
  end loop;
  insert into warehouse.beneficiary_financial_entries(beneficiary_party_id,payment_id,entry_type,amount,operation_id,actor_user_id,actor_device_id) values(party_id,payment_id,'settlement_payment',-total,p_operation_id,actor,(context->>'actorDeviceId')::uuid) returning id into entry_id;
  update warehouse.beneficiary_balances set balance=previous-total,revision=revision+1,last_entry_id=entry_id,calculated_at=statement_timestamp() where beneficiary_party_id=party_id;
  result:=jsonb_build_object('paymentId',payment_id,'totalAmount',total,'previousBalance',previous,'resultingBalance',previous-total);
  perform warehouse_private.write_audit(context,'beneficiary.payment_recorded','warehouse.account.settle','{}',p_operation_id,null,'payment',null,'posted',1,null,null,null,null,jsonb_build_object('paymentId',payment_id,'beneficiaryPartyId',party_id,'totalAmount',total,'lines',jsonb_array_length(p_payload->'allocations')));
  return warehouse_private.complete_operation(p_operation_id,result);
end; $fn$;

create function warehouse.cancel_beneficiary_payment(p_device_id uuid, p_operation_id uuid, p_payment_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare context jsonb; replay jsonb; actor uuid; pay warehouse.beneficiary_payments%rowtype; original_entry warehouse.beneficiary_financial_entries%rowtype; previous numeric; entry_id uuid; reason text; result jsonb;
begin
  context:=warehouse_private.require_permission(p_device_id,'warehouse.account.settle'); actor:=(context->>'actorUserId')::uuid;
  replay:=warehouse_private.begin_operation(p_operation_id,context,'cancel_beneficiary_payment',p_payment_id,'{}',jsonb_build_object('paymentId',p_payment_id,'reason',p_reason)); if replay is not null then return replay; end if;
  reason:=btrim(coalesce(p_reason,'')); if char_length(reason) not between 3 and 500 then raise exception 'WAREHOUSE_PAYMENT_CANCEL_REASON_INVALID' using errcode='22023'; end if;
  select * into pay from warehouse.beneficiary_payments where id=p_payment_id for update; if not found then raise exception 'WAREHOUSE_PAYMENT_REQUIRED' using errcode='22023'; end if;
  if pay.status<>'posted' then raise exception 'WAREHOUSE_PAYMENT_NOT_CANCELLABLE' using errcode='55000'; end if;
  select balance into previous from warehouse.beneficiary_balances where beneficiary_party_id=pay.beneficiary_party_id for update;
  select * into original_entry from warehouse.beneficiary_financial_entries where payment_id=p_payment_id and reversal_of_entry_id is null;
  insert into warehouse.beneficiary_financial_entries(beneficiary_party_id,payment_id,entry_type,amount,operation_id,actor_user_id,actor_device_id,reversal_of_entry_id) values(pay.beneficiary_party_id,p_payment_id,'reversal_settlement_payment',-original_entry.amount,p_operation_id,actor,(context->>'actorDeviceId')::uuid,original_entry.id) returning id into entry_id;
  update warehouse.beneficiary_payments set status='cancelled',cancelled_at=statement_timestamp(),cancel_reason=reason,cancel_operation_id=p_operation_id,cancelled_by=actor where id=p_payment_id;
  update warehouse.beneficiary_balances set balance=previous+pay.total_amount,revision=revision+1,last_entry_id=entry_id,calculated_at=statement_timestamp() where beneficiary_party_id=pay.beneficiary_party_id;
  result:=jsonb_build_object('paymentId',p_payment_id,'restoredAmount',pay.total_amount,'resultingBalance',previous+pay.total_amount);
  perform warehouse_private.write_audit(context,'beneficiary.payment_cancelled','warehouse.account.settle','{}',p_operation_id,null,'payment','posted','cancelled',1,reason,null,null,null,jsonb_build_object('paymentId',p_payment_id,'beneficiaryPartyId',pay.beneficiary_party_id,'totalAmount',pay.total_amount));
  return warehouse_private.complete_operation(p_operation_id,result);
end; $fn$;

create function warehouse.get_beneficiary_statement(p_device_id uuid, p_party_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
declare party warehouse.parties%rowtype; documents jsonb; payments jsonb; totals jsonb; balance numeric;
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  select p.* into party from warehouse.parties p where p.id=p_party_id and exists(select 1 from warehouse.party_roles r where r.party_id=p.id and r.role='beneficiary');
  if not found then raise exception 'WAREHOUSE_BENEFICIARY_REQUIRED' using errcode='22023'; end if;
  select coalesce(b.balance,0) into balance from (select 1) x left join warehouse.beneficiary_balances b on b.beneficiary_party_id=p_party_id;
  select coalesce(jsonb_agg(d order by d->>'documentDate',d->>'documentNumber'),'[]') into documents from (
    select jsonb_build_object('documentId',doc.id,'documentNumber',doc.document_number,'documentDate',doc.document_date,'status',doc.status,'storeId',doc.source_store_id,
      'lines',(select coalesce(jsonb_agg(jsonb_build_object('lineId',l.id,'itemId',l.item_id,'itemName',i.name,'unitName',u.name,'quantity',coalesce(l.entered_quantity,l.quantity),'unitPrice',coalesce(l.selected_unit_price,l.unit_price),'issueType',l.issue_type,'lineTotal',l.line_total,'paidAtIssue',l.paid_amount,
          'paidLater',coalesce((select sum(a.amount) from warehouse.beneficiary_payment_allocations a join warehouse.beneficiary_payments pm on pm.id=a.payment_id and pm.status='posted' where a.issue_line_id=l.id),0)) order by i.name,l.id),'[]')
        from warehouse.issue_lines l join warehouse.items i on i.id=l.item_id left join warehouse.units u on u.id=coalesce(l.selected_unit_id,i.base_unit_id) where l.document_id=doc.id)) as d
    from warehouse.issue_documents doc where doc.beneficiary_party_id=p_party_id and doc.status in ('posted','reversed')) q;
  select coalesce(jsonb_agg(jsonb_build_object('paymentId',pm.id,'paymentDate',pm.payment_date,'status',pm.status,'totalAmount',pm.total_amount,'notes',pm.notes,'cancelReason',pm.cancel_reason,
      'allocations',(select coalesce(jsonb_agg(jsonb_build_object('lineId',a.issue_line_id,'itemName',i.name,'documentNumber',doc.document_number,'amount',a.amount) order by doc.document_number,i.name),'[]')
        from warehouse.beneficiary_payment_allocations a join warehouse.issue_lines l on l.id=a.issue_line_id join warehouse.issue_documents doc on doc.id=l.document_id join warehouse.items i on i.id=l.item_id where a.payment_id=pm.id)) order by pm.payment_date,pm.created_at),'[]') into payments
    from warehouse.beneficiary_payments pm where pm.beneficiary_party_id=p_party_id;
  select jsonb_build_object('charged',coalesce(sum(line_total),0),'paidAtIssue',coalesce(sum(paid_at_issue),0),'paidLater',coalesce(sum(paid_later),0),'remaining',coalesce(sum(line_total-paid_at_issue-paid_later),0)) into totals from warehouse_private.beneficiary_line_accounts where beneficiary_party_id=p_party_id;
  return jsonb_build_object('party',jsonb_build_object('id',party.id,'name',party.name,'phone',party.phone,'status',party.status),'balance',balance,'totals',totals,'documents',documents,'payments',payments);
end; $fn$;

create function warehouse.list_beneficiary_balances(p_device_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog','warehouse','warehouse_private' as $fn$
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  return (select coalesce(jsonb_agg(jsonb_build_object('partyId',p.id,'name',p.name,'phone',p.phone,'status',p.status,'balance',coalesce(b.balance,0),
      'unpaidLines',(select count(*) from warehouse_private.beneficiary_line_accounts a where a.beneficiary_party_id=p.id and a.line_total-a.paid_at_issue-a.paid_later>0)) order by p.name),'[]')
    from warehouse.parties p join warehouse.party_roles r on r.party_id=p.id and r.role='beneficiary' left join warehouse.beneficiary_balances b on b.beneficiary_party_id=p.id);
end; $fn$;

-- 11. Internal and API-facing functions are reachable only through the device-session dispatcher.
revoke all on function warehouse_private.protect_beneficiary_payment() from public, anon, authenticated;
revoke all on function warehouse_private.apply_issue_line_terms(uuid,jsonb) from public, anon, authenticated;
revoke all on function warehouse.record_beneficiary_payment(uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function warehouse.cancel_beneficiary_payment(uuid,uuid,uuid,text) from public, anon, authenticated;
revoke all on function warehouse.get_beneficiary_statement(uuid,uuid) from public, anon, authenticated;
revoke all on function warehouse.list_beneficiary_balances(uuid) from public, anon, authenticated;
revoke all on warehouse_private.beneficiary_line_accounts from public, anon, authenticated;

commit;
