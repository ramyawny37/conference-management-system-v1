-- Public registration: the "already registered" guard now matches by phone OR by (full name + date of birth),
-- so changing the phone number cannot bypass it. Applies to every member of the request.

create or replace function reservations_private.public_registration_name_key(p_value text)
returns text
language sql immutable parallel safe set search_path=''
as $function$
 select lower(btrim(regexp_replace(translate(regexp_replace(coalesce(p_value,''),'[ً-ٰـ]','','g'),'أإآىة','ااايه'),'[[:space:]]+',' ','g')));
$function$;

drop function if exists reservations_private.public_registration_registration_state(uuid,text);
drop function if exists reservations_private.public_registration_active_booking_exists(uuid,text);

create function reservations_private.public_registration_active_booking_exists(p_event_id uuid, p_phone text, p_full_name text default null, p_date_of_birth date default null)
returns boolean
language sql stable security definer set search_path=''
as $function$
 select exists(
  select 1
  from reservations.bookings b
  join reservations.participants p on p.id=b.participant_id and p.scope_partition_id=b.scope_partition_id
  left join platform.people pe on pe.id=p.person_id
  where b.event_id=p_event_id and b.lifecycle_status='active'
    and (
      (nullif(platform_private.person_phone_key(p_phone),'') is not null
        and platform_private.person_phone_key(p.phone)=platform_private.person_phone_key(p_phone))
      or (nullif(reservations_private.public_registration_name_key(p_full_name),'') is not null
        and p_date_of_birth is not null
        and reservations_private.public_registration_name_key(p.full_name)=reservations_private.public_registration_name_key(p_full_name)
        and coalesce(p.date_of_birth_snapshot,pe.date_of_birth)=p_date_of_birth)
    ));
$function$;

create function reservations_private.public_registration_registration_state(p_event_id uuid, p_phone text, p_full_name text default null, p_date_of_birth date default null)
returns text
language sql stable security definer set search_path=''
as $function$
 select case
  when exists(
    select 1 from reservations.public_registration_requests r
    left join reservations.bookings b on b.id=r.booking_id
    where r.event_id=p_event_id
      and (r.state in('submitted','under_review','waitlisted') or (r.state='approved' and b.lifecycle_status='active'))
      and (
        (nullif(platform_private.person_phone_key(p_phone),'') is not null
          and platform_private.person_phone_key(r.submitted_phone)=platform_private.person_phone_key(p_phone))
        or (nullif(reservations_private.public_registration_name_key(p_full_name),'') is not null
          and p_date_of_birth is not null
          and reservations_private.public_registration_name_key(r.submitted_full_name)=reservations_private.public_registration_name_key(p_full_name)
          and r.submitted_date_of_birth=p_date_of_birth)
      )
  ) or exists(
    select 1 from reservations.public_registration_request_members m
    join reservations.public_registration_requests r on r.id=m.request_id
    where r.event_id=p_event_id and r.state in('submitted','under_review','waitlisted','approved')
      and m.review_state in('pending','waitlisted')
      and nullif(reservations_private.public_registration_name_key(p_full_name),'') is not null
      and p_date_of_birth is not null
      and reservations_private.public_registration_name_key(m.full_name)=reservations_private.public_registration_name_key(p_full_name)
      and m.date_of_birth=p_date_of_birth
  ) then 'request'
  when reservations_private.public_registration_active_booking_exists(p_event_id,p_phone,p_full_name,p_date_of_birth) then 'booking'
  else null end;
$function$;

revoke all on function reservations_private.public_registration_name_key(text) from public, anon, authenticated;
revoke all on function reservations_private.public_registration_active_booking_exists(uuid,text,text,date) from public, anon, authenticated;
revoke all on function reservations_private.public_registration_registration_state(uuid,text,text,date) from public, anon, authenticated;

drop function if exists reservations.public_registration_check_registered(uuid,text,bytea);
create function reservations.public_registration_check_registered(p_public_id uuid, p_phone text, p_full_name text, p_date_of_birth date, p_fingerprint_digest bytea)
returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare v_channel reservations.public_registration_channels%rowtype; v_state text;
begin
 if nullif(btrim(coalesce(p_phone,'')),'') is null or char_length(btrim(p_phone))>20
    or nullif(btrim(coalesce(p_full_name,'')),'') is null or char_length(p_full_name)>200 or p_date_of_birth is null then
  raise exception 'PUBLIC_REGISTRATION_ARGUMENT_INVALID' using errcode='22023';
 end if;
 select * into v_channel from reservations.public_registration_channels where public_id=p_public_id and enabled for key share;
 if not found then raise exception 'PUBLIC_REGISTRATION_NOT_FOUND' using errcode='P0002'; end if;
 perform reservations_private.public_registration_rate_limit(v_channel.id,p_fingerprint_digest,30);
 v_state:=reservations_private.public_registration_registration_state(v_channel.event_id,p_phone,p_full_name,p_date_of_birth);
 return jsonb_build_object('state',coalesce(v_state,'none'));
end $function$;
revoke all on function reservations.public_registration_check_registered(uuid,text,text,date,bytea) from public, anon, authenticated;

do $migration$
declare v_def text;
begin
 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='public_registration_gateway';
 if v_def is null then raise exception 'GATEWAY_NOT_FOUND'; end if;
 if position('p_args->>''fullName'',(p_args->>''dateOfBirth'')::date,decode' in v_def)=0 then
  v_def:=replace(v_def,$$perform platform_private.require_exact_jsonb_keys(p_args,array['fingerprintDigest','phone','publicId']);
  return reservations.public_registration_check_registered((p_args->>'publicId')::uuid,p_args->>'phone',decode($$,
   $$perform platform_private.require_exact_jsonb_keys(p_args,array['dateOfBirth','fingerprintDigest','fullName','phone','publicId']);
  return reservations.public_registration_check_registered((p_args->>'publicId')::uuid,p_args->>'phone',p_args->>'fullName',(p_args->>'dateOfBirth')::date,decode($$);
  if position('p_args->>''fullName'',(p_args->>''dateOfBirth'')::date,decode' in v_def)=0 then raise exception 'GATEWAY_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='reservations' and p.proname='public_registration_submit_family';
 if position('public_registration_registration_state(v_event.id,v_primary->>''phone'',v_primary->>''fullName''' in v_def)=0 then
  v_def:=replace(v_def,$$public_registration_registration_state(v_event.id,v_primary->>'phone');$$,$$public_registration_registration_state(v_event.id,v_primary->>'phone',v_primary->>'fullName',(v_primary->>'dateOfBirth')::date);$$);
  v_def:=replace(v_def,$$perform reservations_private.require_public_registration_member_age(v_event.start_date,v_dob,v_role);$$,
   $$perform reservations_private.require_public_registration_member_age(v_event.start_date,v_dob,v_role); if v_ordinal>0 and reservations_private.public_registration_registration_state(v_event.id,v_member->>'phone',v_member->>'fullName',v_dob) is not null then raise exception 'PUBLIC_REGISTRATION_MEMBER_ALREADY_REGISTERED' using errcode='23505';end if;$$);
  if position('public_registration_registration_state(v_event.id,v_primary->>''phone'',v_primary->>''fullName''' in v_def)=0 or position('v_ordinal>0 and reservations_private.public_registration_registration_state' in v_def)=0 then raise exception 'SUBMIT_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='reservations' and p.proname='public_registration_add_family_member';
 if position('active_booking_exists(e.id,p_member->>''phone'',p_member->>''fullName'',v_dob)' in v_def)=0 then
  v_def:=replace(v_def,$$perform reservations_private.require_public_registration_member_age(e.start_date,v_dob,role);$$,
   $$perform reservations_private.require_public_registration_member_age(e.start_date,v_dob,role);if reservations_private.public_registration_active_booking_exists(e.id,p_member->>'phone',p_member->>'fullName',v_dob) then raise exception 'PUBLIC_REGISTRATION_MEMBER_ALREADY_REGISTERED' using errcode='23505';end if;$$);
  if position('active_booking_exists(e.id,p_member->>''phone'',p_member->>''fullName'',v_dob)' in v_def)=0 then raise exception 'ADD_MEMBER_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='reservations_private' and p.proname='approve_public_registration_member';
 if position('active_booking_exists(r.event_id,m.phone,m.full_name,m.date_of_birth)' in v_def)=0 then
  v_def:=replace(v_def,$$if p_choice='new' and m.role='adult' and reservations_private.public_registration_active_booking_exists(r.event_id,m.phone) then$$,
   $$if p_choice='new' and reservations_private.public_registration_active_booking_exists(r.event_id,m.phone,m.full_name,m.date_of_birth) then$$);
  if position('active_booking_exists(r.event_id,m.phone,m.full_name,m.date_of_birth)' in v_def)=0 then raise exception 'APPROVE_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='reservations_private' and p.proname='decide_public_registration_family_request';
 if position('active_booking_exists(r.event_id,pm.phone,pm.full_name,pm.date_of_birth)' in v_def)=0 then
  v_def:=replace(v_def,$$reservations_private.public_registration_active_booking_exists(r.event_id,pm.phone) then$$,
   $$reservations_private.public_registration_active_booking_exists(r.event_id,pm.phone,pm.full_name,pm.date_of_birth) then$$);
  if position('active_booking_exists(r.event_id,pm.phone,pm.full_name,pm.date_of_birth)' in v_def)=0 then raise exception 'DECIDE_PATCH_FAILED'; end if;
  execute v_def;
 end if;
end $migration$;
