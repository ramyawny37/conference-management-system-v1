-- Allow archiving an event. Existing events and bookings are untouched; only the allowed status list grows.
ALTER TABLE reservations.events DROP CONSTRAINT events_status_check;
ALTER TABLE reservations.events ADD CONSTRAINT events_status_check
  CHECK (status = ANY (ARRAY['open'::text, 'closed'::text, 'full'::text, 'draft'::text, 'archived'::text]));
