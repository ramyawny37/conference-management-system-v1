-- The primary member of a public registration request ignored the chosen intake class
-- (over_limit): its booking was always created as primary. Forward it like the family members do.
do $migration$
declare
  d text;
  marker text := 'v_booking_result:=reservations.mutate(p_device_id,''create_booking'',v_booking_args);';
begin
  d := pg_get_functiondef('reservations_private.decide_public_registration_request(uuid,uuid,uuid,bigint,text,uuid,text)'::regprocedure);
  if position('PRIMARY_INTAKE_CLASS' in d) > 0 then
    return;
  end if;
  if position(marker in d) = 0 then
    raise exception 'RESERVATIONS_PRIMARY_INTAKE_CLASS_PRECONDITION_FAILED' using errcode='55000';
  end if;
  d := replace(
    d,
    marker,
    '-- PRIMARY_INTAKE_CLASS'||chr(10)||
    '  if exists(select 1 from reservations.public_registration_request_members pm where pm.request_id=r.id and pm.ordinal=0 and pm.intake_class=''over_limit'') then'||chr(10)||
    '    v_booking_args:=v_booking_args||jsonb_build_object(''p_intake_class'',''over_limit'');'||chr(10)||
    '  end if;'||chr(10)||
    '  '||marker
  );
  execute d;
end
$migration$;
