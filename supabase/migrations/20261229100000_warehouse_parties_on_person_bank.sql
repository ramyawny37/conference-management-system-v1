begin;

-- Warehouse parties now live on top of the central Person bank (platform.people).
--   warehouse.parties          = Warehouse-only profile of a Person (roles, status, governorate, city, notes). No name/phone.
--   warehouse.party_directory  = read view: profile + the Person's name/phone from the bank. Every reader selects from it.
--   One write path: warehouse.save_party (manage permission) and warehouse.quick_create_party (quick permission),
--   both built on warehouse_private.resolve_person / insert_party. create_party and update_party are removed.
-- Rollback: not reversible without the previous table shape; restore from the Development backup.

-- 0. Permission for the Issue-screen quick add, and the Person link column.
insert into platform.permissions(code,domain,description,is_system,status,allowed_scope_mode,allowed_resource_type,sensitive_mutation)
values('warehouse.party.quick_create','warehouse','إضافة مستفيد جديد أثناء تسجيل الصرف (بحث في البنك المركزي للأشخاص وإضافة مستفيد فقط).',true,'active','module',null,true)
on conflict (code) do nothing;

alter table warehouse.parties add column person_id uuid null references platform.people(id) on delete restrict;

-- 1. Link the existing profile rows to Persons (match by name/phone, else create the Person).
do $$
declare r record; pid uuid;
begin
  for r in select * from warehouse.parties where person_id is null loop
    select p.id into pid from platform.people p
     where p.name_search=platform_private.person_name_key(r.name)
       and (r.phone is null or p.phone_search=platform_private.person_phone_key(r.phone))
     order by p.created_at limit 1;
    if pid is null then
      insert into platform.people(full_name,phone,created_by,updated_by) values(r.name,r.phone,r.created_by,r.updated_by) returning id into pid;
    end if;
    update warehouse.parties set person_id=pid where id=r.id;
  end loop;
end $$;

-- 2. Profile table: no copies of name/phone; the Person is mandatory and unique.
alter table warehouse.parties drop column name, drop column phone, alter column person_id set not null;
alter table warehouse.parties add constraint parties_person_id_key unique(person_id);

create view warehouse.party_directory with (security_invoker=true) as
  select p.id,pe.full_name as name,pe.phone,p.governorate,p.city,p.status,p.notes,p.revision,p.person_id,p.created_by,p.updated_by,p.created_at,p.updated_at
  from warehouse.parties p join platform.people pe on pe.id=p.person_id;
revoke all on warehouse.party_directory from public,anon,authenticated;

drop function warehouse_private.require_active_party(uuid,text);
create function warehouse_private.require_active_party(p_party_id uuid,p_role text) returns warehouse.party_directory
language plpgsql security definer set search_path=pg_catalog,warehouse as $$
declare party warehouse.party_directory%rowtype;
begin
  select p.* into party from warehouse.party_directory p where p.id=p_party_id for key share of p;
  if not found then raise exception 'WAREHOUSE_PARTY_REQUIRED' using errcode='22023'; end if;
  if party.status<>'active' then raise exception 'WAREHOUSE_PARTY_INACTIVE' using errcode='55000'; end if;
  if p_role is not null and not exists(select 1 from warehouse.party_roles r where r.party_id=p_party_id and r.role=p_role) then raise exception 'WAREHOUSE_PARTY_ROLE_MISMATCH' using errcode='55000'; end if;
  return party;
end; $$;

-- 3. Readers: same definitions as before, reading the directory view instead of the table.
CREATE OR REPLACE FUNCTION warehouse.list_supplier_balances(p_device_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  return (select coalesce(jsonb_agg(jsonb_build_object('partyId',p.id,'name',p.name,'phone',p.phone,'status',p.status,
      'purchased',coalesce(t.purchased,0),'paid',coalesce(t.paid,0),'remaining',coalesce(t.purchased-t.paid,0),'unpaidLines',coalesce(t.unpaid,0)) order by p.name),'[]')
    from warehouse.party_directory p join warehouse.party_roles r on r.party_id=p.id and r.role='supplier'
    left join (select supplier_party_id,sum(line_total) purchased,sum(paid) paid,count(*) filter (where line_total-paid>0) unpaid from warehouse_private.supplier_line_accounts group by 1) t on t.supplier_party_id=p.id);
end; $function$;

CREATE OR REPLACE FUNCTION warehouse.get_supplier_statement(p_device_id uuid, p_party_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
declare party warehouse.party_directory%rowtype; documents jsonb; payments jsonb; totals jsonb;
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  select p.* into party from warehouse.party_directory p where p.id=p_party_id and exists(select 1 from warehouse.party_roles r where r.party_id=p.id and r.role='supplier');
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
end; $function$;

CREATE OR REPLACE FUNCTION warehouse.create_issue_draft(p_device_id uuid, p_operation_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
#variable_conflict use_variable
declare result jsonb; created_document_id uuid; beneficiary warehouse.party_directory%rowtype; beneficiary_id uuid; line jsonb; paid numeric; context jsonb;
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
end; $function$;

CREATE OR REPLACE FUNCTION warehouse.update_document_draft_pre_unit_conversion(p_device_id uuid, p_operation_id uuid, p_document_kind text, p_document_id uuid, p_expected_revision bigint, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
declare result jsonb; party warehouse.party_directory%rowtype; party_id uuid; line jsonb; paid numeric; context jsonb;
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
end; $function$;

CREATE OR REPLACE FUNCTION warehouse.discover_parties(p_device_id uuid, p_role text DEFAULT NULL::text, p_include_inactive boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.party.view');
  if p_role is not null and p_role not in ('supplier','beneficiary') then raise exception 'WAREHOUSE_PARTY_ROLE_INVALID' using errcode='22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(p)-array['created_by','updated_by']||jsonb_build_object('roles',(select jsonb_agg(r.role order by r.role) from warehouse.party_roles r where r.party_id=p.id)) order by p.name,p.id)
    from warehouse.party_directory p where (p_include_inactive or p.status='active') and (p_role is null or exists(select 1 from warehouse.party_roles r where r.party_id=p.id and r.role=p_role))),'[]');
end; $function$;

CREATE OR REPLACE FUNCTION warehouse.create_receipt_draft(p_device_id uuid, p_operation_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
#variable_conflict use_variable
declare result jsonb; document_id uuid; party warehouse.party_directory%rowtype; supplier_id uuid; context jsonb;
begin
  result:=warehouse.create_receipt_draft_inventory_core(p_device_id,p_operation_id,p_payload); document_id:=(result->>'documentId')::uuid;
  if exists(select 1 from warehouse.receipt_documents where id=document_id and party_extension_version=1) then return result; end if;
  supplier_id:=nullif(p_payload->>'supplierPartyId','')::uuid;
  if supplier_id is not null then party:=warehouse_private.require_active_party(supplier_id,'supplier'); end if;
  update warehouse.receipt_documents set supplier_party_id=supplier_id,supplier_name_snapshot=party.name,supplier_phone_snapshot=party.phone,supplier_governorate_snapshot=party.governorate,supplier_city_snapshot=party.city,party_extension_version=1,party_extension_operation_id=p_operation_id where id=document_id and status='draft';
  context:=warehouse_private.require_permission(p_device_id,'warehouse.stock.receive',(select destination_store_id from warehouse.receipt_documents where id=document_id));
  perform warehouse_private.write_audit(context,'receipt.supplier_assigned','warehouse.stock.receive',array[(select destination_store_id from warehouse.receipt_documents where id=document_id)],p_operation_id,document_id,'receipt',null,'draft',1,null,null,null,null,jsonb_build_object('supplierAssigned',supplier_id is not null));
  return result;
end; $function$;

CREATE OR REPLACE FUNCTION warehouse.list_beneficiary_balances(p_device_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  return (select coalesce(jsonb_agg(jsonb_build_object('partyId',p.id,'name',p.name,'phone',p.phone,'status',p.status,'balance',coalesce(b.balance,0),
      'unpaidLines',(select count(*) from warehouse_private.beneficiary_line_accounts a where a.beneficiary_party_id=p.id and a.line_total-a.paid_at_issue-a.paid_later>0)) order by p.name),'[]')
    from warehouse.party_directory p join warehouse.party_roles r on r.party_id=p.id and r.role='beneficiary' left join warehouse.beneficiary_balances b on b.beneficiary_party_id=p.id);
end; $function$;

CREATE OR REPLACE FUNCTION warehouse.get_beneficiary_statement(p_device_id uuid, p_party_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'warehouse', 'warehouse_private'
AS $function$
declare party warehouse.party_directory%rowtype; documents jsonb; payments jsonb; totals jsonb; balance numeric;
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.account.view');
  select p.* into party from warehouse.party_directory p where p.id=p_party_id and exists(select 1 from warehouse.party_roles r where r.party_id=p.id and r.role='beneficiary');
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
end; $function$;

-- 4. One write path.
create function warehouse_private.resolve_person(p_actor uuid,p_payload jsonb) returns platform.people
language plpgsql security definer set search_path=pg_catalog,warehouse as $$
declare person platform.people%rowtype; nm text; ph text;
begin
  if p_payload->>'personId' is not null then
    select * into person from platform.people where id=(p_payload->>'personId')::uuid;
    if not found then raise exception 'WAREHOUSE_PERSON_NOT_FOUND' using errcode='22023'; end if;
    return person;
  end if;
  nm:=btrim(coalesce(p_payload->>'name','')); ph:=nullif(btrim(coalesce(p_payload->>'phone','')),'');
  if char_length(nm)<2 or char_length(nm)>160 then raise exception 'WAREHOUSE_PERSON_NAME_INVALID' using errcode='22023'; end if;
  if exists(select 1 from platform.people p where p.name_search=platform_private.person_name_key(nm) and (ph is null or p.phone_search=platform_private.person_phone_key(ph))) then
    raise exception 'WAREHOUSE_PERSON_DUPLICATE' using errcode='23505';
  end if;
  insert into platform.people(full_name,phone,created_by,updated_by) values(nm,ph,p_actor,p_actor) returning * into person;
  return person;
end; $$;

create function warehouse_private.insert_party(p_actor uuid,p_person_id uuid,p_payload jsonb) returns warehouse.parties
language plpgsql security definer set search_path=pg_catalog,warehouse as $$
declare party warehouse.parties%rowtype;
begin
  insert into warehouse.parties(person_id,governorate,city,status,notes,created_by,updated_by)
  values(p_person_id,nullif(btrim(coalesce(p_payload->>'governorate','')),''),nullif(btrim(coalesce(p_payload->>'city','')),''),coalesce(p_payload->>'status','active'),nullif(p_payload->>'notes',''),p_actor,p_actor)
  returning * into party;
  return party;
end; $$;

create function warehouse.save_party(p_device_id uuid,p_operation_id uuid,p_party_id uuid,p_expected_revision bigint,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,warehouse,warehouse_private as $$
declare context jsonb; replay jsonb; actor uuid; roles text[]; role_name text; person platform.people%rowtype; party warehouse.parties%rowtype; old_status text; creating boolean:=p_party_id is null; new_name text; new_phone text; result jsonb;
begin
  context:=warehouse_private.require_permission(p_device_id,'warehouse.party.manage'); actor:=(context->>'actorUserId')::uuid;
  replay:=warehouse_private.begin_operation(p_operation_id,context,'save_party',p_party_id,'{}',jsonb_build_object('revision',p_expected_revision,'payload',p_payload)); if replay is not null then return replay; end if;
  select array_agg(distinct value order by value) into roles from jsonb_array_elements_text(coalesce(p_payload->'roles','[]'));
  if coalesce(cardinality(roles),0)=0 or exists(select 1 from unnest(roles) x where x not in ('supplier','beneficiary')) then raise exception 'WAREHOUSE_PARTY_ROLE_INVALID' using errcode='22023'; end if;
  if creating then
    person:=warehouse_private.resolve_person(actor,p_payload);
    if exists(select 1 from warehouse.parties where person_id=person.id) then raise exception 'WAREHOUSE_PARTY_EXISTS' using errcode='23505'; end if;
    party:=warehouse_private.insert_party(actor,person.id,p_payload);
  else
    select * into party from warehouse.parties where id=p_party_id for update;
    if not found then raise exception 'WAREHOUSE_PARTY_REQUIRED' using errcode='22023'; end if;
    old_status:=party.status;
    update warehouse.parties set governorate=nullif(btrim(coalesce(p_payload->>'governorate','')),''),city=nullif(btrim(coalesce(p_payload->>'city','')),''),status=p_payload->>'status',notes=nullif(p_payload->>'notes',''),updated_by=actor,updated_at=statement_timestamp(),revision=revision+1
     where id=p_party_id and revision=p_expected_revision returning * into party;
    if not found then raise exception 'WAREHOUSE_PARTY_REVISION_CONFLICT' using errcode='40001'; end if;
    new_name:=btrim(coalesce(p_payload->>'name','')); new_phone:=nullif(btrim(coalesce(p_payload->>'phone','')),'');
    if char_length(new_name)<2 or char_length(new_name)>160 then raise exception 'WAREHOUSE_PERSON_NAME_INVALID' using errcode='22023'; end if;
    if exists(select 1 from platform.people p where p.id<>party.person_id and p.name_search=platform_private.person_name_key(new_name) and (new_phone is null or p.phone_search=platform_private.person_phone_key(new_phone))) then raise exception 'WAREHOUSE_PERSON_DUPLICATE' using errcode='23505'; end if;
    update platform.people set full_name=new_name,phone=new_phone,updated_by=actor,revision=revision+1 where id=party.person_id and (full_name is distinct from new_name or phone is distinct from new_phone);
    delete from warehouse.party_roles where party_id=party.id;
  end if;
  foreach role_name in array roles loop insert into warehouse.party_roles(party_id,role) values(party.id,role_name); end loop;
  result:=jsonb_build_object('partyId',party.id,'personId',party.person_id,'revision',party.revision,'status',party.status,'roles',roles,'created',creating);
  perform warehouse_private.write_audit(context,case when creating then 'party.created' else 'party.updated' end,'warehouse.party.manage','{}',p_operation_id,null,'party',old_status,party.status,party.revision,null,null,null,null,jsonb_build_object('partyId',party.id,'personId',party.person_id,'roles',roles));
  return warehouse_private.complete_operation(p_operation_id,result);
end; $$;

create function warehouse.quick_create_party(p_device_id uuid,p_operation_id uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,warehouse,warehouse_private as $$
declare context jsonb; replay jsonb; actor uuid; person platform.people%rowtype; party warehouse.parties%rowtype; created boolean:=false; result jsonb; role_name text;
begin
  context:=warehouse_private.require_permission(p_device_id,'warehouse.party.quick_create'); actor:=(context->>'actorUserId')::uuid;
  replay:=warehouse_private.begin_operation(p_operation_id,context,'quick_create_party',null,'{}',p_payload); if replay is not null then return replay; end if;
  role_name:=p_payload->>'role';
  if p_payload is null or jsonb_typeof(p_payload)<>'object' or role_name is null or role_name not in ('beneficiary','supplier') or (p_payload - array['role','personId','name','phone','governorate','city','notes'])<>'{}'::jsonb or char_length(coalesce(p_payload->>'notes',''))>500 then raise exception 'WAREHOUSE_QUICK_PARTY_PAYLOAD_INVALID' using errcode='22023'; end if;
  person:=warehouse_private.resolve_person(actor,p_payload - 'role');
  select * into party from warehouse.parties where person_id=person.id for update;
  if not found then party:=warehouse_private.insert_party(actor,person.id,p_payload); created:=true;
  elsif party.status<>'active' then raise exception 'WAREHOUSE_PARTY_INACTIVE' using errcode='55000'; end if;
  insert into warehouse.party_roles(party_id,role) values(party.id,role_name) on conflict do nothing;
  result:=jsonb_build_object('partyId',party.id,'personId',person.id,'name',person.full_name,'phone',person.phone,'role',role_name,'revision',party.revision,'created',created);
  perform warehouse_private.write_audit(context,'party.quick_created','warehouse.party.quick_create','{}',p_operation_id,null,'party',null,'active',party.revision,null,null,null,null,jsonb_build_object('partyId',party.id,'personId',person.id,'role',role_name,'created',created));
  return warehouse_private.complete_operation(p_operation_id,result);
end; $$;

create function warehouse.search_people(p_device_id uuid,p_query text default '',p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,warehouse,warehouse_private as $$
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.party.quick_create');
  if length(coalesce(p_query,''))>240 then raise exception 'PERSON_SEARCH_QUERY_TOO_LONG' using errcode='22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('personId',s.id,'fullName',s.full_name,'phone',s.phone,'church',s.church,
    'partyId',pt.id,'roles',coalesce((select jsonb_agg(r.role order by r.role) from warehouse.party_roles r where r.party_id=pt.id),'[]')) order by s.name_search collate "C",s.id)
    from platform_private.search_people(coalesce(p_query,''),null,least(greatest(coalesce(p_limit,20),1),20)) s
    left join warehouse.parties pt on pt.person_id=s.id),'[]');
end; $$;

drop function warehouse.create_party(uuid,uuid,jsonb),warehouse.update_party(uuid,uuid,uuid,bigint,jsonb);
revoke all on function warehouse.save_party(uuid,uuid,uuid,bigint,jsonb),warehouse.search_people(uuid,text,integer),warehouse.quick_create_party(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function warehouse.save_party(uuid,uuid,uuid,bigint,jsonb),warehouse.search_people(uuid,text,integer),warehouse.quick_create_party(uuid,uuid,jsonb) to service_role;

commit;

