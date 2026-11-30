-- Preserve immutable booking financial history in every operational reader.
-- Booking type price changes affect future captures only; existing bookings keep price_snapshot.
begin;

create or replace view reservations.bookings_operational with (security_invoker=true) as
select booking.id,booking.booking_number,booking.participant_id,booking.event_id,
 booking.booking_type_id,booking.booking_type_name_snapshot,booking.price_snapshot,
 booking.attendance_segments_snapshot,booking.notes,booking.revision,booking.created_at,booking.updated_at,
 booking.created_by,booking.updated_by,booking.scope_partition_id,booking.lifecycle_status,
 booking.apologized_at,booking.apology_reason,booking.apologized_by,booking.apologized_by_device_id,
 booking.deleted_at,booking.deleted_by,booking.deleted_by_device_id
from reservations.bookings booking
join reservations.booking_types booking_type on booking_type.id=booking.booking_type_id
 and booking_type.event_id=booking.event_id and booking_type.scope_partition_id=booking.scope_partition_id;

revoke all on reservations.bookings_operational from public,anon,authenticated,service_role;

commit;
