begin;

-- Staff adds one family member to an existing guardian booking.
-- A guardian whose booking has no family yet gets a staff family wrapper (source='staff')
-- built around the existing booking; the booking itself is never changed.
-- The staff member decides the place later; nothing is assigned here.
create or replace function reservations_private.add_staff_family_member(
  p_device_id uuid,
  p_args jsonb
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_operation_id uuid;
  v_booking_id uuid;
  v_member jsonb;
  v_resolution jsonb;
  v_booking reservations.bookings%rowtype;
  v_participant reservations.participants%rowtype;
  v_event reservations.events%rowtype;
  v_context jsonb;
  v_actor uuid;
  v_guardian reservations.public_registration_request_members%rowtype;
  v_request reservations.public_registration_requests%rowtype;
  v_intent bytea;
  v_key uuid;
  v_role text;
  v_type uuid;
  v_dob date;
  v_sector text;
  v_sector_other text;
  v_candidates jsonb;
  v_choice text;
  v_person uuid;
  v_ordinal integer;
  v_existing reservations.public_registration_request_members%rowtype;
  v_result jsonb;
begin
  perform platform_private.require_exact_jsonb_keys(p_args, array['p_operation_id','p_booking_id','p_member','p_resolution']);
  v_operation_id := (p_args->>'p_operation_id')::uuid;
  v_booking_id := (p_args->>'p_booking_id')::uuid;
  v_member := p_args->'p_member';
  v_resolution := p_args->'p_resolution';
  if v_operation_id is null or v_booking_id is null or jsonb_typeof(v_member) <> 'object' then
    raise exception 'STAFF_FAMILY_MEMBER_ARGUMENT_INVALID' using errcode = '22023';
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(v_member) k)
     <> array['bookingTypeId','church','cityOrVillage','dateOfBirth','fullName','gender','governorate',
              'guardianMemberKey','memberKey','notes','phone','role','serviceSector','serviceSectorOther']::text[] then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_SHAPE_INVALID' using errcode = '22023';
  end if;

  select * into v_booking from reservations.bookings where id = v_booking_id;
  if not found then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode = 'P0002'; end if;
  v_context := reservations_private.resolve_event_scope(p_device_id, v_booking.event_id, 'reservations.booking.create');
  v_actor := (v_context->>'actorUserId')::uuid;
  select * into v_booking from reservations.bookings
  where id = v_booking_id and scope_partition_id = (v_context->>'scopePartitionId')::uuid for update;
  if not found then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_booking.lifecycle_status <> 'active' then
    raise exception 'STAFF_FAMILY_GUARDIAN_BOOKING_INACTIVE' using errcode = '22023';
  end if;
  select * into v_event from reservations.events where id = v_booking.event_id for key share;

  v_intent := extensions.digest(convert_to(jsonb_build_object('b', v_booking_id, 'm', v_member)::text, 'UTF8'), 'sha256');
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('staff-family-add-member:' || v_booking_id::text || ':' || v_operation_id::text, 0));

  v_key := (v_member->>'memberKey')::uuid;
  v_role := v_member->>'role';
  v_type := nullif(v_member->>'bookingTypeId', '')::uuid;
  v_sector := v_member->>'serviceSector';
  v_sector_other := nullif(btrim(coalesce(v_member->>'serviceSectorOther', '')), '');

  -- Idempotent replay.
  select m.* into v_existing from reservations.public_registration_request_members m
  where m.member_key = v_key and m.submit_operation_id = v_operation_id;
  if found then
    if v_existing.submit_intent_digest <> v_intent then
      raise exception 'RESERVATIONS_OPERATION_IDEMPOTENCY_CONFLICT' using errcode = '40001';
    end if;
    return jsonb_build_object('requestId', v_existing.request_id, 'memberKey', v_existing.member_key,
      'reviewState', v_existing.review_state, 'resolvedPersonId', v_existing.resolved_person_id,
      'bookingId', v_existing.booking_id);
  end if;

  if v_role not in ('adult','child_paid','child_dependent') then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_ROLE_INVALID' using errcode = '22023';
  end if;
  if nullif(btrim(v_member->>'fullName'), '') is null or nullif(v_member->>'dateOfBirth', '') is null
     or (v_member->>'gender') not in ('male','female') then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_IDENTITY_REQUIRED' using errcode = '22023';
  end if;
  v_dob := (v_member->>'dateOfBirth')::date;
  perform reservations_private.require_public_registration_member_age(v_event.start_date, v_dob, v_role);
  if nullif(btrim(v_member->>'governorate'), '') is null then
    raise exception 'PUBLIC_REGISTRATION_GOVERNORATE_REQUIRED' using errcode = '22023';
  end if;
  if v_sector not in ('widows','widows-daughters','discipleship-primary-prep','discipleship-secondary-university',
                      'worship','media','servant-preparation','administration','house-of-prayer','other')
     or (v_sector = 'other' and v_sector_other is null) or (v_sector <> 'other' and v_sector_other is not null) then
    raise exception 'PUBLIC_REGISTRATION_SERVICE_SECTOR_INVALID' using errcode = '22023';
  end if;
  if v_role = 'child_dependent' then
    if v_type is not null then raise exception 'PUBLIC_REGISTRATION_DEPENDENT_INVALID' using errcode = '22023'; end if;
  elsif v_type is null or not exists (
    select 1 from reservations.booking_types bt where bt.id = v_type and bt.event_id = v_event.id and bt.active) then
    raise exception 'PUBLIC_REGISTRATION_BOOKING_TYPE_UNAVAILABLE' using errcode = '22023';
  end if;
  if v_role = 'adult' and char_length(btrim(coalesce(v_member->>'phone', ''))) not between 7 and 20 then
    raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_REQUIRED' using errcode = '22023';
  end if;

  -- The guardian is the approved primary/adult whose booking this is.
  select m.* into v_guardian from reservations.public_registration_request_members m
  where m.booking_id = v_booking_id and m.review_state = 'approved' and m.role in ('primary','adult');
  if not found then
    select * into v_participant from reservations.participants where id = v_booking.participant_id;
    if v_participant.person_id is null or v_participant.gender_snapshot is null
       or v_participant.date_of_birth_snapshot is null or nullif(btrim(coalesce(v_participant.phone, '')), '') is null then
      raise exception 'STAFF_FAMILY_GUARDIAN_PROFILE_INCOMPLETE' using errcode = '22023';
    end if;
  else
    select * into v_request from reservations.public_registration_requests where id = v_guardian.request_id for update;
  end if;

  -- Identity decision first; nothing is written until it is settled.
  if v_resolution is null or jsonb_typeof(v_resolution) <> 'object' then
    select coalesce(jsonb_agg(c), '[]'::jsonb) into v_candidates
    from jsonb_array_elements(reservations_private.public_registration_identity_candidates(
      v_event.id, btrim(v_member->>'fullName'), btrim(coalesce(v_member->>'phone', '')), 10)) c
    where coalesce((c->>'hasEventBooking')::boolean, false) = false;
    if jsonb_array_length(v_candidates) > 0 then
      return jsonb_build_object('identityResolutionRequired', true,
        'members', jsonb_build_array(jsonb_build_object('memberKey', v_key, 'candidates', v_candidates)));
    end if;
    v_resolution := jsonb_build_object('decision', 'new');
  end if;
  v_choice := v_resolution->>'decision';
  v_person := nullif(v_resolution->>'personId', '')::uuid;
  if v_choice not in ('existing','new') or (v_choice = 'existing' and v_person is null) or (v_choice = 'new' and v_person is not null) then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_RESOLUTION_REQUIRED' using errcode = '22023';
  end if;

  -- Build the staff family wrapper around a booking that has none.
  if v_guardian.id is null then
    insert into reservations.public_registration_requests(
      id, channel_id, event_id, source, submit_operation_id, submit_intent_digest, request_reference,
      tracking_secret_digest, booking_type_id, submitted_full_name, submitted_phone, submitted_gender,
      submitted_date_of_birth, submitted_church, submitted_governorate, submitted_city_or_village,
      submitted_service_sector, submitted_service_sector_other, state, decided_at, decided_by,
      decided_by_device_id, resolved_person_id, booking_id)
    values(
      extensions.gen_random_uuid(), null, v_event.id, 'staff',
      extensions.uuid_generate_v5(v_operation_id, 'family-root'), v_intent,
      'ST-' || upper(substr(replace(extensions.gen_random_uuid()::text, '-', ''), 1, 12)),
      null, v_booking.booking_type_id, v_participant.full_name, btrim(v_participant.phone),
      v_participant.gender_snapshot, v_participant.date_of_birth_snapshot, coalesce(v_participant.church, ''),
      coalesce(v_participant.governorate, ''), coalesce(v_participant.city_or_village, ''),
      v_participant.service_sector, v_participant.service_sector_other,
      'approved', statement_timestamp(), v_actor, p_device_id, v_participant.person_id, v_booking.id)
    returning * into v_request;
    insert into reservations.public_registration_request_members(
      request_id, member_key, ordinal, role, guardian_member_key, booking_type_id, full_name, phone, gender,
      date_of_birth, church, governorate, city_or_village, service_sector, service_sector_other, notes,
      review_state, resolved_person_id, booking_id, decided_at, decided_by, decided_by_device_id)
    values(
      v_request.id, extensions.gen_random_uuid(), 0, 'primary', null, v_booking.booking_type_id,
      v_participant.full_name, btrim(v_participant.phone), v_participant.gender_snapshot,
      v_participant.date_of_birth_snapshot, coalesce(v_participant.church, ''), coalesce(v_participant.governorate, ''),
      coalesce(v_participant.city_or_village, ''), v_participant.service_sector, v_participant.service_sector_other,
      null, 'approved', v_participant.person_id, v_booking.id, statement_timestamp(), v_actor, p_device_id)
    returning * into v_guardian;
  end if;

  if (select count(*) from reservations.public_registration_request_members where request_id = v_request.id) >= 12 then
    raise exception 'PUBLIC_REGISTRATION_FAMILY_SIZE_INVALID' using errcode = '22023';
  end if;
  if v_role = 'adult' and platform_private.person_phone_key(v_member->>'phone') = platform_private.person_phone_key(v_guardian.phone) then
    raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_MUST_BE_INDEPENDENT' using errcode = '22023';
  end if;
  if exists (select 1 from reservations.public_registration_request_members x
             where x.request_id = v_request.id and x.member_key = v_key)
     or (nullif(btrim(coalesce(v_member->>'phone', '')), '') is not null and exists (
         select 1 from reservations.public_registration_request_members x
         where x.request_id = v_request.id
           and platform_private.person_phone_key(x.phone) = platform_private.person_phone_key(v_member->>'phone'))) then
    raise exception 'PUBLIC_REGISTRATION_ALREADY_EXISTS' using errcode = '23505';
  end if;

  select coalesce(max(ordinal), -1) + 1 into v_ordinal
  from reservations.public_registration_request_members where request_id = v_request.id;

  -- Children share the guardian's context; adults keep what staff entered.
  insert into reservations.public_registration_request_members(
    request_id, member_key, ordinal, role, guardian_member_key, booking_type_id, full_name, phone, gender,
    date_of_birth, church, governorate, city_or_village, service_sector, service_sector_other, notes,
    submit_operation_id, submit_intent_digest)
  values(
    v_request.id, v_key, v_ordinal, v_role,
    case when v_role = 'adult' then null else v_guardian.member_key end,
    v_type, btrim(v_member->>'fullName'), btrim(coalesce(v_member->>'phone', '')), v_member->>'gender', v_dob,
    case when v_role = 'adult' then coalesce(v_member->>'church', '') else v_guardian.church end,
    case when v_role = 'adult' then btrim(v_member->>'governorate') else v_guardian.governorate end,
    case when v_role = 'adult' then coalesce(v_member->>'cityOrVillage', '') else v_guardian.city_or_village end,
    case when v_role = 'adult' then v_sector else v_guardian.service_sector end,
    case when v_role = 'adult' then v_sector_other else v_guardian.service_sector_other end,
    nullif(v_member->>'notes', ''), v_operation_id, v_intent);
  update reservations.public_registration_requests
  set revision = revision + 1, updated_at = statement_timestamp() where id = v_request.id;

  v_result := reservations_private.approve_public_registration_member(
    p_device_id, v_operation_id, v_request.id, v_key, v_choice, v_person, null);
  perform reservations_private.audit(v_context, 'staff_family_member.added', 'public_registration_request',
    v_request.id, v_operation_id, null, v_result);
  return v_result || jsonb_build_object('requestId', v_request.id, 'identityResolutionRequired', false);
end
$fn$;

revoke all on function reservations_private.add_staff_family_member(uuid, jsonb) from public, anon, authenticated;

commit;
