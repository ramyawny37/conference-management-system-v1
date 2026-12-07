begin;

create or replace function reservations_private.apply_public_registration_existing_person_choice(
  p_device_id uuid,
  p_actor uuid,
  p_event_id uuid,
  p_person_id uuid,
  p_expected_revision bigint,
  p_profile jsonb,
  p_update_canonical boolean,
  p_operation_id uuid
) returns boolean
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_person platform.people%rowtype;
  v_diff boolean;
begin
  select * into v_person from platform.people where id=p_person_id for update;
  if not found then raise exception 'PLATFORM_PERSON_NOT_FOUND' using errcode='23503'; end if;
  if v_person.revision<>p_expected_revision then raise exception 'PUBLIC_REGISTRATION_PERSON_CANDIDATE_STALE' using errcode='40001'; end if;

  v_diff :=
    coalesce(btrim(v_person.full_name),'') is distinct from coalesce(btrim(p_profile->>'fullName'),'') or
    coalesce(btrim(v_person.phone),'') is distinct from coalesce(btrim(p_profile->>'phone'),'') or
    coalesce(v_person.gender,'') is distinct from coalesce(p_profile->>'gender','') or
    coalesce(v_person.date_of_birth::text,'') is distinct from coalesce(p_profile->>'dateOfBirth','') or
    coalesce(btrim(v_person.church),'') is distinct from coalesce(btrim(p_profile->>'church'),'') or
    coalesce(btrim(v_person.governorate),'') is distinct from coalesce(btrim(p_profile->>'governorate'),'') or
    coalesce(btrim(v_person.city_or_village),'') is distinct from coalesce(btrim(p_profile->>'cityOrVillage'),'') or
    coalesce(btrim(v_person.service_sector),'') is distinct from coalesce(btrim(p_profile->>'serviceSector'),'') or
    coalesce(btrim(v_person.service_sector_other),'') is distinct from coalesce(btrim(p_profile->>'serviceSectorOther'),'');

  if v_diff and p_update_canonical is null then
    raise exception 'PUBLIC_REGISTRATION_PERSON_UPDATE_DECISION_REQUIRED' using errcode='22023';
  end if;

  if v_diff and p_update_canonical then
    perform public.require_effective_module_permission(p_device_id,'reservations','reservations.people.manage',null,null);
    perform platform_private.update_canonical_person(
      p_device_id,p_actor,p_person_id,p_expected_revision,
      jsonb_build_object(
        'fullName',p_profile->>'fullName','phone',p_profile->>'phone',
        'gender',p_profile->>'gender','dateOfBirth',p_profile->>'dateOfBirth',
        'church',p_profile->>'church','governorate',p_profile->>'governorate',
        'cityOrVillage',p_profile->>'cityOrVillage','serviceSector',p_profile->>'serviceSector',
        'serviceSectorOther',p_profile->>'serviceSectorOther'
      ),
      p_operation_id,'reservations','reservations.people.manage',jsonb_build_object('eventId',p_event_id,'source','public_registration_request')
    );
  end if;
  return v_diff;
end
$function$;

revoke all on function reservations_private.apply_public_registration_existing_person_choice(uuid,uuid,uuid,uuid,bigint,jsonb,boolean,uuid) from public,anon,authenticated,service_role;

create or replace function reservations_private.decide_public_registration_family_request(p_device_id uuid, p_operation_id uuid, p_request_id uuid, p_expected_revision bigint, p_decision text, p_resolutions jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
 r reservations.public_registration_requests%rowtype;
 pm reservations.public_registration_request_members%rowtype;
 m reservations.public_registration_request_members%rowtype;
 res jsonb; choice text; pid uuid; result jsonb; primary_result jsonb; child_operation uuid;
 ctx jsonb; actor uuid; candidate jsonb; update_canonical boolean;
begin
 select * into r from reservations.public_registration_requests where id=p_request_id for update;
 if not found then raise exception 'PUBLIC_REGISTRATION_REQUEST_NOT_FOUND' using errcode='P0002';end if;
 ctx:=reservations_private.resolve_event_scope(p_device_id,r.event_id,'reservations.booking.create');
 actor:=(ctx->>'actorUserId')::uuid;

 if p_decision in('reject','waitlist')then
  result:=reservations_private.decide_public_registration_request(p_device_id,p_operation_id,p_request_id,p_expected_revision,p_decision,null,p_reason);
  update reservations.public_registration_request_members set review_state=case when p_decision='reject'then'rejected'else'waitlisted'end,decided_at=statement_timestamp(),decision_reason=nullif(btrim(coalesce(p_reason,'')),'') where request_id=r.id and review_state='pending';
  return result||jsonb_build_object('members',reservations_private.public_registration_members_json(r.id));
 end if;
 if p_decision<>'approve'or jsonb_typeof(p_resolutions)<>'object'then raise exception 'PUBLIC_REGISTRATION_FAMILY_DECISION_INVALID' using errcode='22023';end if;

 select * into pm from reservations.public_registration_request_members where request_id=r.id and ordinal=0 for update;
 res:=p_resolutions->pm.member_key::text; choice:=res->>'decision'; pid:=nullif(res->>'personId','')::uuid;
 if choice is null or choice not in('existing','new')or(choice='existing'and pid is null)or(choice='new'and pid is not null)then raise exception 'PUBLIC_REGISTRATION_MEMBER_RESOLUTION_REQUIRED' using errcode='22023';end if;
 if choice='existing' then
   select c into candidate from jsonb_array_elements(reservations_private.public_registration_identity_candidates(r.event_id,pm.full_name,pm.phone,10)) c where c->>'personId'=pid::text and coalesce((c->>'hasEventBooking')::boolean,false)=false;
   if candidate is null then raise exception 'PUBLIC_REGISTRATION_PERSON_CANDIDATE_STALE' using errcode='40001'; end if;
   update_canonical:=case when res ? 'updateCanonical' then (res->>'updateCanonical')::boolean else null end;
   perform reservations_private.apply_public_registration_existing_person_choice(
     p_device_id,actor,r.event_id,pid,(candidate->>'revision')::bigint,
     jsonb_build_object('fullName',pm.full_name,'phone',pm.phone,'gender',pm.gender,'dateOfBirth',pm.date_of_birth,'church',pm.church,'governorate',pm.governorate,'cityOrVillage',pm.city_or_village,'serviceSector',pm.service_sector,'serviceSectorOther',pm.service_sector_other),
     update_canonical,p_operation_id
   );
 end if;

 primary_result:=reservations_private.decide_public_registration_request(p_device_id,p_operation_id,p_request_id,p_expected_revision,case when choice='existing'then'approve_existing'else'approve_new'end,pid,p_reason);
 select resolved_person_id into pid from reservations.public_registration_requests where id=r.id;
 update reservations.public_registration_request_members set resolved_person_id=pid,booking_id=(select booking_id from reservations.public_registration_requests where id=r.id),review_state='approved',decided_at=statement_timestamp(),decision_operation_id=p_operation_id where id=pm.id;

 for m in select * from reservations.public_registration_request_members where request_id=r.id and ordinal>0 and review_state in('pending','waitlisted') order by case role when 'adult' then 0 when 'child_paid' then 1 when 'child_dependent' then 2 else 3 end,ordinal for update loop
  res:=p_resolutions->m.member_key::text; choice:=res->>'decision'; pid:=nullif(res->>'personId','')::uuid;
  if choice is null or choice not in('existing','new')or(choice='existing'and pid is null)or(choice='new'and pid is not null)then raise exception 'PUBLIC_REGISTRATION_MEMBER_RESOLUTION_REQUIRED' using errcode='22023';end if;
  child_operation:=extensions.uuid_generate_v5(p_operation_id,m.member_key::text);
  if choice='existing' then
    select c into candidate from jsonb_array_elements(reservations_private.public_registration_identity_candidates(r.event_id,m.full_name,m.phone,10)) c where c->>'personId'=pid::text and coalesce((c->>'hasEventBooking')::boolean,false)=false;
    if candidate is null then raise exception 'PUBLIC_REGISTRATION_PERSON_CANDIDATE_STALE' using errcode='40001'; end if;
    update_canonical:=case when res ? 'updateCanonical' then (res->>'updateCanonical')::boolean else null end;
    perform reservations_private.apply_public_registration_existing_person_choice(
      p_device_id,actor,r.event_id,pid,(candidate->>'revision')::bigint,
      jsonb_build_object('fullName',m.full_name,'phone',m.phone,'gender',m.gender,'dateOfBirth',m.date_of_birth,'church',m.church,'governorate',m.governorate,'cityOrVillage',m.city_or_village,'serviceSector',m.service_sector,'serviceSectorOther',m.service_sector_other),
      update_canonical,child_operation
    );
  end if;
  perform reservations_private.approve_public_registration_member(p_device_id,child_operation,r.id,m.member_key,choice,pid,p_reason);
 end loop;
 result:=primary_result||jsonb_build_object('members',reservations_private.public_registration_members_json(r.id));
 update reservations.public_registration_requests set decision_result=result where id=r.id;
 return result;
end
$function$;

revoke all on function reservations_private.decide_public_registration_family_request(uuid,uuid,uuid,bigint,text,jsonb,text) from public,anon,authenticated,service_role;

commit;
