-- Intake limit and "over limit" marking for Reservations.
--
-- The owner decides how many bookings are accepted as regular ("primary")
-- bookings. Past that point each booking is either kept primary (using the
-- reserve) or marked "over_limit". An over-limit booking is a complete booking
-- (payments, accommodation, reports); it is only marked, and it is not counted
-- against the intake limit. Nothing here blocks a booking: the existing hard
-- event capacity and the event status keep their behaviour.
--
-- Everything is additive. Existing bookings and members default to 'primary'.
-- Routes added: 'set_event_intake_limit', 'set_booking_intake_class', 'set_public_registration_intake_class'.
begin;

-- 1. Columns -------------------------------------------------------------------
alter table reservations.events
  add column if not exists intake_limit integer
  constraint events_intake_limit_positive check (intake_limit is null or intake_limit >= 1);

alter table reservations.bookings
  add column if not exists intake_class text not null default 'primary'
  constraint bookings_intake_class_check check (intake_class in ('primary', 'over_limit'));

-- The class the owner staged for a member before approval; the booking created
-- on approval receives it.
alter table reservations.public_registration_request_members
  add column if not exists intake_class text not null default 'primary'
  constraint public_registration_request_members_intake_class_check check (intake_class in ('primary', 'over_limit'));

-- 2. The operational booking view exposes the class (columns only appended) ----
create or replace view reservations.bookings_operational with (security_invoker = true) as
 select booking.id,
    booking.booking_number,
    booking.participant_id,
    booking.event_id,
    booking.booking_type_id,
    booking.booking_type_name_snapshot,
    booking.price_snapshot,
    booking.attendance_segments_snapshot,
    booking.notes,
    booking.revision,
    booking.created_at,
    booking.updated_at,
    booking.created_by,
    booking.updated_by,
    booking.scope_partition_id,
    booking.lifecycle_status,
    booking.apologized_at,
    booking.apology_reason,
    booking.apologized_by,
    booking.apologized_by_device_id,
    booking.deleted_at,
    booking.deleted_by,
    booking.deleted_by_device_id,
    booking.intake_class
   from reservations.bookings booking
     join reservations.booking_types booking_type on booking_type.id = booking.booking_type_id
       and booking_type.event_id = booking.event_id
       and booking_type.scope_partition_id = booking.scope_partition_id;

-- 3. Anchor-checked patches of existing functions ------------------------------
create or replace function pg_temp.patch_function(p_function regprocedure, p_anchor text, p_replacement text)
returns void language plpgsql as $patch$
declare v_definition text;
begin
  select pg_get_functiondef(p_function) into v_definition;
  if position(p_replacement in v_definition) > 0 then return; end if;
  if position(p_anchor in v_definition) = 0 then
    raise exception 'INTAKE_CLASS_PATCH_ANCHOR_MISMATCH: %', p_function::text;
  end if;
  execute replace(v_definition, p_anchor, p_replacement);
end
$patch$;

-- create_booking accepts an optional class and stores it on the booking.
select pg_temp.patch_function(
  'reservations_private.mutate_scoped(uuid,text,jsonb)'::regprocedure,
  $a$'p_identity_resolution_token','p_identity_resolution_decision']); v_context:=reservations_private.resolve_event_scope(p_device_id,(p_args->>'p_event_id')::uuid,'reservations.booking.create')$a$,
  $a$'p_identity_resolution_token','p_identity_resolution_decision','p_intake_class']); v_context:=reservations_private.resolve_event_scope(p_device_id,(p_args->>'p_event_id')::uuid,'reservations.booking.create')$a$
);
select pg_temp.patch_function(
  'reservations_private.mutate_scoped(uuid,text,jsonb)'::regprocedure,
  $a$attendance_segments_snapshot,notes,created_by,updated_by) values(v_event.scope_partition_id,v_number,v_id,v_event.id,v_type.id,v_type.name,v_type.price,v_type.eligible_attendance_segments,nullif(p_args->>'p_notes',''),v_actor,v_actor)$a$,
  $a$attendance_segments_snapshot,notes,intake_class,created_by,updated_by) values(v_event.scope_partition_id,v_number,v_id,v_event.id,v_type.id,v_type.name,v_type.price,v_type.eligible_attendance_segments,nullif(p_args->>'p_notes',''),coalesce(nullif(p_args->>'p_intake_class',''),'primary'),v_actor,v_actor)$a$
);

-- Approving a member creates the booking with the class staged on the member.
select pg_temp.patch_function(
  'reservations_private.approve_public_registration_member(uuid,uuid,uuid,uuid,text,uuid,text)'::regprocedure,
  $a$m.gender,m.date_of_birth,case when p_choice='existing' then pid else null end);$a$,
  $a$m.gender,m.date_of_birth,case when p_choice='existing' then pid else null end); if m.intake_class='over_limit' then args:=args||jsonb_build_object('p_intake_class','over_limit'); end if;$a$
);

-- Staff family registration: optional class for the whole family.
select pg_temp.patch_function(
  'reservations_private.create_staff_family_registration(uuid,jsonb)'::regprocedure,
  $a$array['p_operation_id','p_event_id','p_members']);$a$,
  $a$array['p_operation_id','p_event_id','p_members'], array['p_intake_class']);$a$
);
select pg_temp.patch_function(
  'reservations_private.create_staff_family_registration(uuid,jsonb)'::regprocedure,
  E'    v_ordinal := v_ordinal + 1;\n  end loop;\n',
  E'    v_ordinal := v_ordinal + 1;\n  end loop;\n  update reservations.public_registration_request_members\n  set intake_class = coalesce(nullif(p_args->>\'p_intake_class\', \'\'), \'primary\')\n  where request_id = v_request_id;\n'
);

-- Staff add member: optional class for the added member.
select pg_temp.patch_function(
  'reservations_private.add_staff_family_member(uuid,jsonb)'::regprocedure,
  $a$array['p_operation_id','p_booking_id','p_member','p_resolution']);$a$,
  $a$array['p_operation_id','p_booking_id','p_member','p_resolution'], array['p_intake_class']);$a$
);
select pg_temp.patch_function(
  'reservations_private.add_staff_family_member(uuid,jsonb)'::regprocedure,
  E'    nullif(v_member->>\'notes\', \'\'), v_operation_id, v_intent);\n',
  E'    nullif(v_member->>\'notes\', \'\'), v_operation_id, v_intent);\n  update reservations.public_registration_request_members\n  set intake_class = coalesce(nullif(p_args->>\'p_intake_class\', \'\'), \'primary\')\n  where request_id = v_request.id and member_key = v_key;\n'
);

-- 4. New operations --------------------------------------------------------------
create or replace function reservations_private.set_event_intake_limit(p_device_id uuid, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_operation_id uuid;
  v_event_id uuid;
  v_limit integer;
  v_context jsonb;
  v_actor uuid;
  v_event reservations.events%rowtype;
begin
  perform platform_private.require_exact_jsonb_keys(p_args, array['p_operation_id','p_event_id','p_intake_limit']);
  v_operation_id := (p_args->>'p_operation_id')::uuid;
  v_event_id := (p_args->>'p_event_id')::uuid;
  if v_operation_id is null or v_event_id is null then
    raise exception 'RESERVATIONS_INTAKE_LIMIT_INVALID' using errcode = '22023';
  end if;
  if nullif(p_args->>'p_intake_limit', '') is not null then
    if (p_args->>'p_intake_limit') !~ '^[0-9]{1,6}$' or (p_args->>'p_intake_limit')::integer < 1 then
      raise exception 'RESERVATIONS_INTAKE_LIMIT_INVALID' using errcode = '22023';
    end if;
    v_limit := (p_args->>'p_intake_limit')::integer;
  end if;
  v_context := reservations_private.resolve_event_scope(p_device_id, v_event_id, 'reservations.event.manage');
  v_actor := (v_context->>'actorUserId')::uuid;
  select * into v_event from reservations.events where id = v_event_id for update;
  if not found then raise exception 'RESERVATIONS_EVENT_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_event.intake_limit is distinct from v_limit then
    update reservations.events
    set intake_limit = v_limit, revision = revision + 1, updated_at = statement_timestamp(), updated_by = v_actor
    where id = v_event_id
    returning * into v_event;
    perform reservations_private.audit(v_context, 'event.intake_limit_set', 'event', v_event_id, v_operation_id,
      null, jsonb_build_object('intakeLimit', v_limit));
  end if;
  return jsonb_build_object('eventId', v_event.id, 'intakeLimit', v_event.intake_limit, 'revision', v_event.revision);
end
$fn$;

create or replace function reservations_private.set_booking_intake_class(p_device_id uuid, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_operation_id uuid;
  v_booking_id uuid;
  v_class text;
  v_context jsonb;
  v_actor uuid;
  v_booking reservations.bookings%rowtype;
begin
  perform platform_private.require_exact_jsonb_keys(p_args, array['p_operation_id','p_booking_id','p_intake_class']);
  v_operation_id := (p_args->>'p_operation_id')::uuid;
  v_booking_id := (p_args->>'p_booking_id')::uuid;
  v_class := p_args->>'p_intake_class';
  if v_operation_id is null or v_booking_id is null or v_class not in ('primary', 'over_limit') then
    raise exception 'RESERVATIONS_INTAKE_CLASS_INVALID' using errcode = '22023';
  end if;
  v_context := reservations_private.resolve_booking_scope(p_device_id, v_booking_id, 'reservations.booking.update');
  v_actor := (v_context->>'actorUserId')::uuid;
  select * into v_booking from reservations.bookings where id = v_booking_id for update;
  if not found then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_booking.lifecycle_status <> 'active' then
    raise exception 'RESERVATIONS_BOOKING_NOT_ACTIVE' using errcode = '22023';
  end if;
  if v_booking.intake_class <> v_class then
    update reservations.bookings
    set intake_class = v_class, revision = revision + 1, updated_at = statement_timestamp(), updated_by = v_actor
    where id = v_booking_id
    returning * into v_booking;
    perform reservations_private.audit(v_context, 'booking.intake_class_set', 'booking', v_booking_id, v_operation_id,
      null, jsonb_build_object('intakeClass', v_class));
  end if;
  return jsonb_build_object('bookingId', v_booking.id, 'intakeClass', v_booking.intake_class, 'revision', v_booking.revision);
end
$fn$;

create or replace function reservations_private.set_public_registration_intake_class(p_device_id uuid, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_operation_id uuid;
  v_request_id uuid;
  v_class text;
  v_request reservations.public_registration_requests%rowtype;
  v_context jsonb;
  v_count integer;
begin
  perform platform_private.require_exact_jsonb_keys(p_args, array['p_operation_id','p_request_id','p_intake_class']);
  v_operation_id := (p_args->>'p_operation_id')::uuid;
  v_request_id := (p_args->>'p_request_id')::uuid;
  v_class := p_args->>'p_intake_class';
  if v_operation_id is null or v_request_id is null or v_class not in ('primary', 'over_limit') then
    raise exception 'RESERVATIONS_INTAKE_CLASS_INVALID' using errcode = '22023';
  end if;
  select * into v_request from reservations.public_registration_requests where id = v_request_id for update;
  if not found then raise exception 'PUBLIC_REGISTRATION_REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  v_context := reservations_private.resolve_event_scope(p_device_id, v_request.event_id, 'reservations.booking.create');
  if v_request.state not in ('submitted', 'under_review', 'waitlisted', 'approved') then
    raise exception 'PUBLIC_REGISTRATION_REQUEST_STATE_CONFLICT' using errcode = '40001';
  end if;
  update reservations.public_registration_request_members
  set intake_class = v_class
  where request_id = v_request_id and review_state in ('pending', 'waitlisted') and intake_class <> v_class;
  get diagnostics v_count = row_count;
  return jsonb_build_object('requestId', v_request_id, 'intakeClass', v_class, 'updated', v_count);
end
$fn$;

revoke all on function reservations_private.set_event_intake_limit(uuid, jsonb) from public, anon, authenticated;
revoke all on function reservations_private.set_booking_intake_class(uuid, jsonb) from public, anon, authenticated;
revoke all on function reservations_private.set_public_registration_intake_class(uuid, jsonb) from public, anon, authenticated;

commit;
