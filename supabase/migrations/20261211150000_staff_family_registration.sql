-- Staff-created family registration for Reservations.
--
-- A family stays modelled as a registration request with members, because the
-- family projection (booking_family_context, event_guardian_children and the
-- conference participation guardian/family-root projection) is derived from the
-- request members. A staff-created family is therefore a request whose source is
-- 'staff': it has no public channel and no tracking secret, and it is approved in
-- the same transaction through the existing family approval path, so central
-- people matching, booking creation, capacity checks and the conference
-- projection stay on one code path.
begin;

-- 1. Request source -----------------------------------------------------------
alter table reservations.public_registration_requests
  add column if not exists source text not null default 'public';

alter table reservations.public_registration_requests
  drop constraint if exists public_registration_requests_source_check;
alter table reservations.public_registration_requests
  add constraint public_registration_requests_source_check
  check (source in ('public','staff'));

alter table reservations.public_registration_requests
  alter column channel_id drop not null,
  alter column tracking_secret_digest drop not null;

alter table reservations.public_registration_requests
  drop constraint if exists public_registration_requests_source_channel_check;
alter table reservations.public_registration_requests
  add constraint public_registration_requests_source_channel_check
  check (
    (source = 'public' and channel_id is not null and tracking_secret_digest is not null)
    or (source = 'staff' and channel_id is null and tracking_secret_digest is null)
  );

create unique index if not exists public_registration_requests_staff_operation_key
  on reservations.public_registration_requests (event_id, submit_operation_id)
  where source = 'staff';
create unique index if not exists public_registration_requests_staff_reference_key
  on reservations.public_registration_requests (event_id, request_reference)
  where source = 'staff';

-- 2. Guard every public-channel side effect for staff requests ----------------
create or replace function pg_temp.patch_function(p_function regprocedure, p_anchor text, p_replacement text)
returns void language plpgsql as $patch$
declare v_definition text;
begin
  select pg_get_functiondef(p_function) into v_definition;
  if position(p_replacement in v_definition) > 0 then return; end if;
  if position(p_anchor in v_definition) = 0 then
    raise exception 'STAFF_FAMILY_PATCH_ANCHOR_MISMATCH: %', p_function::text;
  end if;
  execute replace(v_definition, p_anchor, p_replacement);
end
$patch$;

select pg_temp.patch_function(
  'platform_private.stage_public_registration_request_notification()'::regprocedure,
  E'begin\n  select c.public_id into v_public_id from reservations.public_registration_channels c',
  E'begin\n  if new.source = \'staff\' then return new; end if;\n  select c.public_id into v_public_id from reservations.public_registration_channels c'
);

select pg_temp.patch_function(
  'platform_private.stage_public_registration_decision_notification(uuid,uuid,text)'::regprocedure,
  E'  select c.public_id into v_public_id\n  from reservations.public_registration_channels c\n  where c.id=r.channel_id and c.event_id=r.event_id;',
  E'  if r.source = \'staff\' then return; end if;\n  select c.public_id into v_public_id\n  from reservations.public_registration_channels c\n  where c.id=r.channel_id and c.event_id=r.event_id;'
);

select pg_temp.patch_function(
  'platform_private.stage_public_registration_member_decision_notification(uuid,uuid,uuid,text)'::regprocedure,
  E'  select c.public_id into v_public_id\n  from reservations.public_registration_channels c\n  where c.id=r.channel_id and c.event_id=r.event_id;',
  E'  if r.source = \'staff\' then return; end if;\n  select c.public_id into v_public_id\n  from reservations.public_registration_channels c\n  where c.id=r.channel_id and c.event_id=r.event_id;'
);

-- Staff families are not inbox requests; the review inbox lists public ones only.
select pg_temp.patch_function(
  'reservations_private.list_public_registration_requests(uuid,uuid,text,integer)'::regprocedure,
  'where request.event_id=p_event_id',
  'where request.event_id=p_event_id and request.source=''public'''
);

-- 3. Create and approve a family in one atomic operation -----------------------
create or replace function reservations_private.create_staff_family_registration(
  p_device_id uuid,
  p_args jsonb
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_operation_id uuid;
  v_event_id uuid;
  v_members jsonb;
  v_context jsonb;
  v_event reservations.events%rowtype;
  v_existing reservations.public_registration_requests%rowtype;
  v_primary jsonb;
  v_member jsonb;
  v_guardian_member jsonb;
  v_intent bytea;
  v_request_id uuid := extensions.gen_random_uuid();
  v_reference text;
  v_count integer;
  v_ordinal integer := 0;
  v_key uuid;
  v_guardian uuid;
  v_role text;
  v_type uuid;
  v_sector text;
  v_sector_other text;
  v_governorate text;
  v_dob date;
  v_resolution jsonb;
  v_resolutions jsonb := '{}'::jsonb;
  v_candidates jsonb;
  v_unresolved jsonb := '[]'::jsonb;
  v_decision jsonb;
  v_result jsonb;
begin
  perform platform_private.require_exact_jsonb_keys(p_args, array['p_operation_id','p_event_id','p_members']);
  v_operation_id := (p_args->>'p_operation_id')::uuid;
  v_event_id := (p_args->>'p_event_id')::uuid;
  v_members := p_args->'p_members';
  if v_operation_id is null or v_event_id is null or jsonb_typeof(v_members) <> 'array' then
    raise exception 'STAFF_FAMILY_REGISTRATION_ARGUMENT_INVALID' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(v_members);
  if v_count < 1 or v_count > 12 then
    raise exception 'PUBLIC_REGISTRATION_FAMILY_SIZE_INVALID' using errcode = '22023';
  end if;

  v_context := reservations_private.resolve_event_scope(p_device_id, v_event_id, 'reservations.booking.create');
  select * into v_event from reservations.events
  where id = v_event_id and scope_partition_id = (v_context->>'scopePartitionId')::uuid for key share;
  if not found then raise exception 'RESERVATIONS_EVENT_NOT_FOUND' using errcode = 'P0002'; end if;

  v_intent := extensions.digest(convert_to(v_members::text, 'UTF8'), 'sha256');
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('staff-family-registration:' || v_event_id::text || ':' || v_operation_id::text, 0));
  select * into v_existing from reservations.public_registration_requests
  where event_id = v_event_id and submit_operation_id = v_operation_id and source = 'staff';
  if found then
    if v_existing.submit_intent_digest <> v_intent then
      raise exception 'RESERVATIONS_OPERATION_IDEMPOTENCY_CONFLICT' using errcode = '40001';
    end if;
    return coalesce(v_existing.decision_result, '{}'::jsonb)
      || jsonb_build_object('requestId', v_existing.id, 'reference', v_existing.request_reference, 'source', 'staff');
  end if;

  v_primary := v_members->0;
  if coalesce(v_primary->>'role', '') <> 'primary' then
    raise exception 'PUBLIC_REGISTRATION_PRIMARY_REQUIRED' using errcode = '22023';
  end if;
  if nullif(btrim(v_primary->>'phone'), '') is null then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_IDENTITY_REQUIRED' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public-registration-identity:' || v_event.id::text || ':'
      || platform_private.person_phone_key(v_primary->>'phone'), 0));
  if exists (
    select 1 from reservations.public_registration_requests r
    left join reservations.bookings b on b.id = r.booking_id
    where r.event_id = v_event.id
      and platform_private.person_phone_key(r.submitted_phone) = platform_private.person_phone_key(v_primary->>'phone')
      and (r.state in ('submitted','under_review','waitlisted') or (r.state = 'approved' and b.lifecycle_status = 'active'))
  ) then
    raise exception 'PUBLIC_REGISTRATION_ALREADY_EXISTS' using errcode = '23505';
  end if;

  -- Same member rules as a public family submission.
  for v_member in select value from jsonb_array_elements(v_members) loop
    if (select array_agg(k order by k) from jsonb_object_keys(v_member - 'resolution') k)
       <> array['bookingTypeId','church','cityOrVillage','dateOfBirth','fullName','gender','governorate',
                'guardianMemberKey','memberKey','notes','phone','role','serviceSector','serviceSectorOther']::text[] then
      raise exception 'PUBLIC_REGISTRATION_MEMBER_SHAPE_INVALID' using errcode = '22023';
    end if;
    v_key := (v_member->>'memberKey')::uuid;
    v_role := v_member->>'role';
    v_guardian := nullif(v_member->>'guardianMemberKey', '')::uuid;
    v_type := nullif(v_member->>'bookingTypeId', '')::uuid;
    v_sector := v_member->>'serviceSector';
    v_governorate := nullif(btrim(v_member->>'governorate'), '');
    v_sector_other := nullif(btrim(coalesce(v_member->>'serviceSectorOther', '')), '');
    if v_role not in ('primary','adult','child_paid','child_dependent')
       or (v_ordinal = 0 and v_role <> 'primary') or (v_ordinal > 0 and v_role = 'primary') then
      raise exception 'PUBLIC_REGISTRATION_MEMBER_ROLE_INVALID' using errcode = '22023';
    end if;
    if v_role = 'adult' then
      if char_length(btrim(coalesce(v_member->>'phone', ''))) not between 7 and 20 then
        raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_REQUIRED' using errcode = '22023';
      end if;
      if platform_private.person_phone_key(v_member->>'phone') = platform_private.person_phone_key(v_primary->>'phone') then
        raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode = '22023';
      end if;
    end if;
    if nullif(btrim(v_member->>'fullName'), '') is null or nullif(v_member->>'dateOfBirth', '') is null
       or (v_member->>'gender') not in ('male','female') then
      raise exception 'PUBLIC_REGISTRATION_MEMBER_IDENTITY_REQUIRED' using errcode = '22023';
    end if;
    v_dob := (v_member->>'dateOfBirth')::date;
    perform reservations_private.require_public_registration_member_age(v_event.start_date, v_dob, v_role);
    if v_governorate is null or char_length(v_governorate) > 120 then
      raise exception 'PUBLIC_REGISTRATION_GOVERNORATE_REQUIRED' using errcode = '22023';
    end if;
    if v_sector not in ('widows','widows-daughters','discipleship-primary-prep','discipleship-secondary-university',
                        'worship','media','servant-preparation','administration','house-of-prayer','other')
       or (v_sector = 'other' and v_sector_other is null) or (v_sector <> 'other' and v_sector_other is not null) then
      raise exception 'PUBLIC_REGISTRATION_SERVICE_SECTOR_INVALID' using errcode = '22023';
    end if;
    if v_role in ('child_paid','child_dependent') then
      if v_guardian is null then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_INVALID' using errcode = '22023'; end if;
      select g.value into v_guardian_member
      from jsonb_array_elements(v_members) with ordinality as g(value, ord)
      where (g.value->>'memberKey')::uuid = v_guardian and g.value->>'role' in ('primary','adult') and g.ord <= v_ordinal
      limit 1;
      if v_guardian_member is null then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_INVALID' using errcode = '22023'; end if;
      if btrim(v_member->>'governorate') is distinct from btrim(coalesce(v_guardian_member->>'governorate', ''))
         or btrim(coalesce(v_member->>'church', '')) is distinct from btrim(coalesce(v_guardian_member->>'church', ''))
         or btrim(coalesce(v_member->>'cityOrVillage', '')) is distinct from btrim(coalesce(v_guardian_member->>'cityOrVillage', ''))
         or coalesce(v_member->>'serviceSector', '') is distinct from coalesce(v_guardian_member->>'serviceSector', '')
         or btrim(coalesce(v_member->>'serviceSectorOther', '')) is distinct from btrim(coalesce(v_guardian_member->>'serviceSectorOther', '')) then
        raise exception 'PUBLIC_REGISTRATION_GUARDIAN_CONTEXT_MISMATCH' using errcode = '22023';
      end if;
      if v_role = 'child_dependent' then
        if v_type is not null then raise exception 'PUBLIC_REGISTRATION_DEPENDENT_INVALID' using errcode = '22023'; end if;
      elsif v_type is null or not exists (
        select 1 from reservations.booking_types bt where bt.id = v_type and bt.event_id = v_event.id and bt.active) then
        raise exception 'PUBLIC_REGISTRATION_BOOKING_TYPE_UNAVAILABLE' using errcode = '22023';
      end if;
    else
      if v_guardian is not null or v_type is null or not exists (
        select 1 from reservations.booking_types bt where bt.id = v_type and bt.event_id = v_event.id and bt.active) then
        raise exception 'PUBLIC_REGISTRATION_BOOKING_TYPE_UNAVAILABLE' using errcode = '22023';
      end if;
    end if;

    -- Central identity: an explicit choice, or a clean "new person" when nothing similar exists.
    v_resolution := v_member->'resolution';
    if v_resolution is null or jsonb_typeof(v_resolution) <> 'object' then
      select coalesce(jsonb_agg(c), '[]'::jsonb) into v_candidates
      from jsonb_array_elements(reservations_private.public_registration_identity_candidates(
        v_event.id, btrim(v_member->>'fullName'), btrim(coalesce(v_member->>'phone', '')), 10)) c
      where coalesce((c->>'hasEventBooking')::boolean, false) = false;
      if jsonb_array_length(v_candidates) = 0 then
        v_resolution := jsonb_build_object('decision', 'new');
      else
        v_unresolved := v_unresolved || jsonb_build_array(
          jsonb_build_object('memberKey', v_key, 'candidates', v_candidates));
      end if;
    end if;
    if v_resolution is not null then
      v_resolutions := v_resolutions || jsonb_build_object(v_key::text, v_resolution);
    end if;
    v_ordinal := v_ordinal + 1;
  end loop;

  -- Nothing is written until every member has a central-identity decision.
  if jsonb_array_length(v_unresolved) > 0 then
    return jsonb_build_object('identityResolutionRequired', true, 'members', v_unresolved);
  end if;

  v_reference := 'ST-' || upper(substr(replace(v_request_id::text, '-', ''), 1, 12));
  insert into reservations.public_registration_requests(
    id, channel_id, event_id, source, submit_operation_id, submit_intent_digest, request_reference,
    tracking_secret_digest, booking_type_id, submitted_full_name, submitted_phone, submitted_gender,
    submitted_date_of_birth, submitted_church, submitted_governorate, submitted_city_or_village,
    submitted_service_sector, submitted_service_sector_other, submitted_notes)
  values(
    v_request_id, null, v_event.id, 'staff', v_operation_id, v_intent, v_reference,
    null, (v_primary->>'bookingTypeId')::uuid, btrim(v_primary->>'fullName'), btrim(v_primary->>'phone'),
    v_primary->>'gender', (v_primary->>'dateOfBirth')::date, coalesce(v_primary->>'church', ''),
    btrim(v_primary->>'governorate'), coalesce(v_primary->>'cityOrVillage', ''), v_primary->>'serviceSector',
    nullif(btrim(coalesce(v_primary->>'serviceSectorOther', '')), ''), nullif(v_primary->>'notes', ''));

  v_ordinal := 0;
  for v_member in select value from jsonb_array_elements(v_members) loop
    insert into reservations.public_registration_request_members(
      request_id, member_key, ordinal, role, guardian_member_key, booking_type_id, full_name, phone, gender,
      date_of_birth, church, governorate, city_or_village, service_sector, service_sector_other, notes)
    values(
      v_request_id, (v_member->>'memberKey')::uuid, v_ordinal, v_member->>'role',
      nullif(v_member->>'guardianMemberKey', '')::uuid, nullif(v_member->>'bookingTypeId', '')::uuid,
      btrim(v_member->>'fullName'), btrim(coalesce(v_member->>'phone', '')), v_member->>'gender',
      (v_member->>'dateOfBirth')::date, coalesce(v_member->>'church', ''), btrim(v_member->>'governorate'),
      coalesce(v_member->>'cityOrVillage', ''), v_member->>'serviceSector',
      nullif(btrim(coalesce(v_member->>'serviceSectorOther', '')), ''), nullif(v_member->>'notes', ''));
    v_ordinal := v_ordinal + 1;
  end loop;

  -- Approval reuses the existing family decision: booking creation, capacity, central
  -- person link, guardian/root projection and conference participation.
  v_decision := reservations_private.decide_public_registration_family_request(
    p_device_id, v_operation_id, v_request_id,
    (select revision from reservations.public_registration_requests where id = v_request_id),
    'approve', v_resolutions, null);
  v_result := v_decision || jsonb_build_object('requestId', v_request_id, 'reference', v_reference, 'source', 'staff');
  perform reservations_private.audit(
    v_context, 'staff_family_registration.created', 'public_registration_request', v_request_id,
    v_operation_id, null, v_result);
  return v_result;
end
$fn$;

revoke all on function reservations_private.create_staff_family_registration(uuid, jsonb)
  from public, anon, authenticated;

commit;
