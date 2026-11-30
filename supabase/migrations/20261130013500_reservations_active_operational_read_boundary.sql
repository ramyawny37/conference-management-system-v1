-- Canonical lifecycle read boundary: operational consumers see active bookings only.
-- Historical participant display and cancellation finance keep their dedicated readers.
begin;
do $migration$
declare d text; old_text text; new_text text;
begin
 d:=pg_get_functiondef('reservations_private.read_scoped(uuid,text,jsonb)'::regprocedure);

 old_text:='from reservations.attendance_records a join reservations.bookings_operational b on b.id=a.booking_id and b.scope_partition_id=a.scope_partition_id join reservations.participants_canonical p on p.id=b.participant_id and p.scope_partition_id=b.scope_partition_id join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where (v_event_id is not null and b.event_id=v_event_id and b.scope_partition_id=v_partition) or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id) limit v_limit';
 new_text:='from reservations.attendance_records a join reservations.bookings_operational b on b.id=a.booking_id and b.scope_partition_id=a.scope_partition_id join reservations.participants_canonical p on p.id=b.participant_id and p.scope_partition_id=b.scope_partition_id join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where b.lifecycle_status=''active'' and ((v_event_id is not null and b.event_id=v_event_id and b.scope_partition_id=v_partition) or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id)) limit v_limit';
 if position(old_text in d)=0 then raise exception 'RESERVATIONS_ACTIVE_ATTENDANCE_READ_CONTRACT_DRIFT'; end if;
 d:=replace(d,old_text,new_text);

 old_text:='with candidates as materialized(select b.* from reservations.bookings_operational b where b.event_id=v_event_id and b.scope_partition_id=v_partition and (v_after_created_at is null';
 new_text:='with candidates as materialized(select b.* from reservations.bookings_operational b where b.event_id=v_event_id and b.scope_partition_id=v_partition and b.lifecycle_status=''active'' and (v_after_created_at is null';
 if position(old_text in d)=0 then raise exception 'RESERVATIONS_ACTIVE_REPORT_PAGE_CONTRACT_DRIFT'; end if;
 d:=replace(d,old_text,new_text);

 -- The legacy aggregate report reader remains for compatibility, but all of its operational
 -- booking-backed collections are active-only. Cancellation/settlement history has dedicated readers.
 old_text:='join reservations.bookings_operational b on b.participant_id=p.id and b.scope_partition_id=p.scope_partition_id join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where (v_event_id is not null';
 new_text:='join reservations.bookings_operational b on b.participant_id=p.id and b.scope_partition_id=p.scope_partition_id join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where b.lifecycle_status=''active'' and ((v_event_id is not null';
 if position(old_text in d)=0 then raise exception 'RESERVATIONS_ACTIVE_REPORT_PARTICIPANT_CONTRACT_DRIFT'; end if;
 d:=replace(d,old_text,new_text);
 old_text:='or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id) order by p.full_name,p.id limit v_limit)x)';
 new_text:='or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id)) order by p.full_name,p.id limit v_limit)x)';
 if position(old_text in d)=0 then raise exception 'RESERVATIONS_ACTIVE_REPORT_PARTICIPANT_SCOPE_DRIFT'; end if;
 d:=replace(d,old_text,new_text);

 foreach old_text in array array[
 'select b.* from reservations.bookings_operational b join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where ',
 'select z.* from reservations.payments z join reservations.bookings_operational b on b.id=z.booking_id and b.scope_partition_id=z.scope_partition_id join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where ',
 'select a.* from reservations.attendance_records a join reservations.bookings_operational b on b.id=a.booking_id and b.scope_partition_id=a.scope_partition_id join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where ',
 'select o.* from reservations.operational_reviews o join reservations.bookings_operational b on b.id=o.booking_id and b.scope_partition_id=o.scope_partition_id join reservations.events e on e.id=b.event_id and e.scope_partition_id=b.scope_partition_id where '
 ] loop
   new_text:=old_text||'b.lifecycle_status=''active'' and (';
   if position(old_text in d)=0 then raise exception 'RESERVATIONS_ACTIVE_REPORT_COLLECTION_CONTRACT_DRIFT'; end if;
   d:=replace(d,old_text,new_text);
 end loop;
 -- Close the added scope parenthesis for each report collection before its ORDER BY.
 d:=replace(d,'or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id) order by b.created_at,b.id limit v_limit)x)','or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id)) order by b.created_at,b.id limit v_limit)x)');
 d:=replace(d,'or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id) order by z.payment_date,z.id limit v_limit)x)','or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id)) order by z.payment_date,z.id limit v_limit)x)');
 d:=replace(d,'or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id) order by a.created_at,a.id limit v_limit)x)','or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id)) order by a.created_at,a.id limit v_limit)x)');
 d:=replace(d,'or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id) order by o.created_at,o.id limit v_limit)x)','or (v_event_id is null and e.scope_type=''conference'' and e.conference_id=v_conference_id)) order by o.created_at,o.id limit v_limit)x)');

 execute d;
end $migration$;
revoke all on function reservations_private.read_scoped(uuid,text,jsonb) from public,anon,authenticated,service_role;
commit;
