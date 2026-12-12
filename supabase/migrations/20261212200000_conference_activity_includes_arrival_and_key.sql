-- Arrival and room-key changes were recorded as events but never listed by the
-- conference activity feed, so open housing screens did not refresh by themselves.
do $migration$
declare
  d text;
begin
  d := pg_get_functiondef('public.list_conference_activity(uuid,uuid)'::regprocedure);
  if position('conference.accommodation.arrival_updated' in d) > 0 then
    return;
  end if;
  if position('''conference.accommodation.moved'',' in d) = 0 then
    raise exception 'list_conference_activity marker not found';
  end if;
  d := replace(
    d,
    '''conference.accommodation.moved'',',
    '''conference.accommodation.moved'',''conference.accommodation.arrival_updated'',''conference.accommodation.room_key_updated'','
  );
  execute d;
end
$migration$;
