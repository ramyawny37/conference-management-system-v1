begin;

create or replace function reservations_private.sync_public_registration_family_member(p_member_id uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare m reservations.public_registration_request_members%rowtype;r reservations.public_registration_requests%rowtype;e reservations.events%rowtype;
g reservations.public_registration_request_members%rowtype;rel reservations.event_guardian_children%rowtype;
v_guardian_participation uuid;v_child_participation uuid;v_root_participation uuid;
begin
 if p_member_id is null or p_actor is null then raise exception 'PUBLIC_REGISTRATION_FAMILY_SYNC_ARGUMENT_INVALID' using errcode='22023';end if;
 select * into m from reservations.public_registration_request_members where id=p_member_id for update;
 if not found then raise exception 'PUBLIC_REGISTRATION_MEMBER_NOT_FOUND' using errcode='P0002';end if;
 select * into r from reservations.public_registration_requests where id=m.request_id;
 select * into e from reservations.events where id=r.event_id;
 if m.review_state<>'approved' or m.resolved_person_id is null then
   delete from reservations.event_guardian_children where request_member_id=m.id;
   return jsonb_build_object('memberId',m.id,'synced',false);
 end if;
 if m.role in('child_paid','child_dependent') then
   select * into g from reservations.public_registration_request_members
    where request_id=m.request_id and member_key=m.guardian_member_key and review_state='approved' and resolved_person_id is not null;
   if not found or g.id=m.id then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_INVALID' using errcode='22023';end if;
   if m.role='child_paid' and (m.booking_id is null or not exists(
      select 1 from reservations.bookings b join reservations.participants p on p.id=b.participant_id and p.scope_partition_id=b.scope_partition_id
      where b.id=m.booking_id and b.event_id=e.id and p.person_id=m.resolved_person_id and b.lifecycle_status='active')) then
      raise exception 'PUBLIC_REGISTRATION_CHILD_BOOKING_INVALID' using errcode='22023';
   end if;
   insert into reservations.event_guardian_children(scope_partition_id,event_id,guardian_person_id,child_person_id,child_role,child_booking_id,request_member_id,created_by)
   values(e.scope_partition_id,e.id,g.resolved_person_id,m.resolved_person_id,m.role,case when m.role='child_paid' then m.booking_id end,m.id,p_actor)
   on conflict(request_member_id) do update set guardian_person_id=excluded.guardian_person_id,child_person_id=excluded.child_person_id,
      child_role=excluded.child_role,child_booking_id=excluded.child_booking_id;
 else
   delete from reservations.event_guardian_children where request_member_id=m.id;
 end if;
 if e.conference_id is not null then
   select cp.id into v_child_participation from public.conference_participations cp where cp.conference_id=e.conference_id and cp.person_id=m.resolved_person_id;
   if m.role in('child_paid','child_dependent') then
     select cp.id into v_guardian_participation from public.conference_participations cp where cp.conference_id=e.conference_id and cp.person_id=g.resolved_person_id and cp.status='active';
     if v_guardian_participation is null then
       insert into public.conference_participations(conference_id,person_id,status,created_by,updated_by)
       values(e.conference_id,g.resolved_person_id,'active',p_actor,p_actor) returning id into v_guardian_participation;
     end if;
     if v_child_participation is null then
       insert into public.conference_participations(conference_id,person_id,status,guardian_participation_id,created_by,updated_by)
       values(e.conference_id,m.resolved_person_id,'active',v_guardian_participation,p_actor,p_actor) returning id into v_child_participation;
     else
       update public.conference_participations set guardian_participation_id=v_guardian_participation,status='active',
         revision=revision+1,updated_at=statement_timestamp(),updated_by=p_actor
       where id=v_child_participation and (guardian_participation_id is distinct from v_guardian_participation or status<>'active');
     end if;
   elsif v_child_participation is not null then
     update public.conference_participations set guardian_participation_id=null,revision=revision+1,updated_at=statement_timestamp(),updated_by=p_actor
     where id=v_child_participation and guardian_participation_id is not null;
   end if;
   perform reservations_private.sync_public_registration_family_participations(e.id,p_actor);
 end if;
 return jsonb_build_object('memberId',m.id,'synced',true,'role',m.role,'bookingId',m.booking_id);
end $function$;
revoke all on function reservations_private.sync_public_registration_family_member(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function reservations_private.sync_public_registration_family_member_trigger()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_actor uuid;
begin
 if tg_op='UPDATE' and old.review_state is not distinct from new.review_state
   and old.resolved_person_id is not distinct from new.resolved_person_id
   and old.booking_id is not distinct from new.booking_id
   and old.role is not distinct from new.role
   and old.guardian_member_key is not distinct from new.guardian_member_key
   and old.booking_type_id is not distinct from new.booking_type_id then return new;end if;
 select coalesce(new.decided_by,r.decided_by,r.updated_by) into v_actor from reservations.public_registration_requests r where r.id=new.request_id;
 if v_actor is not null then perform reservations_private.sync_public_registration_family_member(new.id,v_actor);end if;
 return new;
end $function$;

drop trigger if exists public_registration_guardian_child_capture on reservations.public_registration_request_members;
drop function if exists reservations_private.capture_public_registration_guardian_child();
drop trigger if exists public_registration_family_root_projection on reservations.public_registration_request_members;
create trigger public_registration_family_projection
after insert or update of review_state,resolved_person_id,booking_id,role,guardian_member_key,booking_type_id
on reservations.public_registration_request_members
for each row execute function reservations_private.sync_public_registration_family_member_trigger();

commit;