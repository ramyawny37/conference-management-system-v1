begin;

do $reconcile$
declare
  v_definition text;
begin
  v_definition:=pg_get_functiondef('reservations_private.cancel_booking_scoped(uuid,jsonb)'::regprocedure);

  if position('update reservations.bookings set lifecycle_status=''apologized'',' in v_definition)=0 then
    raise exception 'RESERVATIONS_CANCEL_BOOKING_SOURCE_DRIFT';
  end if;
  if position('revision=revision+1' in v_definition)=0
     or position('returning revision into booking.revision' in v_definition)=0 then
    raise exception 'RESERVATIONS_CANCEL_BOOKING_REVISION_SHAPE_CHANGED';
  end if;

  v_definition:=replace(
    v_definition,
    'update reservations.bookings set lifecycle_status=''apologized'',',
    'update reservations.bookings as target_booking set lifecycle_status=''apologized'','
  );
  v_definition:=replace(v_definition,'revision=revision+1','revision=target_booking.revision+1');
  v_definition:=replace(
    v_definition,
    'where id=booking.id returning revision into booking.revision',
    'where target_booking.id=booking.id returning target_booking.revision into booking.revision'
  );

  execute v_definition;
end
$reconcile$;

do $verify$
declare
  v_definition text:=pg_get_functiondef('reservations_private.cancel_booking_scoped(uuid,jsonb)'::regprocedure);
begin
  if position('update reservations.bookings as target_booking' in v_definition)=0
     or position('revision=target_booking.revision+1' in v_definition)=0
     or position('returning target_booking.revision into booking.revision' in v_definition)=0
     or position('revision=revision+1' in v_definition)>0
     or position('returning revision into booking.revision' in v_definition)>0 then
    raise exception 'RESERVATIONS_CANCEL_BOOKING_AMBIGUITY_RECONCILIATION_FAILED';
  end if;
end
$verify$;

commit;
