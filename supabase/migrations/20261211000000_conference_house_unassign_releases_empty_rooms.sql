begin;
-- Cancelling a house for a conference releases that house's empty room assignments in the same
-- transaction. It is refused only when guests are housed in one of those rooms.
do $patch$
declare d text;
begin
 d:=pg_get_functiondef('public.assign_conference_house(uuid,uuid,uuid,uuid,boolean,bigint)'::regprocedure);
 d:=replace(d,
  $old$  if exists(select 1 from public.conference_room_assignments where conference_id=p_conference and house_id=p_house) then raise exception 'HOUSE_ASSIGNMENT_HAS_ROOMS' using errcode='55000';end if;
$old$,
  $new$  if exists(select 1 from public.conference_accommodation_occupancies where conference_id=p_conference and room_id in(select room_id from public.conference_room_assignments where conference_id=p_conference and house_id=p_house)) then raise exception 'HOUSE_ASSIGNMENT_HAS_OCCUPANCIES' using errcode='55000';end if;
  delete from public.conference_room_assignments where conference_id=p_conference and house_id=p_house;
$new$);
 if position('HOUSE_ASSIGNMENT_HAS_OCCUPANCIES' in d)=0 then raise exception 'conference house unassign patch did not apply';end if;
 execute d;
end
$patch$;
commit;
