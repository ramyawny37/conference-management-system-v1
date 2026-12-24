-- Public registration: block people who are already registered in the event.
-- 1) helper functions (request / active booking by phone key)
-- 2) public check endpoint used by the first page of the public form
-- 3) submit_family + add_family_member use the same guard
-- 4) staff review cannot create a "new" person when the phone already has an active booking

create or replace function reservations_private.public_registration_active_booking_exists(p_event_id uuid, p_phone text)
returns boolean
language sql stable security definer set search_path=''
as $function$
 select nullif(platform_private.person_phone_key(p_phone),'') is not null and exists(
  select 1
  from reservations.bookings b
  join reservations.participants p on p.id=b.participant_id and p.scope_partition_id=b.scope_partition_id
  where b.event_id=p_event_id and b.lifecycle_status='active'
    and platform_private.person_phone_key(p.phone)=platform_private.person_phone_key(p_phone));
$function$;

create or replace function reservations_private.public_registration_registration_state(p_event_id uuid, p_phone text)
returns text
language sql stable security definer set search_path=''
as $function$
 select case
  when nullif(platform_private.person_phone_key(p_phone),'') is null then null
  when exists(
    select 1 from reservations.public_registration_requests r
    left join reservations.bookings b on b.id=r.booking_id
    where r.event_id=p_event_id
      and platform_private.person_phone_key(r.submitted_phone)=platform_private.person_phone_key(p_phone)
      and (r.state in('submitted','under_review','waitlisted') or (r.state='approved' and b.lifecycle_status='active'))
  ) then 'request'
  when reservations_private.public_registration_active_booking_exists(p_event_id,p_phone) then 'booking'
  else null end;
$function$;

create or replace function reservations.public_registration_check_registered(p_public_id uuid, p_phone text, p_fingerprint_digest bytea)
returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare v_channel reservations.public_registration_channels%rowtype; v_state text;
begin
 if nullif(btrim(coalesce(p_phone,'')),'') is null or char_length(btrim(p_phone))>20 then
  raise exception 'PUBLIC_REGISTRATION_ARGUMENT_INVALID' using errcode='22023';
 end if;
 select * into v_channel from reservations.public_registration_channels where public_id=p_public_id and enabled for key share;
 if not found then raise exception 'PUBLIC_REGISTRATION_NOT_FOUND' using errcode='P0002'; end if;
 perform reservations_private.public_registration_rate_limit(v_channel.id,p_fingerprint_digest,30);
 v_state:=reservations_private.public_registration_registration_state(v_channel.event_id,p_phone);
 return jsonb_build_object('state',coalesce(v_state,'none'));
end $function$;

revoke all on function reservations.public_registration_check_registered(uuid,text,bytea) from public, anon, authenticated;
revoke all on function reservations_private.public_registration_active_booking_exists(uuid,text) from public, anon, authenticated;
revoke all on function reservations_private.public_registration_registration_state(uuid,text) from public, anon, authenticated;

do $migration$
declare v_def text; v_name text;
begin
 -- gateway: new operation
 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='public_registration_gateway';
 if v_def is null then raise exception 'PUBLIC_REGISTRATION_GATEWAY_NOT_FOUND'; end if;
 if position('check_registered' in v_def)=0 then
  v_def:=replace(v_def,
   $$ elsif p_operation='status_family' then$$,
   $$ elsif p_operation='check_registered' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['fingerprintDigest','phone','publicId']);
  return reservations.public_registration_check_registered((p_args->>'publicId')::uuid,p_args->>'phone',decode(replace(p_args->>'fingerprintDigest',chr(92)||'x',''),'hex'));
 elsif p_operation='status_family' then$$);
  if position('check_registered' in v_def)=0 then raise exception 'PUBLIC_REGISTRATION_GATEWAY_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 -- submit_family
 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='reservations' and p.proname='public_registration_submit_family';
 if v_def is null then raise exception 'PUBLIC_REGISTRATION_SUBMIT_FAMILY_NOT_FOUND'; end if;
 if position('PUBLIC_REGISTRATION_ALREADY_REGISTERED' in v_def)=0 then
  v_def:=replace(v_def,E'v_guardian_member jsonb;\nbegin',E'v_guardian_member jsonb;v_state text;\nbegin');
  v_def:=replace(v_def,
   $$ if exists(select 1 from reservations.public_registration_requests r left join reservations.bookings b on b.id=r.booking_id where r.event_id=v_event.id and platform_private.person_phone_key(r.submitted_phone)=platform_private.person_phone_key(v_primary->>'phone') and (r.state in('submitted','under_review','waitlisted') or (r.state='approved' and b.lifecycle_status='active'))) then raise exception 'PUBLIC_REGISTRATION_ALREADY_EXISTS' using errcode='23505';end if;$$,
   $$ v_state:=reservations_private.public_registration_registration_state(v_event.id,v_primary->>'phone'); if v_state='request' then raise exception 'PUBLIC_REGISTRATION_ALREADY_EXISTS' using errcode='23505'; elsif v_state='booking' then raise exception 'PUBLIC_REGISTRATION_ALREADY_REGISTERED' using errcode='23505'; end if;$$);
  v_def:=replace(v_def,
   $$raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode='22023';end if;end if;$$,
   $$raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode='22023';end if; if reservations_private.public_registration_registration_state(v_event.id,v_member->>'phone') is not null then raise exception 'PUBLIC_REGISTRATION_MEMBER_ALREADY_REGISTERED' using errcode='23505';end if;end if;$$);
  if position('PUBLIC_REGISTRATION_ALREADY_REGISTERED' in v_def)=0 or position('PUBLIC_REGISTRATION_MEMBER_ALREADY_REGISTERED' in v_def)=0 or position('v_state text' in v_def)=0 then raise exception 'PUBLIC_REGISTRATION_SUBMIT_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 -- add_family_member
 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='reservations' and p.proname='public_registration_add_family_member';
 if v_def is null then raise exception 'PUBLIC_REGISTRATION_ADD_MEMBER_NOT_FOUND'; end if;
 if position('PUBLIC_REGISTRATION_MEMBER_ALREADY_REGISTERED' in v_def)=0 then
  v_def:=replace(v_def,
   $$raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode='22023';end if;end if;$$,
   $$raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode='22023';end if;if reservations_private.public_registration_active_booking_exists(e.id,p_member->>'phone') then raise exception 'PUBLIC_REGISTRATION_MEMBER_ALREADY_REGISTERED' using errcode='23505';end if;end if;$$);
  if position('PUBLIC_REGISTRATION_MEMBER_ALREADY_REGISTERED' in v_def)=0 then raise exception 'PUBLIC_REGISTRATION_ADD_MEMBER_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 -- staff review: approve_public_registration_member ("new" person)
 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='reservations_private' and p.proname='approve_public_registration_member';
 if v_def is null then raise exception 'PUBLIC_REGISTRATION_APPROVE_MEMBER_NOT_FOUND'; end if;
 if position('PUBLIC_REGISTRATION_PERSON_ALREADY_REGISTERED' in v_def)=0 then
  v_def:=replace(v_def,
   $$if m.review_state not in('pending','waitlisted')then raise exception 'PUBLIC_REGISTRATION_MEMBER_STATE_CONFLICT' using errcode='40001';end if;$$,
   $$if m.review_state not in('pending','waitlisted')then raise exception 'PUBLIC_REGISTRATION_MEMBER_STATE_CONFLICT' using errcode='40001';end if;
 if p_choice='new' and m.role='adult' and reservations_private.public_registration_active_booking_exists(r.event_id,m.phone) then raise exception 'PUBLIC_REGISTRATION_PERSON_ALREADY_REGISTERED' using errcode='22023';end if;$$);
  if position('PUBLIC_REGISTRATION_PERSON_ALREADY_REGISTERED' in v_def)=0 then raise exception 'PUBLIC_REGISTRATION_APPROVE_MEMBER_PATCH_FAILED'; end if;
  execute v_def;
 end if;

 -- staff review: decide_public_registration_family_request (head "new" person)
 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='reservations_private' and p.proname='decide_public_registration_family_request';
 if v_def is null then raise exception 'PUBLIC_REGISTRATION_DECIDE_FAMILY_NOT_FOUND'; end if;
 if position('PUBLIC_REGISTRATION_PERSON_ALREADY_REGISTERED' in v_def)=0 then
  v_def:=replace(v_def,
   $$ if choice='existing' then
   select c into candidate from jsonb_array_elements(reservations_private.public_registration_identity_candidates(r.event_id,pm.full_name,pm.phone,10))$$,
   $$ if choice='new' and reservations_private.public_registration_active_booking_exists(r.event_id,pm.phone) then raise exception 'PUBLIC_REGISTRATION_PERSON_ALREADY_REGISTERED' using errcode='22023';end if;
 if choice='existing' then
   select c into candidate from jsonb_array_elements(reservations_private.public_registration_identity_candidates(r.event_id,pm.full_name,pm.phone,10))$$);
  if position('PUBLIC_REGISTRATION_PERSON_ALREADY_REGISTERED' in v_def)=0 then raise exception 'PUBLIC_REGISTRATION_DECIDE_FAMILY_PATCH_FAILED'; end if;
  execute v_def;
 end if;
end $migration$;
