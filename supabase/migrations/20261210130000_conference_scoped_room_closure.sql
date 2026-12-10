-- Room closure is per conference: every conference owns its closure state on its own room assignment,
-- exactly like extra_bed_capacity. The shared room row is never changed by closing a room.
alter table public.conference_room_assignments
  add column if not exists is_closed boolean not null default false,
  add column if not exists closed_day integer;
alter table public.conference_room_assignments drop constraint if exists conference_room_assignments_closure_check;
alter table public.conference_room_assignments add constraint conference_room_assignments_closure_check
  check ((is_closed and closed_day is not null and closed_day>=1) or (not is_closed and closed_day is null));

update public.conference_room_assignments ra set is_closed=true,closed_day=coalesce(r.closed_day,1)
from public.conference_accommodation_rooms r where r.id=ra.room_id and r.is_closed and not ra.is_closed;

create or replace function platform_private.conference_room_is_closed(p_conference uuid,p_room uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select ra.is_closed from public.conference_room_assignments ra where ra.conference_id=p_conference and ra.room_id=p_room),false)
$$;
create or replace function platform_private.conference_room_closed_day(p_conference uuid,p_room uuid)
returns integer language sql stable security definer set search_path='' as $$
  select (select ra.closed_day from public.conference_room_assignments ra where ra.conference_id=p_conference and ra.room_id=p_room)
$$;
revoke all on function platform_private.conference_room_is_closed(uuid,uuid),platform_private.conference_room_closed_day(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function platform_private.set_accommodation_room_closure(p_conference uuid,p_room uuid,p_is_closed boolean,p_closed_day integer,p_actor uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_is_closed is null then raise exception 'ACCOMMODATION_CLOSURE_INVALID' using errcode='22023'; end if;
  if p_is_closed and (p_closed_day is null or p_closed_day<1) then raise exception 'ACCOMMODATION_CLOSURE_INVALID' using errcode='22023'; end if;
  if not p_is_closed and p_closed_day is not null then raise exception 'ACCOMMODATION_CLOSURE_INVALID' using errcode='22023'; end if;
  if not platform_private.conference_room_is_assigned(p_conference,p_room) then raise exception 'ACCOMMODATION_ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if p_is_closed and exists(select 1 from public.conference_accommodation_occupancies o join public.conference_participations p on p.id=o.participation_id where o.conference_id=p_conference and o.room_id=p_room and p.status='active' and (o.arrival_day>=p_closed_day or o.leave_day is null or o.leave_day>p_closed_day)) then
    raise exception 'ACCOMMODATION_CLOSURE_CONFLICT' using errcode='55000';
  end if;
  update public.conference_room_assignments set is_closed=p_is_closed,closed_day=p_closed_day,revision=revision+1,updated_at=statement_timestamp(),updated_by=p_actor where conference_id=p_conference and room_id=p_room;
end $$;
revoke all on function platform_private.set_accommodation_room_closure(uuid,uuid,boolean,integer,uuid) from public,anon,authenticated,service_role;

do $patch$
declare d text;
begin
  d:=pg_get_functiondef('public.get_conference_accommodation(uuid,uuid)'::regprocedure);
  if position('''isClosed'',r.is_closed,''closedDay'',r.closed_day' in d)=0 then raise exception 'CLOSURE_PATCH_GET_ANCHOR_MISSING'; end if;
  execute replace(d,'''isClosed'',r.is_closed,''closedDay'',r.closed_day','''isClosed'',ra.is_closed,''closedDay'',ra.closed_day');

  d:=pg_get_functiondef('public.assign_conference_accommodation(uuid,uuid,uuid,uuid,integer,integer,text,text)'::regprocedure);
  if position('room.is_closed' in d)=0 then raise exception 'CLOSURE_PATCH_ASSIGN_ANCHOR_MISSING'; end if;
  execute replace(replace(d,'room.is_closed','platform_private.conference_room_is_closed(p_conference,room.id)'),'room.closed_day','platform_private.conference_room_closed_day(p_conference,room.id)');

  d:=pg_get_functiondef('public.move_conference_accommodation(uuid,uuid,uuid,bigint,uuid,integer,integer,text,text)'::regprocedure);
  if position('destination.is_closed' in d)=0 then raise exception 'CLOSURE_PATCH_MOVE_ANCHOR_MISSING'; end if;
  execute replace(replace(d,'destination.is_closed','platform_private.conference_room_is_closed(p_conference,destination.id)'),'destination.closed_day','platform_private.conference_room_closed_day(p_conference,destination.id)');

  d:=pg_get_functiondef('public.replace_conference_accommodation(uuid,uuid,uuid,uuid,bigint,uuid,integer,text,text)'::regprocedure);
  if position('room.is_closed' in d)=0 then raise exception 'CLOSURE_PATCH_REPLACE_ANCHOR_MISSING'; end if;
  execute replace(replace(d,'room.is_closed','platform_private.conference_room_is_closed(p_conference,room.id)'),'room.closed_day','platform_private.conference_room_closed_day(p_conference,room.id)');

  d:=pg_get_functiondef('public.save_conference_accommodation_room_draft(uuid,uuid,uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  if position('if room.is_closed is distinct from (p_structure->>''isClosed'')::boolean or room.closed_day is distinct from (p_structure->>''closedDay'')::integer then' in d)=0 then raise exception 'CLOSURE_PATCH_SAVE_ANCHOR_MISSING'; end if;
  d:=replace(d,'if room.is_closed is distinct from (p_structure->>''isClosed'')::boolean or room.closed_day is distinct from (p_structure->>''closedDay'')::integer then','if room_assignment.is_closed is distinct from (p_structure->>''isClosed'')::boolean or room_assignment.closed_day is distinct from (p_structure->>''closedDay'')::integer then');
  d:=replace(d,'select * into room from public.conference_accommodation_rooms where id=p_room;
    end if;','select * into room_assignment from public.conference_room_assignments where id=room_assignment.id;
    end if;');
  execute d;
end $patch$;
