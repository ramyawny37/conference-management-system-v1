begin;

-- Preserve the canonical standalone-event -> Conference linking path while
-- excluding deleted bookings from participation projection. Apologized bookings
-- remain linkable for their existing display-only lifecycle; active bookings
-- continue unchanged. No Person, booking, payment, or historical row is deleted.
do $migration$
declare
  v_definition text;
  v_old text := E'    where b.event_id=v_event_id order by b.id';
  v_new text := E'    where b.event_id=v_event_id\n      and b.lifecycle_status in (''active'',''apologized'')\n    order by b.id';
  v_old_count integer;
begin
  select pg_get_functiondef(
    'reservations_private.link_standalone_event_to_conference(uuid,jsonb)'::regprocedure
  ) into v_definition;

  if v_definition is null
     or position('reservations_private.link_booking_to_canonical_participation' in v_definition)=0
     or position('extensions.uuid_generate_v5(v_operation_id,v_booking_id::text)' in v_definition)=0 then
    raise exception 'RESERVATIONS_LINK_DELETED_BOOKING_FUNCTION_DRIFT' using errcode='55000';
  end if;

  v_old_count := (length(v_definition)-length(replace(v_definition,v_old,''))) / length(v_old);

  if position(v_new in v_definition)>0 and v_old_count=0 then
    -- Exact desired definition is already installed; keep this repair safely repeatable.
    null;
  elsif v_old_count=1 and position(v_new in v_definition)=0 then
    execute replace(v_definition,v_old,v_new);
  else
    raise exception 'RESERVATIONS_LINK_DELETED_BOOKING_FILTER_PRECONDITION_FAILED'
      using errcode='55000';
  end if;

  select pg_get_functiondef(
    'reservations_private.link_standalone_event_to_conference(uuid,jsonb)'::regprocedure
  ) into v_definition;

  if position(v_new in v_definition)=0
     or position(v_old in v_definition)>0
     or position('extensions.uuid_generate_v5(v_operation_id,v_booking_id::text)' in v_definition)=0 then
    raise exception 'RESERVATIONS_LINK_DELETED_BOOKING_FILTER_VERIFICATION_FAILED'
      using errcode='55000';
  end if;
end
$migration$;

commit;
