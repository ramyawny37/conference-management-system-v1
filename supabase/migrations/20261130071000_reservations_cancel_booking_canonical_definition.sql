begin;

-- Canonical full definition. This supersedes the two historical text-rewrite reconciliations
-- without editing applied migration history.
CREATE OR REPLACE FUNCTION reservations_private.cancel_booking_scoped(p_device_id uuid, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  context jsonb; replay jsonb; result jsonb; booking reservations.bookings%rowtype;
  actor uuid; operation_id uuid:=(p_args->>'p_operation_id')::uuid;
  collected numeric(18,2); non_refundable numeric(18,2); refunded numeric(18,2);
  credited numeric(18,2); pending numeric(18,2); settlement_id uuid;
  v_person_id uuid; credit_balance numeric(18,2); v_conference_id uuid;
  participation_id uuid; participation_revision bigint; conference_result jsonb;
begin
  perform platform_private.require_exact_jsonb_keys(p_args,array[
    'p_operation_id','p_booking_id','p_expected_revision','p_reason',
    'p_non_refundable_amount','p_refunded_amount','p_credit_amount','p_pending_refund_amount'
  ]);
  context:=reservations_private.resolve_booking_scope(
    p_device_id,(p_args->>'p_booking_id')::uuid,'reservations.booking.cancel'
  );
  if coalesce((p_args->>'p_non_refundable_amount')::numeric,0)>0
     or coalesce((p_args->>'p_refunded_amount')::numeric,0)>0
     or coalesce((p_args->>'p_credit_amount')::numeric,0)>0
     or coalesce((p_args->>'p_pending_refund_amount')::numeric,0)>0 then
    perform public.require_effective_module_permission(
      p_device_id,'reservations','reservations.payment.settle','event',context->>'eventId'
    );
  end if;
  replay:=reservations_private.begin_operation(operation_id,context,'cancel_booking',p_args);
  if replay is not null then return replay; end if;
  select * into booking from reservations.bookings
   where id=(context->>'bookingId')::uuid
     and event_id=(context->>'eventId')::uuid
     and scope_partition_id=(context->>'scopePartitionId')::uuid for update;
  if not found then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode='P0002'; end if;
  if booking.revision<>(p_args->>'p_expected_revision')::bigint then
    raise exception 'RESERVATIONS_REVISION_CONFLICT' using errcode='40001';
  end if;
  if booking.lifecycle_status<>'active' then
    raise exception 'RESERVATIONS_BOOKING_ALREADY_APOLOGIZED' using errcode='55000';
  end if;
  if nullif(btrim(p_args->>'p_reason'),'') is null then
    raise exception 'RESERVATIONS_APOLOGY_REASON_REQUIRED' using errcode='22023';
  end if;
  perform 1 from reservations.payments
   where booking_id=booking.id and scope_partition_id=booking.scope_partition_id and status='active'
   order by id for update;
  select coalesce(sum(amount),0) into collected from reservations.payments
   where booking_id=booking.id and scope_partition_id=booking.scope_partition_id and status='active';
  non_refundable:=coalesce((p_args->>'p_non_refundable_amount')::numeric,0);
  refunded:=coalesce((p_args->>'p_refunded_amount')::numeric,0);
  credited:=coalesce((p_args->>'p_credit_amount')::numeric,0);
  pending:=coalesce((p_args->>'p_pending_refund_amount')::numeric,0);
  if credited>0 then raise exception 'RESERVATIONS_EVENT_CREDIT_ISOLATION_REQUIRED' using errcode='55000'; end if;
  if refunded>0 then raise exception 'RESERVATIONS_REFUND_DISBURSEMENT_REQUIRED' using errcode='55000'; end if;
  if least(non_refundable,refunded,credited,pending)<0
     or non_refundable+refunded+credited+pending<>collected then
    raise exception 'RESERVATIONS_SETTLEMENT_ALLOCATION_INVALID' using errcode='23514';
  end if;
  select participant.person_id into v_person_id from reservations.participants participant
   where participant.id=booking.participant_id and participant.scope_partition_id=booking.scope_partition_id;
  actor:=(context->>'actorUserId')::uuid;

  select event.conference_id into v_conference_id from reservations.events event
   where event.id=booking.event_id and event.scope_partition_id=booking.scope_partition_id
     and event.scope_type='conference';
  if v_conference_id is not null then
    select participation.id,participation.revision into participation_id,participation_revision
      from public.conference_participations participation
     where participation.conference_id=v_conference_id and participation.person_id=v_person_id
       and participation.status='active' for update;
    if participation_id is not null then
      if exists(
        select 1 from public.conference_participations child
        join reservations.participants child_participant on child_participant.person_id=child.person_id
        join reservations.bookings child_booking on child_booking.participant_id=child_participant.id
          and child_booking.scope_partition_id=child_participant.scope_partition_id
        
        where child.guardian_participation_id=participation_id
          and child.status='active' and child_booking.lifecycle_status='active'
          and child_booking.id<>booking.id
      ) then raise exception 'RESERVATIONS_CHILD_BOOKING_SETTLEMENT_REQUIRED' using errcode='55000'; end if;
      conference_result:=public.set_conference_participation_status(
        p_device_id,operation_id,participation_id,participation_revision,'apologized'
      );
      update reservations.bookings child_booking set
        lifecycle_status='apologized',apologized_at=statement_timestamp(),
        apology_reason=btrim(p_args->>'p_reason'),apologized_by=actor,
        apologized_by_device_id=p_device_id,revision=child_booking.revision+1,
        updated_at=statement_timestamp(),updated_by=actor
      where child_booking.id<>booking.id and child_booking.lifecycle_status='active'
        and exists(
          select 1 from reservations.participants child_participant
          join public.conference_participations changed
            on changed.person_id=child_participant.person_id and changed.conference_id=v_conference_id
          where child_participant.id=child_booking.participant_id
            and child_participant.scope_partition_id=child_booking.scope_partition_id
            and changed.id in (select value::uuid from jsonb_array_elements_text(conference_result->'changedParticipationIds'))
        );
    end if;
  end if;

  update reservations.bookings as target_booking set lifecycle_status='apologized',
    apologized_at=statement_timestamp(),apology_reason=btrim(p_args->>'p_reason'),
    apologized_by=actor,apologized_by_device_id=p_device_id,
    revision=target_booking.revision+1,updated_at=statement_timestamp(),updated_by=actor
  where target_booking.id=booking.id returning target_booking.revision into booking.revision;
  if collected>0 then
    insert into reservations.booking_cancellation_settlements(
    scope_partition_id,booking_id,person_id,collected_amount,non_refundable_amount,
    refunded_amount,credit_amount,pending_refund_amount,reason,created_by,
    created_by_device_id,operation_id
  ) values (
    booking.scope_partition_id,booking.id,v_person_id,collected,non_refundable,
    refunded,credited,pending,btrim(p_args->>'p_reason'),actor,p_device_id,operation_id
  ) returning id into settlement_id;
    else
    settlement_id:=null;
  end if;
  result:=jsonb_build_object(
    'bookingId',booking.id,'revision',booking.revision,'status','apologized',
    'settlementId',settlement_id,'collectedAmount',collected,
    'nonRefundableAmount',non_refundable,'refundedAmount',refunded,
    'creditAmount',credited,'pendingRefundAmount',pending
  );
  perform reservations_private.audit(context,'booking.apologized','booking',booking.id,
    operation_id,to_jsonb(booking),result);
  return reservations_private.complete_operation(operation_id,context,'cancel_booking',p_args,result);
end $function$
;

do $verify$
declare d text:=pg_get_functiondef('reservations_private.cancel_booking_scoped(uuid,jsonb)'::regprocedure);
begin
 if position('revision=target_booking.revision+1' in d)=0
    or position('revision=child_booking.revision+1' in d)=0
    or position('participation.person_id=v_person_id' in d)=0
    or position('returning target_booking.revision into booking.revision' in d)=0
    or position('revision=revision+1' in d)>0
    or position('target_booking.revision+1' in substring(d from position('update reservations.bookings child_booking' in d) for 700))>0 then
   raise exception 'RESERVATIONS_CANCEL_BOOKING_CANONICAL_DEFINITION_FAILED';
 end if;
end $verify$;

commit;
