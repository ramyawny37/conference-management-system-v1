begin;
create or replace function reservations_private.update_public_registration_member_profile(
 p_device_id uuid,p_operation_id uuid,p_request_id uuid,p_expected_revision bigint,p_member_key uuid,
 p_full_name text,p_phone text,p_gender text,p_date_of_birth date,
 p_governorate text,p_church text,p_city_or_village text,p_service_sector text,p_service_sector_other text,
 p_role text,p_guardian_member_key uuid,p_booking_type_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare r reservations.public_registration_requests%rowtype;m reservations.public_registration_request_members%rowtype;e reservations.events%rowtype;
ctx jsonb;oldv jsonb;newv jsonb;v_full_name text:=nullif(btrim(coalesce(p_full_name,'')),'');v_phone text:=btrim(coalesce(p_phone,''));
v_governorate text:=nullif(btrim(coalesce(p_governorate,'')),'');v_church text:=btrim(coalesce(p_church,''));v_city text:=btrim(coalesce(p_city_or_village,''));
v_sector text:=btrim(coalesce(p_service_sector,''));v_sector_other text:=nullif(btrim(coalesce(p_service_sector_other,'')),'');v_primary_phone text;
begin
 if p_role not in('primary','adult','child_paid','child_dependent') then raise exception 'PUBLIC_REGISTRATION_MEMBER_ROLE_INVALID' using errcode='22023';end if;
 select * into r from reservations.public_registration_requests where id=p_request_id for update;
 if not found then raise exception 'PUBLIC_REGISTRATION_REQUEST_NOT_FOUND' using errcode='P0002';end if;
 ctx:=reservations_private.resolve_event_scope(p_device_id,r.event_id,'reservations.booking.create');
 if r.revision<>p_expected_revision then raise exception 'PUBLIC_REGISTRATION_REQUEST_REVISION_CONFLICT' using errcode='40001';end if;
 if r.state not in('submitted','under_review','waitlisted') then raise exception 'PUBLIC_REGISTRATION_REQUEST_STATE_INVALID' using errcode='22023';end if;
 select * into e from reservations.events where id=r.event_id for key share;
 select * into m from reservations.public_registration_request_members where request_id=r.id and member_key=p_member_key for update;
 if not found then raise exception 'PUBLIC_REGISTRATION_MEMBER_NOT_FOUND' using errcode='P0002';end if;
 if m.review_state='approved' or m.booking_id is not null then raise exception 'PUBLIC_REGISTRATION_MEMBER_ALREADY_APPROVED' using errcode='22023';end if;
 if m.ordinal=0 and p_role<>'primary' then raise exception 'PUBLIC_REGISTRATION_PRIMARY_ROLE_REQUIRED' using errcode='22023';end if;
 if m.ordinal<>0 and p_role='primary' then raise exception 'PUBLIC_REGISTRATION_PRIMARY_ROLE_RESERVED' using errcode='22023';end if;
 if p_role in('child_paid','child_dependent') then
   if p_guardian_member_key is null or p_guardian_member_key=p_member_key or not exists(select 1 from reservations.public_registration_request_members g where g.request_id=r.id and g.member_key=p_guardian_member_key and g.role in('primary','adult')) then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_INVALID' using errcode='22023';end if;
 else
   if p_guardian_member_key is not null then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_NOT_ALLOWED' using errcode='22023';end if;
 end if;
 if (p_role='child_dependent' and p_booking_type_id is not null) or (p_role<>'child_dependent' and p_booking_type_id is null) then raise exception 'PUBLIC_REGISTRATION_BOOKING_TYPE_ROLE_MISMATCH' using errcode='22023';end if;
 if p_booking_type_id is not null and not exists(select 1 from reservations.booking_types bt where bt.id=p_booking_type_id and bt.event_id=e.id and bt.active) then raise exception 'PUBLIC_REGISTRATION_BOOKING_TYPE_INVALID' using errcode='22023';end if;
 perform reservations_private.require_public_registration_member_age(e.start_date,p_date_of_birth,p_role);
 if v_full_name is null or char_length(v_full_name)>200 or p_gender not in('male','female') or v_governorate is null or char_length(v_phone)>20 then raise exception 'PUBLIC_REGISTRATION_PROFILE_DATA_INVALID' using errcode='22023';end if;
 if p_role in('primary','adult') and char_length(v_phone)<7 then raise exception 'PUBLIC_REGISTRATION_MEMBER_PHONE_REQUIRED' using errcode='22023';end if;
 if p_role='adult' then select phone into v_primary_phone from reservations.public_registration_request_members where request_id=r.id and ordinal=0;if platform_private.person_phone_key(v_phone)=platform_private.person_phone_key(v_primary_phone) then raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode='22023';end if;end if;
 oldv:=to_jsonb(m);
 update reservations.public_registration_request_members set full_name=v_full_name,phone=v_phone,gender=p_gender,date_of_birth=p_date_of_birth,governorate=v_governorate,church=v_church,city_or_village=v_city,service_sector=v_sector,service_sector_other=v_sector_other,role=p_role,guardian_member_key=p_guardian_member_key,booking_type_id=p_booking_type_id where id=m.id;
 if p_role in('primary','adult') then update reservations.public_registration_request_members set governorate=v_governorate,church=v_church,city_or_village=v_city where request_id=r.id and guardian_member_key=m.member_key;end if;
 if m.ordinal=0 then update reservations.public_registration_requests set booking_type_id=p_booking_type_id,submitted_full_name=v_full_name,submitted_phone=v_phone,submitted_gender=p_gender,submitted_date_of_birth=p_date_of_birth,submitted_governorate=v_governorate,submitted_church=v_church,submitted_city_or_village=v_city,submitted_service_sector=v_sector,submitted_service_sector_other=v_sector_other where id=r.id;end if;
 update reservations.public_registration_requests set revision=revision+1,updated_at=statement_timestamp() where id=r.id returning * into r;
 select * into m from reservations.public_registration_request_members where id=m.id;
 newv:=to_jsonb(m)||jsonb_build_object('revision',r.revision);
 perform reservations_private.audit(ctx,'public_registration.profile_corrected','public_registration_request',r.id,p_operation_id,oldv,newv);
 return jsonb_build_object('requestId',r.id,'revision',r.revision,'members',reservations_private.public_registration_members_json(r.id));
end $function$;
revoke all on function reservations_private.update_public_registration_member_profile(uuid,uuid,uuid,bigint,uuid,text,text,text,date,text,text,text,text,text,text,uuid,uuid) from public,anon,authenticated,service_role;

do $route$ declare o oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;d text;n text;old text;new text;
begin select pg_get_functiondef(o) into d;
 old:=E'perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_request_id\',\'p_expected_revision\',\'p_member_key\',\'p_full_name\',\'p_phone\',\'p_gender\',\'p_date_of_birth\',\'p_governorate\',\'p_church\',\'p_city_or_village\',\'p_service_sector\',\'p_service_sector_other\']);';
 new:=E'perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_request_id\',\'p_expected_revision\',\'p_member_key\',\'p_full_name\',\'p_phone\',\'p_gender\',\'p_date_of_birth\',\'p_governorate\',\'p_church\',\'p_city_or_village\',\'p_service_sector\',\'p_service_sector_other\',\'p_role\',\'p_guardian_member_key\',\'p_booking_type_id\']);';
 if position(old in d)=0 then raise exception 'PUBLIC_REGISTRATION_ROLE_CORRECTION_DISPATCH_ANCHOR_MISMATCH';end if;
 d:=replace(d,old,new);
 old:=E'p_args->>\'p_service_sector\',p_args->>\'p_service_sector_other\');';
 new:=E'p_args->>\'p_service_sector\',p_args->>\'p_service_sector_other\',p_args->>\'p_role\',nullif(p_args->>\'p_guardian_member_key\',\'\')::uuid,nullif(p_args->>\'p_booking_type_id\',\'\')::uuid);';
 if position(old in d)=0 then raise exception 'PUBLIC_REGISTRATION_ROLE_CORRECTION_CALL_ANCHOR_MISMATCH';end if;
 execute replace(d,old,new);
end $route$;
drop function if exists reservations_private.update_public_registration_member_profile(uuid,uuid,uuid,bigint,uuid,text,text,text,date,text,text,text,text,text);
commit;