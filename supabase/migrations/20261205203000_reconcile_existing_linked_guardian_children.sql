begin;

-- One-time repair for already-linked Conferences. The canonical late-link
-- function now handles future links; this backfill projects relationships
-- created before that correction without creating bookings or payments.
do $backfill$
declare
  v_conflict_count bigint;
  v_missing_paid_count bigint;
  v_missing_guardian_count bigint;
begin
  select count(*) into v_missing_guardian_count
  from reservations.event_guardian_children relation
  join reservations.events event on event.id=relation.event_id
  left join public.conference_participations guardian
    on guardian.conference_id=event.conference_id
   and guardian.person_id=relation.guardian_person_id
  where event.conference_id is not null
    and exists (
      select 1
      from reservations.bookings guardian_booking
      join reservations.participants guardian_participant
        on guardian_participant.id=guardian_booking.participant_id
      where guardian_booking.event_id=event.id
        and guardian_booking.lifecycle_status='active'
        and guardian_participant.person_id=relation.guardian_person_id
    )
    and (relation.child_role='child_dependent' or exists(
      select 1 from reservations.bookings booking
      where booking.id=relation.child_booking_id
        and booking.event_id=event.id
        and booking.lifecycle_status in ('active','apologized')
    ))
    and (guardian.id is null or guardian.status<>'active'
      or guardian.guardian_participation_id is not null);

  if v_missing_guardian_count>0 then
    raise exception 'RESERVATIONS_GUARDIAN_CHILD_BACKFILL_GUARDIAN_INVALID'
      using errcode='55000',detail=v_missing_guardian_count::text;
  end if;

  select count(*) into v_missing_paid_count
  from reservations.event_guardian_children relation
  join reservations.events event on event.id=relation.event_id
  join reservations.bookings booking on booking.id=relation.child_booking_id
    and booking.event_id=event.id
    and booking.lifecycle_status in ('active','apologized')
  left join public.conference_participations child
    on child.conference_id=event.conference_id
   and child.person_id=relation.child_person_id
  where event.conference_id is not null
    and exists (
      select 1
      from reservations.bookings guardian_booking
      join reservations.participants guardian_participant
        on guardian_participant.id=guardian_booking.participant_id
      where guardian_booking.event_id=event.id
        and guardian_booking.lifecycle_status='active'
        and guardian_participant.person_id=relation.guardian_person_id
    )
    and relation.child_role='child_paid'
    and child.id is null;

  if v_missing_paid_count>0 then
    raise exception 'RESERVATIONS_GUARDIAN_CHILD_BACKFILL_PAID_PARTICIPATION_MISSING'
      using errcode='55000',detail=v_missing_paid_count::text;
  end if;

  select count(*) into v_conflict_count
  from reservations.event_guardian_children relation
  join reservations.events event on event.id=relation.event_id
  join public.conference_participations guardian
    on guardian.conference_id=event.conference_id
   and guardian.person_id=relation.guardian_person_id
  join public.conference_participations child
    on child.conference_id=event.conference_id
   and child.person_id=relation.child_person_id
  where event.conference_id is not null
    and exists (
      select 1
      from reservations.bookings guardian_booking
      join reservations.participants guardian_participant
        on guardian_participant.id=guardian_booking.participant_id
      where guardian_booking.event_id=event.id
        and guardian_booking.lifecycle_status='active'
        and guardian_participant.person_id=relation.guardian_person_id
    )
    and (relation.child_role='child_dependent' or exists(
      select 1 from reservations.bookings booking
      where booking.id=relation.child_booking_id
        and booking.event_id=event.id
        and booking.lifecycle_status in ('active','apologized')
    ))
    and child.guardian_participation_id is not null
    and child.guardian_participation_id is distinct from guardian.id;

  if v_conflict_count>0 then
    raise exception 'RESERVATIONS_GUARDIAN_CHILD_BACKFILL_CONFLICT'
      using errcode='55000',detail=v_conflict_count::text;
  end if;

  insert into public.conference_participations(
    conference_id,person_id,guardian_participation_id,status,created_by,updated_by
  )
  select event.conference_id,relation.child_person_id,guardian.id,'active',
         guardian.created_by,guardian.updated_by
  from reservations.event_guardian_children relation
  join reservations.events event on event.id=relation.event_id
  join public.conference_participations guardian
    on guardian.conference_id=event.conference_id
   and guardian.person_id=relation.guardian_person_id
   and guardian.status='active'
   and guardian.guardian_participation_id is null
  where event.conference_id is not null
    and exists (
      select 1
      from reservations.bookings guardian_booking
      join reservations.participants guardian_participant
        on guardian_participant.id=guardian_booking.participant_id
      where guardian_booking.event_id=event.id
        and guardian_booking.lifecycle_status='active'
        and guardian_participant.person_id=relation.guardian_person_id
    )
    and relation.child_role='child_dependent'
    and not exists(
      select 1 from public.conference_participations child
      where child.conference_id=event.conference_id
        and child.person_id=relation.child_person_id
    );

  update public.conference_participations child
  set guardian_participation_id=guardian.id,
      revision=child.revision+1,
      updated_at=statement_timestamp(),
      updated_by=guardian.updated_by
  from reservations.event_guardian_children relation
  join reservations.events event on event.id=relation.event_id
  join public.conference_participations guardian
    on guardian.conference_id=event.conference_id
   and guardian.person_id=relation.guardian_person_id
   and guardian.status='active'
   and guardian.guardian_participation_id is null
  where event.conference_id is not null
    and exists (
      select 1
      from reservations.bookings guardian_booking
      join reservations.participants guardian_participant
        on guardian_participant.id=guardian_booking.participant_id
      where guardian_booking.event_id=event.id
        and guardian_booking.lifecycle_status='active'
        and guardian_participant.person_id=relation.guardian_person_id
    )
    and (relation.child_role='child_dependent' or exists(
      select 1 from reservations.bookings booking
      where booking.id=relation.child_booking_id
        and booking.event_id=event.id
        and booking.lifecycle_status in ('active','apologized')
    ))
    and child.conference_id=event.conference_id
    and child.person_id=relation.child_person_id
    and child.guardian_participation_id is null;
end
$backfill$;

commit;
