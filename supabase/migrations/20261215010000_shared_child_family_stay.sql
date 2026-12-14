-- A child without a bed (bed_type='shared') may stay in a room with ANY adult of the
-- child's family (the family root and every adult linked to it), not only with the
-- registered guardian. The guardian's stay stays the preferred reference for arrival.
-- Household moves/removals keep working: a shared child leaves/moves with the last
-- family adult of the room and stays when another family adult remains.

create or replace function platform_private.child_family_adult_ids(p_conference uuid,p_child uuid)
returns table(participation_id uuid)
language sql stable security definer set search_path = ''
as $$
  with child as (
    select c.id,c.guardian_participation_id,c.family_root_participation_id
      from public.conference_participations c
     where c.id=p_child and c.conference_id=p_conference
  ),
  guardian as (
    select g.id,g.family_root_participation_id
      from public.conference_participations g join child on g.id=child.guardian_participation_id
     where g.conference_id=p_conference
  ),
  family as (
    select coalesce((select child.family_root_participation_id from child),(select guardian.family_root_participation_id from guardian),(select guardian.id from guardian)) as root
  )
  select a.id
    from public.conference_participations a, family
   where a.conference_id=p_conference and a.status='active' and a.guardian_participation_id is null
     and (a.id=family.root or a.family_root_participation_id=family.root
          or a.id=(select guardian.id from guardian))
$$;

create or replace function platform_private.shared_child_reference_stay(p_conference uuid,p_child uuid,p_room uuid,p_arrival integer,p_leave integer,p_exclude uuid)
returns setof public.conference_accommodation_occupancies
language sql stable security definer set search_path = ''
as $$
  select o.*
    from public.conference_accommodation_occupancies o
    join public.conference_participations c on c.id=p_child and c.conference_id=p_conference
   where o.conference_id=p_conference and o.room_id=p_room
     and o.arrival_day=p_arrival and o.leave_day is not distinct from p_leave
     and o.participation_id is distinct from p_exclude
     and o.participation_id in (select a.participation_id from platform_private.child_family_adult_ids(p_conference,p_child) a)
   order by (o.participation_id=c.guardian_participation_id) desc,o.id
   limit 1
$$;

create or replace function platform_private.shared_child_stays_with_other_family(p_conference uuid,p_child uuid,p_room uuid,p_arrival integer,p_leave integer,p_exclude uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(
    select 1 from public.conference_accommodation_occupancies cs
     where cs.conference_id=p_conference and cs.participation_id=p_child and cs.bed_type='shared'
       and cs.room_id=p_room and cs.arrival_day=p_arrival and cs.leave_day is not distinct from p_leave
  ) and exists(
    select 1 from platform_private.shared_child_reference_stay(p_conference,p_child,p_room,p_arrival,p_leave,p_exclude)
  )
$$;

revoke all on function platform_private.child_family_adult_ids(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function platform_private.shared_child_reference_stay(uuid,uuid,uuid,integer,integer,uuid) from public,anon,authenticated,service_role;
revoke all on function platform_private.shared_child_stays_with_other_family(uuid,uuid,uuid,integer,integer,uuid) from public,anon,authenticated,service_role;

create or replace function platform_private.enforce_linked_child_guardian_stay()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  child public.conference_participations%rowtype;
  guardian public.conference_participations%rowtype;
  guardian_stay public.conference_accommodation_occupancies%rowtype;
  conference_days integer;
begin
  select * into child from public.conference_participations
  where id=new.participation_id and conference_id=new.conference_id;
  if not found or child.guardian_participation_id is null then return new; end if;
  select * into guardian from public.conference_participations
  where id=child.guardian_participation_id and conference_id=new.conference_id and status='active';
  if not found then raise exception 'ACCOMMODATION_ACTIVE_GUARDIAN_REQUIRED' using errcode='23514'; end if;
  conference_days:=platform_private.conference_accommodation_duration(new.conference_id);
  if new.bed_type='shared' then
    select * into guardian_stay from platform_private.shared_child_reference_stay(new.conference_id,child.id,new.room_id,new.arrival_day,new.leave_day,null);
    if not found then raise exception 'ACCOMMODATION_SHARED_CHILD_GUARDIAN_STAY_REQUIRED' using errcode='23514'; end if;
    perform 1 from public.conference_accommodation_occupancies where id=guardian_stay.id for key share;
  else
    select * into guardian_stay from public.conference_accommodation_occupancies stay
    where stay.conference_id=new.conference_id and stay.participation_id=guardian.id
      and stay.arrival_day<=new.arrival_day
      and coalesce(stay.leave_day,conference_days+1)>=coalesce(new.leave_day,conference_days+1)
    order by stay.arrival_day desc,stay.id limit 1 for key share;
    if not found then raise exception 'ACCOMMODATION_CHILD_GUARDIAN_STAY_REQUIRED' using errcode='23514'; end if;
  end if;
  if new.bed_type='extra' and new.extra_bed_person_type is distinct from 'child' then
    raise exception 'ACCOMMODATION_CHILD_BED_TYPE_INVALID' using errcode='23514';
  end if;
  if new.bed_type<>'extra' and new.extra_bed_person_type is not null then
    raise exception 'ACCOMMODATION_CHILD_BED_TYPE_INVALID' using errcode='23514';
  end if;
  if new.bed_type='shared' then
    if tg_op='INSERT' then new.arrived_at:=guardian_stay.arrived_at;new.arrived_by:=guardian_stay.arrived_by;
    elsif new.arrived_at is distinct from guardian_stay.arrived_at or new.arrived_by is distinct from guardian_stay.arrived_by then
      raise exception 'ACCOMMODATION_CHILD_ARRIVAL_INHERITED' using errcode='23514'; end if;
  end if;
  return new;
end
$$;

create or replace function platform_private.sync_guardian_linked_child_stays()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  linked public.conference_accommodation_occupancies%rowtype;
  guardian_before public.conference_accommodation_occupancies%rowtype;
  reference public.conference_accommodation_occupancies%rowtype;
  placement_changed boolean;
begin
  if tg_op='DELETE' then
    for linked in
      select child_stay.*
        from public.conference_accommodation_occupancies child_stay
        join public.conference_participations child on child.id=child_stay.participation_id
       where child.conference_id=old.conference_id and child.guardian_participation_id is not null
         and child_stay.conference_id=old.conference_id and child_stay.room_id=old.room_id
         and child_stay.arrival_day=old.arrival_day and child_stay.leave_day is not distinct from old.leave_day
         and (child.guardian_participation_id=old.participation_id
              or (child_stay.bed_type='shared'
                  and old.participation_id in (select a.participation_id from platform_private.child_family_adult_ids(old.conference_id,child.id) a)))
       order by child_stay.id for update of child_stay
    loop
      if linked.bed_type='shared' then
        select * into reference from platform_private.shared_child_reference_stay(old.conference_id,linked.participation_id,old.room_id,old.arrival_day,old.leave_day,old.participation_id);
        if found then
          if linked.arrived_at is distinct from reference.arrived_at or linked.arrived_by is distinct from reference.arrived_by then
            update public.conference_accommodation_occupancies
               set arrived_at=reference.arrived_at,arrived_by=reference.arrived_by,revision=revision+1,
                   updated_at=statement_timestamp(),updated_by=old.updated_by
             where id=linked.id;
          end if;
          continue;
        end if;
      end if;
      delete from public.conference_accommodation_occupancies where id=linked.id;
    end loop;
    return old;
  end if;

  if tg_op='INSERT' then
    select * into guardian_before
      from public.conference_accommodation_occupancies prior
     where prior.conference_id=new.conference_id
       and prior.participation_id=new.participation_id
       and prior.leave_day=new.arrival_day
     order by prior.arrival_day desc,prior.id
     limit 1;
    if not found then return new; end if;

    for linked in
      select child_stay.*
        from public.conference_accommodation_occupancies child_stay
        join public.conference_participations child on child.id=child_stay.participation_id
       where child.conference_id=new.conference_id
         and child.guardian_participation_id=new.participation_id
         and child_stay.conference_id=new.conference_id
         and child_stay.room_id=guardian_before.room_id
         and child_stay.arrival_day=guardian_before.arrival_day
         and child_stay.leave_day is not distinct from guardian_before.leave_day
       order by child_stay.id for update of child_stay
    loop
      if linked.extra_bed_source is distinct from 'automatic' and not platform_private.conference_room_has_capacity(new.conference_id,new.room_id,linked.bed_type,new.arrival_day,new.leave_day,null) then
        raise exception 'ACCOMMODATION_ROOM_CAPACITY_EXCEEDED' using errcode='55000';
      end if;
      insert into public.conference_accommodation_occupancies(
        conference_id,room_id,participation_id,arrival_day,leave_day,bed_type,
        extra_bed_person_type,extra_bed_source,arrived_at,arrived_by,created_by,updated_by
      ) values(
        new.conference_id,new.room_id,linked.participation_id,new.arrival_day,new.leave_day,
        linked.bed_type,linked.extra_bed_person_type,linked.extra_bed_source,new.arrived_at,new.arrived_by,
        linked.created_by,new.updated_by
      );
    end loop;
    return new;
  end if;

  if new.room_id is distinct from old.room_id
     or new.arrival_day is distinct from old.arrival_day
     or new.leave_day is distinct from old.leave_day
     or new.arrived_at is distinct from old.arrived_at
     or new.arrived_by is distinct from old.arrived_by then
    placement_changed:=new.room_id is distinct from old.room_id
      or new.arrival_day is distinct from old.arrival_day
      or new.leave_day is distinct from old.leave_day;
    for linked in
      select child_stay.*
        from public.conference_accommodation_occupancies child_stay
        join public.conference_participations child on child.id=child_stay.participation_id
       where child.conference_id=new.conference_id and child.guardian_participation_id is not null
         and child_stay.conference_id=old.conference_id
         and child_stay.room_id=old.room_id
         and child_stay.arrival_day=old.arrival_day
         and child_stay.leave_day is not distinct from old.leave_day
         and (child.guardian_participation_id=new.participation_id
              or (child_stay.bed_type='shared'
                  and new.participation_id in (select a.participation_id from platform_private.child_family_adult_ids(new.conference_id,child.id) a)))
       order by child_stay.id for update of child_stay
    loop
      if linked.bed_type='shared' then
        if placement_changed then
          select * into reference from platform_private.shared_child_reference_stay(old.conference_id,linked.participation_id,old.room_id,old.arrival_day,old.leave_day,new.participation_id);
          if found then
            if linked.arrived_at is distinct from reference.arrived_at or linked.arrived_by is distinct from reference.arrived_by then
              update public.conference_accommodation_occupancies
                 set arrived_at=reference.arrived_at,arrived_by=reference.arrived_by,revision=revision+1,
                     updated_at=statement_timestamp(),updated_by=new.updated_by
               where id=linked.id;
            end if;
            continue;
          end if;
          update public.conference_accommodation_occupancies
             set room_id=new.room_id,arrival_day=new.arrival_day,leave_day=new.leave_day,
                 arrived_at=new.arrived_at,arrived_by=new.arrived_by,revision=revision+1,
                 updated_at=statement_timestamp(),updated_by=new.updated_by
           where id=linked.id;
        else
          select * into reference from platform_private.shared_child_reference_stay(new.conference_id,linked.participation_id,new.room_id,new.arrival_day,new.leave_day,null);
          if found and (linked.arrived_at is distinct from reference.arrived_at or linked.arrived_by is distinct from reference.arrived_by) then
            update public.conference_accommodation_occupancies
               set arrived_at=reference.arrived_at,arrived_by=reference.arrived_by,revision=revision+1,
                   updated_at=statement_timestamp(),updated_by=new.updated_by
             where id=linked.id;
          end if;
        end if;
      else
        if linked.extra_bed_source is distinct from 'automatic' and not platform_private.conference_room_has_capacity(new.conference_id,new.room_id,linked.bed_type,new.arrival_day,new.leave_day,linked.id) then
          raise exception 'ACCOMMODATION_ROOM_CAPACITY_EXCEEDED' using errcode='55000';
        end if;
        update public.conference_accommodation_occupancies
           set room_id=new.room_id,arrival_day=new.arrival_day,leave_day=new.leave_day,
               arrived_at=new.arrived_at,arrived_by=new.arrived_by,revision=revision+1,
               updated_at=statement_timestamp(),updated_by=new.updated_by
         where id=linked.id;
      end if;
    end loop;
  end if;
  return new;
end
$$;

do $migration$
declare
  v_oid oid; v_def text; v_patched text; v_count integer;
begin
  -- add_conference_guardian_child_accommodation: an existing child may be seated with any family adult.
  select count(*),(array_agg(p.oid))[1] into v_count,v_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='add_conference_guardian_child_accommodation';
  if v_count<>1 then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_TARGET_MISSING:add'; end if;
  v_def:=pg_get_functiondef(v_oid);
  v_patched:=replace(v_def,'elsif child.guardian_participation_id is distinct from guardian.id then','elsif child.guardian_participation_id is distinct from guardian.id and not (bed=''shared'' and guardian.id in (select a.participation_id from platform_private.child_family_adult_ids(p_conference,child.id) a)) then');
  if v_patched=v_def then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED:add'; end if;
  execute v_patched;

  -- save_conference_family_accommodation_draft
  select count(*),(array_agg(p.oid))[1] into v_count,v_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='save_conference_family_accommodation_draft';
  if v_count<>1 then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_TARGET_MISSING:draft'; end if;
  v_def:=pg_get_functiondef(v_oid);
  v_patched:=replace(v_def,'elsif child_participation.guardian_participation_id is distinct from guardian_participation.id then raise exception ''FAMILY_CHILD_GUARDIAN_MISMATCH''','elsif child_participation.guardian_participation_id is distinct from guardian_participation.id and not (child_draft->>''bedType''=''shared'' and guardian_participation.id in (select a.participation_id from platform_private.child_family_adult_ids(p_conference,child_participation.id) a)) then raise exception ''FAMILY_CHILD_GUARDIAN_MISMATCH''');
  if v_patched=v_def then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED:draft-mismatch'; end if;
  v_def:=v_patched;
  v_patched:=replace(v_def,'select * into guardian_stay from public.conference_accommodation_occupancies where conference_id=p_conference and participation_id=(child_draft->>''resolvedGuardianParticipationId'')::uuid and room_id=(child_draft->>''targetRoomId'')::uuid and arrival_day=(child_draft->>''arrivalDay'')::integer and leave_day is not distinct from nullif(child_draft->>''leaveDay'','''')::integer for key share;','select * into guardian_stay from platform_private.shared_child_reference_stay(p_conference,(child_draft->>''resolvedParticipationId'')::uuid,(child_draft->>''targetRoomId'')::uuid,(child_draft->>''arrivalDay'')::integer,nullif(child_draft->>''leaveDay'','''')::integer,null);');
  if v_patched=v_def then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED:draft-stay'; end if;
  execute v_patched;

  -- move_conference_accommodation
  select count(*),(array_agg(p.oid))[1] into v_count,v_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='move_conference_accommodation';
  if v_count<>1 then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_TARGET_MISSING:move'; end if;
  v_def:=pg_get_functiondef(v_oid);
  v_patched:=replace(v_def,'select * into guardian_stay from public.conference_accommodation_occupancies guardian where guardian.conference_id=p_conference and guardian.participation_id=participation.guardian_participation_id and guardian.room_id=current.room_id and guardian.arrival_day=current.arrival_day and guardian.leave_day is not distinct from current.leave_day order by guardian.id limit 1 for key share;','select * into guardian_stay from platform_private.shared_child_reference_stay(p_conference,participation.id,current.room_id,current.arrival_day,current.leave_day,null);');
  if v_patched=v_def then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED:move-child'; end if;
  v_def:=v_patched;
  v_patched:=replace(v_def,'and o.leave_day is not distinct from current.leave_day and cp.guardian_participation_id=participation.id','and o.leave_day is not distinct from current.leave_day and cp.guardian_participation_id=participation.id and not platform_private.shared_child_stays_with_other_family(p_conference,cp.id,current.room_id,current.arrival_day,current.leave_day,participation.id)');
  if v_patched=v_def then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED:move-check'; end if;
  v_def:=v_patched;
  v_patched:=replace(v_def,'where o.conference_id=p_conference and cp.guardian_participation_id=participation.id','where o.conference_id=p_conference and cp.guardian_participation_id=participation.id and not platform_private.shared_child_stays_with_other_family(p_conference,cp.id,current.room_id,current.arrival_day,current.leave_day,participation.id)');
  if v_patched=v_def then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED:move-apply'; end if;
  execute v_patched;

  -- remove_conference_accommodation
  select count(*),(array_agg(p.oid))[1] into v_count,v_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='remove_conference_accommodation';
  if v_count<>1 then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_TARGET_MISSING:remove'; end if;
  v_def:=pg_get_functiondef(v_oid);
  v_patched:=replace(v_def,'and (id=current.participation_id or guardian_participation_id=current.participation_id);','and (id=current.participation_id or (guardian_participation_id=current.participation_id and not platform_private.shared_child_stays_with_other_family(p_conference,id,current.room_id,current.arrival_day,current.leave_day,current.participation_id)));');
  if v_patched=v_def then raise exception 'SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED:remove'; end if;
  execute v_patched;
end
$migration$;
