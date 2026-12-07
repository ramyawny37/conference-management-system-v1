begin;

CREATE OR REPLACE FUNCTION platform_private.list_communication_intents(p_device_id uuid, p_event_id uuid, p_state text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare context jsonb;result jsonb;
begin
 context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.view');
 perform platform_private.refresh_communication_intent_states((context->>'eventId')::uuid);
 with ranked as (
  select i.*,row_number() over(partition by i.event_id,i.source_aggregate_type,i.source_aggregate_id,i.message_purpose,i.normalized_destination,i.intended_channel order by i.created_at desc,i.id desc) logical_rank
  from platform.communication_intents i where i.event_id=(context->>'eventId')::uuid
 ),visible as (
  select * from ranked where (p_state='history' or logical_rank=1) and (p_state is null or p_state='history' or review_state=p_state)
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'intentId',i.id,'notificationEventId',i.notification_event_id,
  'recipientName',case
   when i.source_aggregate_type='public_registration_request' then (select r.submitted_full_name from reservations.public_registration_requests r where r.id=i.source_aggregate_id::uuid)
   when i.source_aggregate_type='payment_state' then (
    select coalesce(root_participant.full_name,p.full_name)
    from reservations.bookings b
    join reservations.participants p on p.id=b.participant_id and p.scope_partition_id=b.scope_partition_id
    left join reservations.bookings root_booking on root_booking.id=nullif(reservations_private.booking_family_context(b.id)->>'rootBookingId','')::uuid
    left join reservations.participants root_participant on root_participant.id=root_booking.participant_id and root_participant.scope_partition_id=root_booking.scope_partition_id
    where b.id=i.source_aggregate_id::uuid)
   when i.source_aggregate_type in('booking','booking_type','accommodation') then (select p.full_name from reservations.bookings b join reservations.participants p on p.id=b.participant_id where b.id=i.source_aggregate_id::uuid)
   else null end,
  'sourceAggregateType',i.source_aggregate_type,'sourceAggregateId',i.source_aggregate_id,'sourceRevision',i.source_revision,'dependencyFingerprint',i.dependency_fingerprint,
  'destination',i.normalized_destination,'channel',i.intended_channel,'messagePurpose',i.message_purpose,'draft',i.draft_render_data,'reviewState',i.review_state,
  'scheduledFor',i.scheduled_for,'policyVersion',i.policy_version,'reviewRevision',i.review_revision,'createdAt',i.created_at,'updatedAt',i.updated_at,
  'reviewedAt',i.reviewed_at,'cancelledAt',i.cancelled_at,'cancellationReason',i.cancellation_reason,'deliveryStatus',delivery.status,'deliveryId',delivery.id,
  'retryCycle',delivery.retry_cycle,'nextAttemptAt',delivery.next_attempt_at,'canRetry',coalesce(delivery.retry_eligible and i.review_state='ready',false),
  'deliveryHistory',platform_private.communication_delivery_history(delivery.id),'deliveryAttemptCount',coalesce(delivery.attempt_count,0),
  'sentAt',delivery.sent_at,'deliveredAt',delivery.delivered_at,'readAt',delivery.read_at,'deliveryErrorCode',delivery.last_error_code
 ) order by i.created_at desc,i.id),'[]'::jsonb) into result
 from visible i
 left join lateral(
  select d.*,platform_private.communication_delivery_retry_eligible(d) retry_eligible
  from platform.notification_channel_deliveries d
  where d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel
  order by d.created_at desc,d.id limit 1
 )delivery on true;
 return jsonb_build_object('eventId',(context->>'eventId')::uuid,'intents',result);
end $function$
;

commit;
