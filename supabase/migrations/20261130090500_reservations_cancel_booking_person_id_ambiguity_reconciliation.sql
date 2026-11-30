begin;
do $reconcile$
declare d text;
begin
 d:=pg_get_functiondef('reservations_private.cancel_booking_scoped(uuid,jsonb)'::regprocedure);
 if position('person_id uuid;' in d)=0 then raise exception 'RESERVATIONS_CANCEL_BOOKING_PERSON_ID_SHAPE_CHANGED'; end if;
 d:=replace(d,'person_id uuid;','v_person_id uuid;');
 d:=replace(d,'into person_id from reservations.participants','into v_person_id from reservations.participants');
 d:=replace(d,'participation.person_id=person_id','participation.person_id=v_person_id');
 d:=replace(d,',person_id,collected_amount,',',person_id,collected_amount,');
 d:=replace(d,'booking.scope_partition_id,booking.id,person_id,collected,','booking.scope_partition_id,booking.id,v_person_id,collected,');
 execute d;
end $reconcile$;
do $verify$
declare d text:=pg_get_functiondef('reservations_private.cancel_booking_scoped(uuid,jsonb)'::regprocedure);
begin
 if position(E'\n  person_id uuid;' in d)>0
    or position('into person_id from reservations.participants' in d)>0
    or position('participation.person_id=person_id' in d)>0
    or position('v_person_id uuid;' in d)=0
    or position('participation.person_id=v_person_id' in d)=0
    or position('booking.scope_partition_id,booking.id,v_person_id,collected,' in d)=0 then
   raise exception 'RESERVATIONS_CANCEL_BOOKING_PERSON_ID_RECONCILIATION_FAILED';
 end if;
end $verify$;
commit;
