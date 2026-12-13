-- Apologized people must not appear as roommates in the reception room panel.
do $migration$
declare
  d text;
  old_text text := 'where r.id is not null and x.room_id=r.id and x.conference_id=e.conference_id';
begin
  d := pg_get_functiondef('reservations_private.read_scoped(uuid,text,jsonb)'::regprocedure);
  if position('cp2.status=''active''' in d) > 0 then
    return;
  end if;
  if position(old_text in d) = 0 then
    raise exception 'RESERVATIONS_ROOMMATES_ACTIVE_ONLY_PRECONDITION_FAILED' using errcode='55000';
  end if;
  d := replace(d, old_text, old_text || ' and cp2.status=''active''');
  execute d;
end
$migration$;
