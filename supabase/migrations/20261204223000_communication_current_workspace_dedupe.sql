begin;

-- Accommodation preparation is idempotent by current source fingerprint.
-- Historical intents remain immutable/auditable; the operational list returns
-- only the latest logical intent unless history is explicitly requested.
do $patch_prepare$
declare
  d text;
  anchor text := E'    select i.dependency_fingerprint into v_last_fingerprint from platform.communication_intents i join platform.notification_channel_deliveries d on d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel where i.event_id=v_event.id and i.source_aggregate_type=\'accommodation\' and i.source_aggregate_id=v_booking.id::text and i.message_purpose=\'accommodation.updated\' and d.status in(\'sent\',\'delivered\',\'read\') order by coalesce(d.read_at,d.delivered_at,d.sent_at,d.created_at) desc,d.id desc limit 1;';
  replacement text := E'    select i.dependency_fingerprint into v_last_fingerprint\n'
    || E'    from platform.communication_intents i\n'
    || E'    left join platform.notification_channel_deliveries d on d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel\n'
    || E'    where i.event_id=v_event.id and i.source_aggregate_type=\'accommodation\' and i.source_aggregate_id=v_booking.id::text\n'
    || E'      and i.message_purpose=\'accommodation.updated\' and i.dependency_fingerprint=v_snapshot->>\'fingerprint\'\n'
    || E'      and i.review_state<>\'cancelled\'\n'
    || E'      and (d.id is null or d.status not in(\'cancelled\',\'expired\'))\n'
    || E'    order by i.created_at desc,i.id desc limit 1;\n'
    || E'    if v_last_fingerprint is null then\n'
    || E'      select i.dependency_fingerprint into v_last_fingerprint from platform.communication_intents i join platform.notification_channel_deliveries d on d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel where i.event_id=v_event.id and i.source_aggregate_type=\'accommodation\' and i.source_aggregate_id=v_booking.id::text and i.message_purpose=\'accommodation.updated\' and d.status in(\'sent\',\'delivered\',\'read\') order by coalesce(d.read_at,d.delivered_at,d.sent_at,d.created_at) desc,d.id desc limit 1;\n'
    || E'    end if;';
begin
  select pg_get_functiondef('platform_private.prepare_accommodation_communications(uuid,uuid,uuid,uuid)'::regprocedure) into d;
  if position(anchor in d)=0
     or position('i.dependency_fingerprint=v_snapshot->>''fingerprint''' in d)>0 then
    raise exception 'COMMUNICATION_ACCOMMODATION_IDEMPOTENCY_PRECONDITION_FAILED' using errcode='55000';
  end if;
  execute replace(d,anchor,replacement);
end
$patch_prepare$;

create or replace function platform_private.list_communication_intents(
  p_device_id uuid,p_event_id uuid,p_state text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  context jsonb;
  result jsonb;
begin
  context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.view');
  perform platform_private.refresh_communication_intent_states((context->>'eventId')::uuid);

  with ranked as (
    select i.*,
      row_number() over(
        partition by i.event_id,i.source_aggregate_type,i.source_aggregate_id,
                     i.message_purpose,i.normalized_destination,i.intended_channel
        order by i.created_at desc,i.id desc
      ) as logical_rank
    from platform.communication_intents i
    where i.event_id=(context->>'eventId')::uuid
  ),
  visible as (
    select * from ranked
    where (p_state='history' or logical_rank=1)
      and (p_state is null or p_state='history' or review_state=p_state)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'intentId',i.id,
    'notificationEventId',i.notification_event_id,
    'recipientName',case
      when i.source_aggregate_type='public_registration_request' then
        (select r.submitted_full_name from reservations.public_registration_requests r where r.id=i.source_aggregate_id::uuid)
      when i.source_aggregate_type in('booking','booking_type','payment_state','accommodation') then
        (select p.full_name from reservations.bookings b join reservations.participants p on p.id=b.participant_id where b.id=i.source_aggregate_id::uuid)
      else null
    end,
    'sourceAggregateType',i.source_aggregate_type,
    'sourceAggregateId',i.source_aggregate_id,
    'sourceRevision',i.source_revision,
    'dependencyFingerprint',i.dependency_fingerprint,
    'destination',i.normalized_destination,
    'channel',i.intended_channel,
    'messagePurpose',i.message_purpose,
    'draft',i.draft_render_data,
    'reviewState',i.review_state,
    'scheduledFor',i.scheduled_for,
    'policyVersion',i.policy_version,
    'reviewRevision',i.review_revision,
    'createdAt',i.created_at,
    'updatedAt',i.updated_at,
    'reviewedAt',i.reviewed_at,
    'cancelledAt',i.cancelled_at,
    'cancellationReason',i.cancellation_reason,
    'deliveryStatus',delivery.status,
    'deliveryId',delivery.id,'retryCycle',delivery.retry_cycle,'nextAttemptAt',delivery.next_attempt_at,
    'canRetry',coalesce(delivery.retry_eligible and i.review_state='ready',false),
    'deliveryHistory',platform_private.communication_delivery_history(delivery.id),
    'deliveryAttemptCount',coalesce(delivery.attempt_count,0),
    'sentAt',delivery.sent_at,
    'deliveredAt',delivery.delivered_at,
    'readAt',delivery.read_at,
    'deliveryErrorCode',delivery.last_error_code
  ) order by i.created_at desc,i.id),'[]'::jsonb)
  into result
  from visible i
  left join lateral (
    select d.*,platform_private.communication_delivery_retry_eligible(d) as retry_eligible
    from platform.notification_channel_deliveries d
    where d.notification_event_id=i.notification_event_id
      and d.destination_id=i.destination_id
      and d.channel=i.intended_channel
    order by d.created_at desc,d.id
    limit 1
  ) delivery on true;

  return jsonb_build_object('eventId',(context->>'eventId')::uuid,'intents',result);
end
$function$;
revoke all on function platform_private.list_communication_intents(uuid,uuid,text)
  from public,anon,authenticated,service_role;

do $verify$
declare d text;
begin
  select pg_get_functiondef('platform_private.prepare_accommodation_communications(uuid,uuid,uuid,uuid)'::regprocedure) into d;
  if position('i.dependency_fingerprint=v_snapshot->>''fingerprint''' in d)=0 then
    raise exception 'COMMUNICATION_ACCOMMODATION_IDEMPOTENCY_MISSING';
  end if;
  select pg_get_functiondef('platform_private.list_communication_intents(uuid,uuid,text)'::regprocedure) into d;
  if position('row_number() OVER' in d)=0 and position('row_number() over' in d)=0 then
    raise exception 'COMMUNICATION_CURRENT_WORKSPACE_PROJECTION_MISSING';
  end if;
end
$verify$;

commit;
