begin;

-- Staff edits or removes a dependent child (no booking of its own) of an approved family.
-- Members with a booking are edited/removed through their own booking.

create or replace function reservations_private.update_staff_family_dependent(
  p_device_id uuid,
  p_args jsonb
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_operation_id uuid;
  v_request_id uuid;
  v_key uuid;
  v_patch jsonb;
  v_request reservations.public_registration_requests%rowtype;
  v_member reservations.public_registration_request_members%rowtype;
  v_event reservations.events%rowtype;
  v_context jsonb;
  v_actor uuid;
  v_person platform.people%rowtype;
  v_dob date;
  v_name text;
  v_phone text;
  v_gender text;
  v_notes text;
begin
  perform platform_private.require_exact_jsonb_keys(p_args, array['p_operation_id','p_request_id','p_member_key','p_patch']);
  v_operation_id := (p_args->>'p_operation_id')::uuid;
  v_request_id := (p_args->>'p_request_id')::uuid;
  v_key := (p_args->>'p_member_key')::uuid;
  v_patch := p_args->'p_patch';
  if v_operation_id is null or v_request_id is null or v_key is null or jsonb_typeof(v_patch) <> 'object'
     or (select array_agg(k order by k) from jsonb_object_keys(v_patch) k) <> array['dateOfBirth','fullName','gender','notes','phone']::text[] then
    raise exception 'STAFF_FAMILY_DEPENDENT_ARGUMENT_INVALID' using errcode = '22023';
  end if;

  select * into v_request from reservations.public_registration_requests where id = v_request_id for update;
  if not found then raise exception 'PUBLIC_REGISTRATION_REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  v_context := reservations_private.resolve_event_scope(p_device_id, v_request.event_id, 'reservations.booking.create');
  v_actor := (v_context->>'actorUserId')::uuid;
  select * into v_event from reservations.events where id = v_request.event_id for key share;
  select * into v_member from reservations.public_registration_request_members
  where request_id = v_request.id and member_key = v_key for update;
  if not found or v_member.role <> 'child_dependent' or v_member.review_state <> 'approved' or v_member.resolved_person_id is null then
    raise exception 'STAFF_FAMILY_DEPENDENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_name := btrim(coalesce(v_patch->>'fullName', ''));
  v_phone := btrim(coalesce(v_patch->>'phone', ''));
  v_gender := v_patch->>'gender';
  v_notes := nullif(btrim(coalesce(v_patch->>'notes', '')), '');
  if v_name = '' or char_length(v_name) > 200 or v_gender not in ('male','female') or nullif(v_patch->>'dateOfBirth', '') is null then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_IDENTITY_REQUIRED' using errcode = '22023';
  end if;
  v_dob := (v_patch->>'dateOfBirth')::date;
  perform reservations_private.require_public_registration_member_age(v_event.start_date, v_dob, 'child_dependent');
  if v_phone <> '' and (char_length(v_phone) > 20 or exists (
    select 1 from reservations.public_registration_request_members x
    where x.request_id = v_request.id and x.id <> v_member.id
      and platform_private.person_phone_key(x.phone) = platform_private.person_phone_key(v_phone))) then
    raise exception 'PUBLIC_REGISTRATION_ALREADY_EXISTS' using errcode = '23505';
  end if;

  -- Same central person, updated through the shared people path (revision-checked).
  select * into v_person from platform.people where id = v_member.resolved_person_id;
  perform platform_private.update_canonical_person(
    p_device_id, v_actor, v_person.id, v_person.revision,
    jsonb_build_object('fullName', v_name, 'phone', v_phone, 'gender', v_gender, 'dateOfBirth', v_patch->>'dateOfBirth'),
    v_operation_id, 'reservations', 'reservations.people.manage',
    jsonb_build_object('source', 'staff_family_dependent_update', 'requestId', v_request.id));

  update reservations.public_registration_request_members
  set full_name = v_name, phone = v_phone, gender = v_gender, date_of_birth = v_dob, notes = v_notes
  where id = v_member.id;
  update reservations.public_registration_requests set revision = revision + 1, updated_at = statement_timestamp()
  where id = v_request.id;

  perform reservations_private.audit(v_context, 'staff_family_dependent.updated', 'public_registration_request_member',
    v_member.id, v_operation_id, to_jsonb(v_member), v_patch);
  return jsonb_build_object('requestId', v_request.id, 'memberKey', v_key, 'updated', true);
end
$fn$;

create or replace function reservations_private.remove_staff_family_dependent(
  p_device_id uuid,
  p_args jsonb
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_operation_id uuid;
  v_request_id uuid;
  v_key uuid;
  v_request reservations.public_registration_requests%rowtype;
  v_member reservations.public_registration_request_members%rowtype;
  v_event reservations.events%rowtype;
  v_context jsonb;
  v_actor uuid;
  v_participation uuid;
begin
  perform platform_private.require_exact_jsonb_keys(p_args, array['p_operation_id','p_request_id','p_member_key']);
  v_operation_id := (p_args->>'p_operation_id')::uuid;
  v_request_id := (p_args->>'p_request_id')::uuid;
  v_key := (p_args->>'p_member_key')::uuid;
  if v_operation_id is null or v_request_id is null or v_key is null then
    raise exception 'STAFF_FAMILY_DEPENDENT_ARGUMENT_INVALID' using errcode = '22023';
  end if;
  select * into v_request from reservations.public_registration_requests where id = v_request_id for update;
  if not found then raise exception 'PUBLIC_REGISTRATION_REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  v_context := reservations_private.resolve_event_scope(p_device_id, v_request.event_id, 'reservations.booking.create');
  v_actor := (v_context->>'actorUserId')::uuid;
  select * into v_event from reservations.events where id = v_request.event_id for key share;
  select * into v_member from reservations.public_registration_request_members
  where request_id = v_request.id and member_key = v_key for update;
  if not found then raise exception 'STAFF_FAMILY_DEPENDENT_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_member.role <> 'child_dependent' then
    raise exception 'STAFF_FAMILY_DEPENDENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_member.review_state = 'rejected' and v_member.decision_operation_id = v_operation_id then
    return jsonb_build_object('requestId', v_request.id, 'memberKey', v_key, 'removed', true);
  end if;
  if v_member.review_state <> 'approved' then
    raise exception 'STAFF_FAMILY_DEPENDENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- A placed child must be unplaced first; removal never moves anyone.
  if v_event.conference_id is not null and v_member.resolved_person_id is not null then
    select cp.id into v_participation from public.conference_participations cp
    where cp.conference_id = v_event.conference_id and cp.person_id = v_member.resolved_person_id;
    if v_participation is not null then
      if exists (select 1 from public.conference_accommodation_occupancies o where o.participation_id = v_participation) then
        raise exception 'STAFF_FAMILY_DEPENDENT_HAS_ACCOMMODATION' using errcode = '22023';
      end if;
      begin
        delete from public.conference_participations where id = v_participation;
      exception when foreign_key_violation then
        raise exception 'STAFF_FAMILY_DEPENDENT_HAS_CONFERENCE_DATA' using errcode = '22023';
      end;
    end if;
  end if;

  delete from reservations.event_guardian_children where request_member_id = v_member.id;
  update reservations.public_registration_request_members
  set review_state = 'rejected', decided_at = statement_timestamp(), decided_by = v_actor,
      decided_by_device_id = p_device_id, decision_reason = 'removed_by_staff', decision_operation_id = v_operation_id
  where id = v_member.id;
  update reservations.public_registration_requests set revision = revision + 1, updated_at = statement_timestamp()
  where id = v_request.id;
  perform reservations_private.audit(v_context, 'staff_family_dependent.removed', 'public_registration_request_member',
    v_member.id, v_operation_id, to_jsonb(v_member), null);
  return jsonb_build_object('requestId', v_request.id, 'memberKey', v_key, 'removed', true);
end
$fn$;

revoke all on function reservations_private.update_staff_family_dependent(uuid, jsonb) from public, anon, authenticated;
revoke all on function reservations_private.remove_staff_family_dependent(uuid, jsonb) from public, anon, authenticated;

commit;
