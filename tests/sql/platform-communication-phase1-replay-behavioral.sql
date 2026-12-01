\set ON_ERROR_STOP on
begin;

set local session_replication_role=replica;

insert into platform.profiles(user_id,display_name,account_status,approved_at)
values('40000000-0000-0000-0000-000000000002','Phase 1 reviewer','approved',statement_timestamp());

insert into reservations.events(
  id,name,start_date,end_date,created_by,updated_by,conference_id,scope_type,scope_partition_id
) values(
  '40000000-0000-0000-0000-000000000001','Phase 1 replay event',date '2026-12-01',date '2026-12-03',
  '40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',
  '40000000-0000-0000-0000-000000000003','conference','40000000-0000-0000-0000-000000000003'
);

insert into reservations.booking_types(
  id,event_id,name,code,price,display_order,eligible_attendance_segments,created_by,updated_by,scope_partition_id
) values(
  '40000000-0000-0000-0000-000000000010','40000000-0000-0000-0000-000000000001','Replay Type','REPLAY',100,0,array['full'],
  '40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000003'
);

insert into reservations.public_registration_channels(
  id,event_id,public_id,enabled,created_by,updated_by
) values(
  '40000000-0000-0000-0000-000000000020','40000000-0000-0000-0000-000000000001',
  '40000000-0000-0000-0000-000000000021',true,
  '40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002'
);

insert into reservations.public_registration_requests(
  id,channel_id,event_id,submit_operation_id,request_reference,tracking_secret_digest,booking_type_id,
  submitted_full_name,submitted_phone,submitted_service_sector,state,revision,decision_reason,
  decided_at,decided_by,decided_by_device_id,submit_intent_digest,decision_operation_id,
  decision_intent_digest,decision_result
) values(
  '40000000-0000-0000-0000-000000000030','40000000-0000-0000-0000-000000000020',
  '40000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000031',
  'REQ-9001',extensions.digest(convert_to('phase1-replay-secret','UTF8'),'sha256'),
  '40000000-0000-0000-0000-000000000010','Replay Fixture','01000000000','administration',
  'rejected',2,'fixture rejection',statement_timestamp(),
  '40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000004',
  extensions.digest(convert_to('phase1-submit','UTF8'),'sha256'),
  '40000000-0000-0000-0000-000000000032',
  extensions.digest(convert_to(jsonb_build_object(
    'requestId','40000000-0000-0000-0000-000000000030'::uuid,'expectedRevision',1,
    'decision','reject','personId',null,'reason','fixture rejection'
  )::text,'UTF8'),'sha256'),
  jsonb_build_object('requestId','40000000-0000-0000-0000-000000000030'::uuid,'state','rejected','revision',2)
);

set local session_replication_role=origin;

-- The replay branch still performs the real canonical operation. Only its
-- authorization resolver is isolated from unrelated device fixtures.
create or replace function reservations_private.resolve_event_scope(
  p_device_id uuid,p_event_id uuid,p_permission text
) returns jsonb language sql stable security definer set search_path=''
as $function$
  select jsonb_build_object(
    'eventId',p_event_id,'scopePartitionId','40000000-0000-0000-0000-000000000003'::uuid,
    'actorUserId','40000000-0000-0000-0000-000000000002'::uuid
  )
$function$;

select reservations_private.decide_public_registration_request(
  '40000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000032',
  '40000000-0000-0000-0000-000000000030',1,'reject',null,'fixture rejection'
);
select reservations_private.decide_public_registration_request(
  '40000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000032',
  '40000000-0000-0000-0000-000000000030',1,'reject',null,'fixture rejection'
);

select platform_private.dispatch_public_registration_decision_notification(
  (select id from platform.notification_outbox
   where operation_identity='40000000-0000-0000-0000-000000000032')
);
select platform_private.dispatch_public_registration_decision_notification(
  (select id from platform.notification_outbox
   where operation_identity='40000000-0000-0000-0000-000000000032')
);

do $assertions$
declare v_event_id uuid;
begin
  select id into v_event_id from platform.notification_events
  where dedupe_key='public-registration-decision:40000000-0000-0000-0000-000000000030:40000000-0000-0000-0000-000000000032';
  if (select count(*) from platform.notification_outbox where operation_identity='40000000-0000-0000-0000-000000000032')<>1 then
    raise exception 'CANONICAL_REPLAY_OUTBOX_DUPLICATED';
  end if;
  if (select count(*) from platform.notification_events where id=v_event_id)<>1 then
    raise exception 'CANONICAL_REPLAY_EVENT_DUPLICATED';
  end if;
  if (select count(*) from platform.communication_intents
      where notification_event_id=v_event_id and operation_identity='40000000-0000-0000-0000-000000000032')<>1 then
    raise exception 'CANONICAL_REPLAY_INTENT_DUPLICATED';
  end if;
  if exists(select 1 from platform.notification_channel_deliveries
            where notification_event_id=v_event_id and channel in('whatsapp','sms')) then
    raise exception 'CANONICAL_REPLAY_EXTERNAL_DELIVERY_CREATED';
  end if;
end
$assertions$;

select platform_private.transition_communication_intent(
  (select id from platform.communication_intents where operation_identity='40000000-0000-0000-0000-000000000032'),
  1,'approve','40000000-0000-0000-0000-000000000002',null,null
);

do $approve_assertions$
declare v_intent platform.communication_intents%rowtype;
begin
  select * into v_intent from platform.communication_intents
  where operation_identity='40000000-0000-0000-0000-000000000032';
  if v_intent.review_state<>'ready' then raise exception 'CANONICAL_APPROVE_NOT_READY'; end if;
  if v_intent.normalized_destination<> '+201000000000' then raise exception 'CANONICAL_APPROVE_PHONE_NOT_NORMALIZED'; end if;
  if (select count(*) from platform.notification_channel_deliveries d
      where d.notification_event_id=v_intent.notification_event_id
        and d.destination_id=v_intent.destination_id and d.channel='whatsapp'
        and d.status='pending' and d.attempt_count=0 and d.lease_token is null)<>1 then
    raise exception 'CANONICAL_APPROVE_DELIVERY_NOT_QUEUED';
  end if;
end
$approve_assertions$;

select
  (select count(*) from platform.notification_outbox where operation_identity='40000000-0000-0000-0000-000000000032') as outbox_count,
  (select count(*) from platform.notification_events where dedupe_key like 'public-registration-decision:40000000-0000-0000-0000-000000000030:%') as event_count,
  (select count(*) from platform.communication_intents where operation_identity='40000000-0000-0000-0000-000000000032') as intent_count,
  (select count(*) from platform.notification_channel_deliveries d join platform.notification_events e on e.id=d.notification_event_id
   where e.dedupe_key like 'public-registration-decision:40000000-0000-0000-0000-000000000030:%' and d.channel in('whatsapp','sms')) as external_delivery_count;

rollback;
