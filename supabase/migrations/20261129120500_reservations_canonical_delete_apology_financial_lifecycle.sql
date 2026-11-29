begin;

create or replace function reservations_private.delete_booking_scoped(p_device_id uuid,p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_context jsonb; v_replay jsonb; v_result jsonb; v_booking reservations.bookings%rowtype;
  v_actor uuid; v_operation_id uuid:=(p_args->>'p_operation_id')::uuid; v_revision bigint;
  v_person_id uuid; v_collected numeric(18,2):=0; v_conference_id uuid;
  v_participation_id uuid; v_participation_revision bigint; v_guardian_id uuid;
  v_family_person_ids uuid[]:=array[]::uuid[]; v_conference_result jsonb;
begin
  perform platform_private.require_exact_jsonb_keys(p_args,array['p_operation_id','p_booking_id','p_expected_revision']);
  v_context:=reservations_private.resolve_booking_scope(p_device_id,(p_args->>'p_booking_id')::uuid,'reservations.booking.delete');
  v_actor:=(v_context->>'actorUserId')::uuid;
  v_replay:=reservations_private.begin_operation(v_operation_id,v_context,'delete_booking',p_args);
  if v_replay is not null then return v_replay; end if;

  select * into v_booking from reservations.bookings
   where id=(v_context->>'bookingId')::uuid
     and event_id=(v_context->>'eventId')::uuid
     and scope_partition_id=(v_context->>'scopePartitionId')::uuid for update;
  if not found then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode='P0002'; end if;
  if v_booking.revision<>(p_args->>'p_expected_revision')::bigint then
    raise exception 'RESERVATIONS_REVISION_CONFLICT' using errcode='40001';
  end if;
  if v_booking.lifecycle_status='deleted' then
    raise exception 'RESERVATIONS_BOOKING_ALREADY_DELETED' using errcode='55000';
  end if;

  select p.person_id into v_person_id from reservations.participants p
   where p.id=v_booking.participant_id and p.scope_partition_id=v_booking.scope_partition_id;

  perform 1 from reservations.payments z
   where z.booking_id=v_booking.id and z.scope_partition_id=v_booking.scope_partition_id and z.status='active'
   order by z.id for update;
  select coalesce(sum(z.amount),0) into v_collected from reservations.payments z
   where z.booking_id=v_booking.id and z.scope_partition_id=v_booking.scope_partition_id and z.status='active';

  select e.conference_id into v_conference_id from reservations.events e
   where e.id=v_booking.event_id and e.scope_partition_id=v_booking.scope_partition_id and e.scope_type='conference';

  if v_conference_id is not null then
    select cp.id,cp.revision,cp.guardian_participation_id
      into v_participation_id,v_participation_revision,v_guardian_id
      from public.conference_participations cp
     where cp.conference_id=v_conference_id and cp.person_id=v_person_id for update;

    if v_participation_id is not null then
      if v_guardian_id is null then
        select coalesce(array_agg(cp.person_id order by cp.id),array[]::uuid[])
          into v_family_person_ids
          from public.conference_participations cp
         where cp.conference_id=v_conference_id
           and (cp.id=v_participation_id or cp.guardian_participation_id=v_participation_id);
      else
        v_family_person_ids:=array[v_person_id];
      end if;

      if exists(
        select 1
          from reservations.bookings other_booking
          join reservations.events other_event
            on other_event.id=other_booking.event_id and other_event.scope_partition_id=other_booking.scope_partition_id
          join reservations.participants other_participant
            on other_participant.id=other_booking.participant_id and other_participant.scope_partition_id=other_booking.scope_partition_id
         where other_event.scope_type='conference' and other_event.conference_id=v_conference_id
           and other_booking.event_id<>v_booking.event_id and other_booking.lifecycle_status='active'
           and other_participant.person_id=any(v_family_person_ids)
      ) then
        raise exception 'RESERVATIONS_CONFERENCE_PARTICIPATION_SHARED_ACTIVE_EVENT' using errcode='55000';
      end if;

      if v_guardian_id is null and exists(
        select 1
          from reservations.bookings child_booking
          join reservations.participants child_participant
            on child_participant.id=child_booking.participant_id and child_participant.scope_partition_id=child_booking.scope_partition_id
         where child_booking.event_id=v_booking.event_id
           and child_booking.scope_partition_id=v_booking.scope_partition_id
           and child_booking.id<>v_booking.id and child_booking.lifecycle_status='active'
           and child_participant.person_id=any(v_family_person_ids)
           and exists(select 1 from reservations.payments z
                       where z.booking_id=child_booking.id and z.scope_partition_id=child_booking.scope_partition_id
                         and z.status='active' and z.amount>0)
      ) then
        raise exception 'RESERVATIONS_CHILD_BOOKING_SETTLEMENT_REQUIRED' using errcode='55000';
      end if;

      v_conference_result:=public.delete_conference_participation(
        p_device_id,v_operation_id,v_participation_id,v_participation_revision
      );

      if v_guardian_id is null then
        update reservations.bookings child_booking set
          lifecycle_status='deleted',deleted_at=statement_timestamp(),deleted_by=v_actor,
          deleted_by_device_id=p_device_id,revision=revision+1,
          updated_at=statement_timestamp(),updated_by=v_actor
        where child_booking.event_id=v_booking.event_id
          and child_booking.scope_partition_id=v_booking.scope_partition_id
          and child_booking.id<>v_booking.id and child_booking.lifecycle_status='active'
          and exists(
            select 1 from reservations.participants child_participant
             where child_participant.id=child_booking.participant_id
               and child_participant.scope_partition_id=child_booking.scope_partition_id
               and child_participant.person_id=any(v_family_person_ids)
          );
      end if;
    end if;
  end if;

  if v_booking.lifecycle_status='active' and v_collected>0
     and not exists(select 1 from reservations.booking_cancellation_settlements s
                    where s.booking_id=v_booking.id and s.scope_partition_id=v_booking.scope_partition_id) then
    insert into reservations.booking_cancellation_settlements(
      scope_partition_id,booking_id,person_id,collected_amount,
      non_refundable_amount,refunded_amount,credit_amount,pending_refund_amount,
      reason,created_by,created_by_device_id,operation_id
    ) values (
      v_booking.scope_partition_id,v_booking.id,v_person_id,v_collected,
      0,0,0,v_collected,'حذف من الفعالية',v_actor,p_device_id,v_operation_id
    );
  end if;

  update reservations.bookings set
    lifecycle_status='deleted',deleted_at=statement_timestamp(),deleted_by=v_actor,
    deleted_by_device_id=p_device_id,revision=revision+1,
    updated_at=statement_timestamp(),updated_by=v_actor
  where id=v_booking.id and event_id=v_booking.event_id and scope_partition_id=v_booking.scope_partition_id
  returning revision into v_revision;

  v_result:=jsonb_build_object('bookingId',v_booking.id,'deleted',true,'status','deleted',
    'revision',v_revision,'collectedAmount',v_collected,'conferenceLifecycle',v_conference_result);
  perform reservations_private.audit(v_context,'booking.deleted','booking',v_booking.id,
    v_operation_id,to_jsonb(v_booking),v_result);
  return reservations_private.complete_operation(v_operation_id,v_context,'delete_booking',p_args,v_result);
end
$function$;

revoke all on function reservations_private.delete_booking_scoped(uuid,jsonb) from public,anon,authenticated;
grant execute on function reservations_private.delete_booking_scoped(uuid,jsonb) to service_role;

do $cutover$
declare
  v_definition text; v_rewritten text; v_start integer; v_end integer;
  v_start_marker text:=$marker$if p_operation='delete_booking' then
  perform platform_private.require_exact_jsonb_keys$marker$;
  v_end_marker text:=$marker$
 if p_operation='record_payment' then$marker$;
begin
  v_definition:=pg_get_functiondef('reservations_private.mutate_scoped(uuid,text,jsonb)'::regprocedure);
  if position('RESERVATIONS_CONFERENCE_PERSON_MANUAL_ACTION_REQUIRED' in v_definition)=0
     or position('coalesce(pay.collected,0),0,0,0,coalesce(pay.collected,0)' in v_definition)=0 then
    raise exception 'RESERVATIONS_DELETE_LIFECYCLE_CONTRACT_DRIFT';
  end if;
  v_start:=position(v_start_marker in v_definition);
  if v_start=0 then raise exception 'RESERVATIONS_DELETE_LIFECYCLE_START_NOT_FOUND'; end if;
  v_end:=position(v_end_marker in substring(v_definition from v_start));
  if v_end=0 then raise exception 'RESERVATIONS_DELETE_LIFECYCLE_END_NOT_FOUND'; end if;
  v_end:=v_start+v_end-1;
  v_rewritten:=substring(v_definition from 1 for v_start-1)
    ||$replacement$if p_operation='delete_booking' then
  return reservations_private.delete_booking_scoped(p_device_id,p_args);
 end if;$replacement$
    ||substring(v_definition from v_end);
  if position('RESERVATIONS_CONFERENCE_PERSON_MANUAL_ACTION_REQUIRED' in v_rewritten)>0
     or position('return reservations_private.delete_booking_scoped(p_device_id,p_args);' in v_rewritten)=0 then
    raise exception 'RESERVATIONS_DELETE_LIFECYCLE_CUTOVER_FAILED';
  end if;
  execute v_rewritten;
end
$cutover$;
do $apology$
declare v_definition text; v_rewritten text; v_old text; v_new text;
begin
  v_definition:=pg_get_functiondef('reservations_private.cancel_booking_scoped(uuid,jsonb)'::regprocedure);
  v_old:=$txt$  insert into reservations.booking_cancellation_settlements(\\n    scope_partition_id,booking_id,person_id,collected_amount,non_refundable_amount,\\n    refunded_amount,credit_amount,pending_refund_amount,reason,created_by,\\n    created_by_device_id,operation_id\\n  ) values (\\n    booking.scope_partition_id,booking.id,person_id,collected,non_refundable,\\n    refunded,credited,pending,btrim(p_args->>'p_reason'),actor,p_device_id,operation_id\\n  ) returning id into settlement_id;$txt$;
  v_new:=$txt$  if collected>0 then\\n    insert into reservations.booking_cancellation_settlements(\\n      scope_partition_id,booking_id,person_id,collected_amount,non_refundable_amount,\\n      refunded_amount,credit_amount,pending_refund_amount,reason,created_by,\\n      created_by_device_id,operation_id\\n    ) values (\\n      booking.scope_partition_id,booking.id,person_id,collected,non_refundable,\\n      refunded,credited,pending,btrim(p_args->>'p_reason'),actor,p_device_id,operation_id\\n    ) returning id into settlement_id;\\n  else\\n    settlement_id:=null;\\n  end if;$txt$;
  if position(v_old in v_definition)=0 then raise exception 'RESERVATIONS_APOLOGY_SETTLEMENT_CONTRACT_DRIFT'; end if;
  v_rewritten:=replace(v_definition,v_old,v_new);
  if v_rewritten=v_definition then raise exception 'RESERVATIONS_APOLOGY_SETTLEMENT_CUTOVER_FAILED'; end if;
  execute v_rewritten;
end
$apology$;

commit;