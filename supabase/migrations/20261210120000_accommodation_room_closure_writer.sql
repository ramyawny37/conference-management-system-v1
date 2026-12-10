begin;

-- Restores the ability to close/open a room (existing is_closed/closed_day columns) without
-- re-enabling the retired structure writer. Room number, capacity, notes and position stay central.
create or replace function platform_private.set_accommodation_room_closure(p_conference uuid,p_room uuid,p_is_closed boolean,p_closed_day integer,p_actor uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_is_closed is null then raise exception 'ACCOMMODATION_CLOSURE_INVALID' using errcode='22023'; end if;
  if p_is_closed and (p_closed_day is null or p_closed_day<1) then raise exception 'ACCOMMODATION_CLOSURE_INVALID' using errcode='22023'; end if;
  if not p_is_closed and p_closed_day is not null then raise exception 'ACCOMMODATION_CLOSURE_INVALID' using errcode='22023'; end if;
  if not platform_private.conference_room_is_assigned(p_conference,p_room) then raise exception 'ACCOMMODATION_ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if p_is_closed and exists(select 1 from public.conference_accommodation_occupancies o join public.conference_participations p on p.id=o.participation_id where o.room_id=p_room and p.status='active' and (o.arrival_day>=p_closed_day or o.leave_day is null or o.leave_day>p_closed_day)) then
    raise exception 'ACCOMMODATION_CLOSURE_CONFLICT' using errcode='55000';
  end if;
  update public.conference_accommodation_rooms set is_closed=p_is_closed,closed_day=p_closed_day,revision=revision+1,updated_at=statement_timestamp(),updated_by=p_actor where id=p_room;
end $$;
revoke all on function platform_private.set_accommodation_room_closure(uuid,uuid,boolean,integer,uuid) from public,anon,authenticated,service_role;

do $patch$
declare d text; closure_terms text:=' or room.is_closed is distinct from (p_structure->>''isClosed'')::boolean or room.closed_day is distinct from (p_structure->>''closedDay'')::integer';
  anchor text:='    if (p_structure->>''baseCapacity'')::integer>=room.base_capacity and (room.room_number';
begin
  d:=pg_get_functiondef('public.save_conference_accommodation_room_draft(uuid,uuid,uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  if position(closure_terms in d)=0 or position(anchor in d)=0 then raise exception 'ROOM_CLOSURE_PATCH_ANCHOR_MISSING'; end if;
  d:=replace(d,closure_terms,'');
  d:=replace(d,anchor,'    if room.is_closed is distinct from (p_structure->>''isClosed'')::boolean or room.closed_day is distinct from (p_structure->>''closedDay'')::integer then
      perform platform_private.set_accommodation_room_closure(p_conference,p_room,(p_structure->>''isClosed'')::boolean,(p_structure->>''closedDay'')::integer,actor);
      select * into room from public.conference_accommodation_rooms where id=p_room;
    end if;
'||anchor);
  execute d;
end $patch$;

commit;
