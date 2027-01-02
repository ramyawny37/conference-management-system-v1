begin;

-- Links Warehouse parties to the central Person bank (platform.people) and opens two guarded operations
-- for the Issue screen: search the bank, and quick-create a beneficiary (existing Person or a new one).
-- Rollback: drop the two functions, the index and the column, delete the permission row, and re-run the previous dispatcher definition.

insert into platform.permissions(code,domain,description,is_system,status,allowed_scope_mode,allowed_resource_type,sensitive_mutation)
values('warehouse.party.quick_create','warehouse','إضافة مستفيد جديد أثناء تسجيل الصرف (بحث في البنك المركزي للأشخاص وإضافة مستفيد فقط).',true,'active','module',null,true)
on conflict (code) do nothing;

alter table warehouse.parties add column person_id uuid null references platform.people(id) on delete restrict;
create unique index parties_person_id_key on warehouse.parties(person_id) where person_id is not null;

create function warehouse.search_people(p_device_id uuid,p_query text default '',p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,warehouse,warehouse_private as $$
begin
  perform warehouse_private.require_permission(p_device_id,'warehouse.party.quick_create');
  if length(coalesce(p_query,''))>240 then raise exception 'PERSON_SEARCH_QUERY_TOO_LONG' using errcode='22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('personId',s.id,'fullName',s.full_name,'phone',s.phone,'church',s.church,
    'partyId',pt.id,'isBeneficiary',exists(select 1 from warehouse.party_roles r where r.party_id=pt.id and r.role='beneficiary')) order by s.name_search collate "C",s.id)
    from platform_private.search_people(coalesce(p_query,''),null,least(greatest(coalesce(p_limit,20),1),20)) s
    left join warehouse.parties pt on pt.person_id=s.id),'[]');
end; $$;

create function warehouse.quick_create_beneficiary(p_device_id uuid,p_operation_id uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,warehouse,warehouse_private as $$
declare context jsonb; replay jsonb; actor uuid; person platform.people%rowtype; party warehouse.parties%rowtype; created boolean:=false; result jsonb; nm text;
begin
  context:=warehouse_private.require_permission(p_device_id,'warehouse.party.quick_create'); actor:=(context->>'actorUserId')::uuid;
  replay:=warehouse_private.begin_operation(p_operation_id,context,'quick_create_beneficiary',null,'{}',p_payload); if replay is not null then return replay; end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' or (p_payload - array['personId','fullName','phone','governorate','city'])<>'{}'::jsonb then raise exception 'WAREHOUSE_QUICK_BENEFICIARY_PAYLOAD_INVALID' using errcode='22023'; end if;
  if p_payload->>'personId' is not null then
    select * into person from platform.people where id=(p_payload->>'personId')::uuid;
    if not found then raise exception 'WAREHOUSE_PERSON_NOT_FOUND' using errcode='22023'; end if;
  else
    nm:=btrim(coalesce(p_payload->>'fullName',''));
    if char_length(nm)<2 or char_length(nm)>160 then raise exception 'WAREHOUSE_PERSON_NAME_INVALID' using errcode='22023'; end if;
    if exists(select 1 from platform.people p where p.name_search=platform_private.person_name_key(nm)
        and (nullif(btrim(coalesce(p_payload->>'phone','')),'') is null or p.phone_search=platform_private.person_phone_key(p_payload->>'phone'))) then
      raise exception 'WAREHOUSE_PERSON_DUPLICATE' using errcode='23505';
    end if;
    insert into platform.people(full_name,phone,created_by,updated_by) values(nm,nullif(btrim(coalesce(p_payload->>'phone','')),''),actor,actor) returning * into person;
  end if;
  select * into party from warehouse.parties where person_id=person.id for update;
  if not found then
    insert into warehouse.parties(name,phone,governorate,city,status,person_id,created_by,updated_by)
    values(btrim(person.full_name),person.phone,nullif(btrim(coalesce(p_payload->>'governorate','')),''),nullif(btrim(coalesce(p_payload->>'city','')),''),'active',person.id,actor,actor) returning * into party;
    created:=true;
  elsif party.status<>'active' then raise exception 'WAREHOUSE_PARTY_INACTIVE' using errcode='55000';
  end if;
  insert into warehouse.party_roles(party_id,role) values(party.id,'beneficiary') on conflict do nothing;
  result:=jsonb_build_object('partyId',party.id,'personId',person.id,'name',party.name,'phone',party.phone,'revision',party.revision,'created',created);
  perform warehouse_private.write_audit(context,'party.quick_created','warehouse.party.quick_create','{}',p_operation_id,null,'party',null,'active',party.revision,null,null,null,null,jsonb_build_object('partyId',party.id,'personId',person.id,'created',created));
  return warehouse_private.complete_operation(p_operation_id,result);
end; $$;

revoke all on function warehouse.search_people(uuid,text,integer),warehouse.quick_create_beneficiary(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function warehouse.search_people(uuid,text,integer),warehouse.quick_create_beneficiary(uuid,uuid,jsonb) to service_role;

commit;
