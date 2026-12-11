-- Exposes the Reservations intake class to the Conference pages (read-only).
--
-- list_conference_participations: each booking link carries 'intakeClass'.
-- get_conference_accommodation: each occupancy carries 'intakeOverLimit', true when the
-- person has an active over-limit booking in an event of this conference.
-- Both additions are JSON keys only; no table, grant or write path changes.
begin;

create or replace function pg_temp.patch_function(p_function regprocedure, p_anchor text, p_replacement text)
returns void language plpgsql as $patch$
declare v_definition text;
begin
  select pg_get_functiondef(p_function) into v_definition;
  if position(p_replacement in v_definition) > 0 then return; end if;
  if position(p_anchor in v_definition) = 0 then
    raise exception 'INTAKE_CLASS_PROJECTION_PATCH_ANCHOR_MISMATCH: %', p_function::text;
  end if;
  execute replace(v_definition, p_anchor, p_replacement);
end
$patch$;

select pg_temp.patch_function(
  'public.list_conference_participations(uuid,uuid)'::regprocedure,
  $a$'bookingTypeNameSnapshot',booking.booking_type_name_snapshot,$a$,
  $a$'bookingTypeNameSnapshot',booking.booking_type_name_snapshot,'intakeClass',booking.intake_class,$a$
);

select pg_temp.patch_function(
  'public.get_conference_accommodation(uuid,uuid)'::regprocedure,
  $a$'participationId',p.id,'participationStatus',p.status,$a$,
  $a$'participationId',p.id,'intakeOverLimit',exists(select 1 from reservations.events intake_event join reservations.bookings intake_booking on intake_booking.event_id=intake_event.id and intake_booking.scope_partition_id=intake_event.scope_partition_id join reservations.participants intake_participant on intake_participant.id=intake_booking.participant_id and intake_participant.scope_partition_id=intake_booking.scope_partition_id where intake_event.conference_id=p_conference and intake_participant.person_id=p.person_id and intake_booking.lifecycle_status='active' and intake_booking.intake_class='over_limit'),'participationStatus',p.status,$a$
);

commit;
