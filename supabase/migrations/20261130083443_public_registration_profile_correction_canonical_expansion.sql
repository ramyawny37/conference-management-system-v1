-- Expand the single audited public-registration member correction owner to the full persisted profile snapshot.
begin;

create or replace function reservations_private.update_public_registration_member_profile(
 p_device_id uuid,p_operation_id uuid,p_request_id uuid,p_expected_revision bigint,p_member_key uuid,
 p_full_name text,p_phone text,p_gender text,p_date_of_birth date,
 p_governorate text,p_church text,p_city_or_village text,p_service_sector text,p_service_sector_other text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
 r reservations.public_registration_requests%rowtype;
 m reservations.public_registration_request_members%rowtype;
 e reservations.events%rowtype;
 ctx jsonb; oldv jsonb; newv jsonb;
 v_full_name text:=nullif(btrim(coalesce(p_full_name,'')),'');
 v_phone text:=btrim(coalesce(p_phone,''));
 v_governorate text:=nullif(btrim(coalesce(p_governorate,'')),'');
 v_church text:=btrim(coalesce(p_church,''));
 v_city text:=btrim(coalesce(p_city_or_village,''));
 v_sector text:=btrim(coalesce(p_service_sector,''));
 v_sector_other text:=nullif(btrim(coalesce(p_service_sector_other,'')),'');
 v_primary_phone text;
begin
 if p_device_id is null or p_operation_id is null or p_request_id is null or p_member_key is null or p_expected_revision is null
    or v_full_name is null or char_length(v_full_name)>200
    or p_gender not in('male','female') or p_date_of_birth is null
    or v_governorate is null or char_length(v_governorate)>120
    or char_length(v_church)>200 or char_length(v_city)>160 or char_length(v_phone)>20
    or v_sector not in('widows','widows-daughters','discipleship-primary-prep','discipleship-secondary-university','worship','media','servant-preparation','administration','house-of-prayer','other')
    or (v_sector='other' and v_sector_other is null) or (v_sector<>'other' and v_sector_other is not null)
 then raise exception 'PUBLIC_REGISTRATION_PROFILE_DATA_INVALID' using errcode='22023'; end if;

 select * into r from reservations.public_registration_requests where id=p_request_id for update;
 if not found then raise exception 'PUBLIC_REGISTRATION_REQUEST_NOT_FOUND' using errcode='P0002'; end if;
 ctx:=reservations_private.resolve_event_scope(p_device_id,r.event_id,'reservations.booking.create');
 if r.revision<>p_expected_revision then raise exception 'PUBLIC_REGISTRATION_REQUEST_REVISION_CONFLICT' using errcode='40001'; end if;
 if r.state not in('submitted','under_review','waitlisted') then raise exception 'PUBLIC_REGISTRATION_REQUEST_STATE_INVALID' using errcode='22023'; end if;

 select * into e from reservations.events where id=r.event_id for key share;
 if not found then raise exception 'PUBLIC_REGISTRATION_EVENT_NOT_FOUND' using errcode='P0002'; end if;
 perform reservations_private.require_public_registration_member_age(e.start_date,p_date_of_birth,
   (select role from reservations.public_registration_request_members where request_id=r.id and member_key=p_member_key));

 select * into m from reservations.public_registration_request_members where request_id=r.id and member_key=p_member_key for update;
 if not found then raise exception 'PUBLIC_REGISTRATION_MEMBER_NOT_FOUND' using errcode='P0002'; end if;

 if m.role in('primary','adult') and char_length(v_phone)<7 then
   raise exception 'PUBLIC_REGISTRATION_MEMBER_PHONE_REQUIRED' using errcode='22023';
 end if;
 if m.role='adult' then
   select phone into v_primary_phone from reservations.public_registration_request_members where request_id=r.id and ordinal=0;
   if platform_private.person_phone_key(v_phone)=platform_private.person_phone_key(v_primary_phone) then
     raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode='22023';
   end if;
 end if;

 if m.role in('child_paid','child_dependent') and not exists(
   select 1 from reservations.public_registration_request_members g
   where g.request_id=r.id and g.member_key=m.guardian_member_key
     and btrim(g.governorate)=v_governorate and btrim(g.church)=v_church and btrim(g.city_or_village)=v_city
 ) then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_CONTEXT_MISMATCH' using errcode='22023'; end if;

 oldv:=jsonb_build_object('memberKey',m.member_key,'fullName',m.full_name,'phone',m.phone,'gender',m.gender,'dateOfBirth',m.date_of_birth,
   'governorate',m.governorate,'church',m.church,'cityOrVillage',m.city_or_village,'serviceSector',m.service_sector,
   'serviceSectorOther',m.service_sector_other,'revision',r.revision);

 update reservations.public_registration_request_members
 set full_name=v_full_name,phone=v_phone,gender=p_gender,date_of_birth=p_date_of_birth,
     governorate=v_governorate,church=v_church,city_or_village=v_city,
     service_sector=v_sector,service_sector_other=v_sector_other
 where id=m.id;

 if m.role in('primary','adult') then
   update reservations.public_registration_request_members
   set governorate=v_governorate,church=v_church,city_or_village=v_city
   where request_id=r.id and guardian_member_key=m.member_key;
 end if;

 if m.ordinal=0 then
   update reservations.public_registration_requests
   set submitted_full_name=v_full_name,submitted_phone=v_phone,submitted_gender=p_gender,submitted_date_of_birth=p_date_of_birth,
       submitted_governorate=v_governorate,submitted_church=v_church,submitted_city_or_village=v_city,
       submitted_service_sector=v_sector,submitted_service_sector_other=v_sector_other
   where id=r.id;
 end if;

 update reservations.public_registration_requests set revision=revision+1,updated_at=statement_timestamp()
 where id=r.id returning * into r;

 newv:=jsonb_build_object('memberKey',m.member_key,'fullName',v_full_name,'phone',v_phone,'gender',p_gender,'dateOfBirth',p_date_of_birth,
   'governorate',v_governorate,'church',v_church,'cityOrVillage',v_city,'serviceSector',v_sector,
   'serviceSectorOther',v_sector_other,'revision',r.revision);
 perform reservations_private.audit(ctx,'public_registration.profile_corrected','public_registration_request',r.id,p_operation_id,oldv,newv);
 return jsonb_build_object('requestId',r.id,'revision',r.revision,'members',reservations_private.public_registration_members_json(r.id));
end $function$;

revoke all on function reservations_private.update_public_registration_member_profile(uuid,uuid,uuid,bigint,uuid,text,text,text,date,text,text,text,text,text)
 from public,anon,authenticated,service_role;

do $route$
declare
 o oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;
 d text; n text;
 old_branch text:=E'    when \'update_public_registration_member_profile\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_request_id\',\'p_expected_revision\',\'p_member_key\',\'p_governorate\',\'p_church\',\'p_city_or_village\',\'p_phone\']);\n      return reservations_private.update_public_registration_member_profile(v_session.device_id,(p_args->>\'p_operation_id\')::uuid,(p_args->>\'p_request_id\')::uuid,(p_args->>\'p_expected_revision\')::bigint,(p_args->>\'p_member_key\')::uuid,p_args->>\'p_governorate\',p_args->>\'p_church\',p_args->>\'p_city_or_village\',p_args->>\'p_phone\');';
 new_branch text:=E'    when \'update_public_registration_member_profile\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_request_id\',\'p_expected_revision\',\'p_member_key\',\'p_full_name\',\'p_phone\',\'p_gender\',\'p_date_of_birth\',\'p_governorate\',\'p_church\',\'p_city_or_village\',\'p_service_sector\',\'p_service_sector_other\']);\n      return reservations_private.update_public_registration_member_profile(v_session.device_id,(p_args->>\'p_operation_id\')::uuid,(p_args->>\'p_request_id\')::uuid,(p_args->>\'p_expected_revision\')::bigint,(p_args->>\'p_member_key\')::uuid,p_args->>\'p_full_name\',p_args->>\'p_phone\',p_args->>\'p_gender\',nullif(p_args->>\'p_date_of_birth\',\'\')::date,p_args->>\'p_governorate\',p_args->>\'p_church\',p_args->>\'p_city_or_village\',p_args->>\'p_service_sector\',p_args->>\'p_service_sector_other\');';
begin
 select pg_get_functiondef(o) into d;
 if position(new_branch in d)>0 then return; end if;
 if position(old_branch in d)=0 then raise exception 'PUBLIC_REGISTRATION_PROFILE_CORRECTION_DISPATCH_ANCHOR_MISMATCH'; end if;
 n:=replace(d,old_branch,new_branch);
 execute n;
end $route$;

drop function if exists reservations_private.update_public_registration_member_profile(uuid,uuid,uuid,bigint,uuid,text,text,text,text);

do $verify$
declare d text:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);
begin
 if position('p_full_name' in d)=0 or position('p_service_sector_other' in d)=0
    or to_regprocedure('reservations_private.update_public_registration_member_profile(uuid,uuid,uuid,bigint,uuid,text,text,text,text)') is not null
 then raise exception 'PUBLIC_REGISTRATION_PROFILE_CORRECTION_CANONICAL_CUTOVER_FAILED'; end if;
end $verify$;

commit;
