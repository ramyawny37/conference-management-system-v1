-- Run only against an isolated local canonical bootstrap. All fixtures roll back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check_true(ok boolean,description text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'ASSERTION: %',description;end if;end$$;
select pg_temp.check_true(current_database() like 'whatsapp_retry_%','disposable database required');
select set_config('request.jwt.claims','{"role":"service_role"}',true);

-- Scope boundary is injected for unit coverage of the retry transaction only.
-- The real device dispatcher and its session validator are not replaced.
create or replace function reservations_private.resolve_event_scope(p_device_id uuid,p_event_id uuid,p_permission text)
returns jsonb language plpgsql stable security definer set search_path='' as $$begin
 if current_setting('test.retry_authorized',true) is distinct from 'yes' or p_permission not in('reservations.communication.send','reservations.communication.view') then
  raise exception 'TEST_PERMISSION_DENIED' using errcode='42501';end if;
 return jsonb_build_object('eventId',p_event_id,'actorUserId','a0000000-0000-4000-8000-000000000001');end$$;

insert into auth.users(id,email) values('a0000000-0000-4000-8000-000000000001','retry-fixture@example.invalid');
insert into platform.profiles(user_id,display_name) values('a0000000-0000-4000-8000-000000000001','Retry fixture') on conflict do nothing;
insert into reservations.events(id,name,start_date,end_date,created_by,updated_by,scope_type,scope_partition_id)
values('a0000000-0000-4000-8000-000000000002','Retry fixture','2026-12-03','2026-12-04','a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','standalone','a0000000-0000-4000-8000-000000000002');
insert into reservations.public_registration_channels(event_id,public_id,enabled,created_by,updated_by)
values('a0000000-0000-4000-8000-000000000002',gen_random_uuid(),true,'a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001');
insert into platform.notification_events(id,event_type,module_key,resource_type,resource_id,title,body,target_url,dedupe_key,scope_type,scope_id)
values('a0000000-0000-4000-8000-000000000003','reservations.invitation_candidate','reservations','event','a0000000-0000-4000-8000-000000000002','fixture','fixture','./','retry-fixture','event','a0000000-0000-4000-8000-000000000002');
insert into platform.notification_destinations(id,notification_event_id,destination_kind,destination)
values('a0000000-0000-4000-8000-000000000004','a0000000-0000-4000-8000-000000000003','phone','201000000000');
insert into platform.communication_intents(event_id,notification_event_id,destination_id,source_aggregate_type,source_aggregate_id,source_revision,dependency_fingerprint,operation_identity,normalized_destination,intended_channel,message_purpose,draft_render_data,review_state)
values('a0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000004','event_invitation','a0000000-0000-4000-8000-000000000002',1,repeat('a',64),'retry-fixture','201000000000','whatsapp','invitation.manual','{}','ready');
update platform.communication_intents set dependency_fingerprint=platform_private.communication_source_snapshot(source_aggregate_type,source_aggregate_id)->>'fingerprint';
insert into platform.notification_channel_deliveries(id,notification_event_id,destination_id,channel)
values('a0000000-0000-4000-8000-000000000005','a0000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000004','whatsapp');

do $$declare claimed jsonb;marked jsonb;n integer;delivery uuid:='a0000000-0000-4000-8000-000000000005';operation uuid:=gen_random_uuid();before_count integer;
begin
 begin
  perform platform.execute_device_operation('a0000000-0000-4000-8000-000000000001',gen_random_uuid(),decode(repeat('00',32),'hex'),'reservations','retry_communication_delivery',jsonb_build_object('p_delivery_id',delivery,'p_expected_cycle',1,'p_operation_id',operation));
  raise exception 'invalid device session accepted';
 exception when insufficient_privilege then
  perform pg_temp.check_true(sqlerrm='DEVICE_SESSION_INVALID','real dispatcher validates session before retry');
 end;
 perform pg_temp.check_true(platform_private.whatsapp_retry_delay('131049: marketing limit',1)=interval '24 hours','Meta cooldown');
 perform pg_temp.check_true(platform_private.whatsapp_retry_delay('131049',2)=interval '48 hours','Meta progressive cooldown');
 perform pg_temp.check_true(platform_private.whatsapp_retry_delay('132018: format',1) is null,'permanent format failure');
 perform pg_temp.check_true(platform_private.whatsapp_retry_delay('131050',1) is null,'opt out never retries');
 perform pg_temp.check_true(platform_private.whatsapp_retry_delay('unknown',1) is null,'unknown fail closed');
 perform pg_temp.check_true(platform_private.whatsapp_retry_delay('130472: marketing experiment',1) is null,'Meta marketing experiment rejection never schedules automatic retry');
 perform pg_temp.check_true(platform_private.communication_delivery_retry_eligible(jsonb_populate_record(null::platform.notification_channel_deliveries,jsonb_build_object('id',delivery,'channel','whatsapp','status','failed','attempt_count',1,'retry_cycle',1,'next_attempt_at',null,'lease_expires_at',null,'last_error_code','130472: marketing experiment','last_attempt_at',statement_timestamp()-interval '1 minute'))),'130472 is eligible only for an explicit reviewed manual retry');
 update platform.notification_channel_deliveries set status='failed',attempt_count=1,retry_cycle=1,next_attempt_at=null,last_error_code='130472: marketing experiment',last_attempt_at=statement_timestamp() where id=delivery;
 perform pg_temp.check_true(platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')='[]','130472 never enters automatic external claim');
 update platform.notification_channel_deliveries set status='pending',attempt_count=0,retry_cycle=1,next_attempt_at=null,last_error_code=null,last_attempt_at=null where id=delivery;
 perform pg_temp.check_true(not platform_private.communication_delivery_retry_eligible(jsonb_populate_record(null::platform.notification_channel_deliveries,jsonb_build_object('id',delivery,'channel','whatsapp','status','failed','attempt_count',5,'retry_cycle',1,'next_attempt_at',null,'lease_expires_at',null,'last_error_code','132018: format','last_attempt_at',statement_timestamp()-interval '30 days'))),'permanent template rejection cannot be retried manually');
 perform pg_temp.check_true(not platform_private.communication_delivery_retry_eligible(jsonb_populate_record(null::platform.notification_channel_deliveries,jsonb_build_object('id',delivery,'channel','whatsapp','status','failed','attempt_count',5,'retry_cycle',1,'next_attempt_at',null,'lease_expires_at',null,'last_error_code','131026: undeliverable','last_attempt_at',statement_timestamp()-interval '30 days'))),'permanent recipient rejection cannot be retried manually');
 perform pg_temp.check_true(not platform_private.communication_delivery_retry_eligible(jsonb_populate_record(null::platform.notification_channel_deliveries,jsonb_build_object('id',delivery,'channel','whatsapp','status','failed','attempt_count',5,'retry_cycle',1,'next_attempt_at',null,'lease_expires_at',null,'last_error_code','unknown provider error','last_attempt_at',statement_timestamp()-interval '30 days'))),'unknown provider rejection fails closed for manual retry');
 perform pg_temp.check_true(platform_private.whatsapp_retry_delay('4003: Message Sending failed as template did not match',1) is null,'Gupshup 4003 never schedules automatic retry');
 perform pg_temp.check_true(platform_private.communication_delivery_retry_eligible(jsonb_populate_record(null::platform.notification_channel_deliveries,jsonb_build_object('id',delivery,'channel','whatsapp','status','failed','attempt_count',1,'retry_cycle',1,'next_attempt_at',null,'lease_expires_at',null,'last_error_code','4003: Message Sending failed as template did not match','last_attempt_at',statement_timestamp()-interval '1 minute'))),'reviewed Gupshup 4003 remains manually retryable after configuration correction');
 perform pg_temp.check_true(platform_private.communication_delivery_retry_eligible(jsonb_populate_record(null::platform.notification_channel_deliveries,jsonb_build_object('id',delivery,'channel','whatsapp','status','failed','attempt_count',5,'retry_cycle',1,'next_attempt_at',null,'lease_expires_at',null,'last_error_code','131000: temporary provider failure','last_attempt_at',statement_timestamp()-interval '30 days'))),'known transient provider rejection remains manually retryable after review');

 for n in 1..5 loop
  claimed:=platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')->0;
  perform pg_temp.check_true(claimed->>'deliveryId'=delivery::text,'eligible claim');
  perform pg_temp.check_true((select attempt_count=n and status='submission_uncertain' from platform.notification_channel_deliveries where id=delivery),'count at claim');
  perform pg_temp.check_true(platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')='[]','no uncertain or concurrent resubmission');
  perform set_config('test.retry_authorized','yes',true);
  begin
   perform platform_private.retry_communication_delivery(gen_random_uuid(),delivery,1,gen_random_uuid());
   raise exception 'uncertain delivery manually retried';
  exception when invalid_parameter_value then null;end;
  perform set_config('test.retry_authorized','no',true);
  marked:=platform.notification_gateway('mark_external',jsonb_build_object('deliveryId',delivery,'leaseToken',claimed->>'leaseToken','status','failed','errorCode','131000','providerMessageId',''));
  perform platform.notification_gateway('mark_external',jsonb_build_object('deliveryId',delivery,'leaseToken',claimed->>'leaseToken','status','failed','errorCode','131000','providerMessageId',''));
  perform pg_temp.check_true((select attempt_count=n from platform.notification_channel_deliveries where id=delivery),'mark idempotency');
  perform pg_temp.check_true((select case when n<5 then next_attempt_at=statement_timestamp()+make_interval(secs=>30*power(2,n-1)) else next_attempt_at is null end from platform.notification_channel_deliveries where id=delivery),'backoff and exhausted cycle');
  if n<5 then update platform.notification_channel_deliveries set next_attempt_at=statement_timestamp()-interval '1 second' where id=delivery;end if;
 end loop;
 perform pg_temp.check_true(platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')='[]','five attempt limit');
 select count(*) into before_count from platform.notification_delivery_provider_receipts where delivery_id=delivery;
 perform pg_temp.check_true(before_count=10,'every attempt and submission journalled');
 perform pg_temp.check_true(platform_private.communication_delivery_retry_eligible((select d from platform.notification_channel_deliveries d where d.id=delivery)),'actual failed row eligible after five attempts');
 perform pg_temp.check_true((select d.retry_cycle=1 and i.review_state='ready' from platform.notification_channel_deliveries d join platform.communication_intents i on i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id and i.intended_channel=d.channel where d.id=delivery),'manual retry cycle/review state matches');

 begin
  perform platform_private.retry_communication_delivery(gen_random_uuid(),delivery,1,operation);
  raise exception 'unauthorized accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('test.retry_authorized','yes',true);
 marked:=platform_private.retry_communication_delivery(gen_random_uuid(),delivery,1,operation);
 perform pg_temp.check_true(marked->>'retryCycle'='2','new cycle');
 marked:=platform_private.retry_communication_delivery(gen_random_uuid(),delivery,1,operation);
 perform pg_temp.check_true(marked->>'replayed'='true','manual idempotency');
 begin
  perform platform_private.retry_communication_delivery(gen_random_uuid(),delivery,1,gen_random_uuid());
  raise exception 'second manual retry accepted';
 exception when invalid_parameter_value then null;end;
 perform pg_temp.check_true((select count(*)=before_count+1 from platform.notification_delivery_provider_receipts where delivery_id=delivery),'history preserved');
 claimed:=platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')->0;
 perform pg_temp.check_true((select attempt_type='manual' from platform.notification_delivery_provider_receipts where delivery_id=delivery and retry_cycle=2 and record_kind='attempt'),'manual first attempt classification');
 perform platform.notification_gateway('mark_external',jsonb_build_object('deliveryId',delivery,'leaseToken',claimed->>'leaseToken','status','sent','errorCode','','providerMessageId','fixture-provider-1'));
 perform pg_temp.check_true((select status='sent' and delivered_at is null from platform.notification_channel_deliveries where id=delivery),'acceptance is not delivery');
 perform platform.notification_gateway('record_provider_receipt','{"providerMessageId":"fixture-provider-1","providerStatus":"failed","providerTimestamp":"","errorCode":"131000","payloadFingerprint":"failure-1"}');
 perform pg_temp.check_true((select status='failed' and next_attempt_at is not null and attempt_count=1 from platform.notification_channel_deliveries where id=delivery),'asynchronous failure schedules without double counting');
 update platform.notification_channel_deliveries set next_attempt_at=statement_timestamp()-interval '1 second' where id=delivery;
 claimed:=platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')->0;
 perform platform.notification_gateway('mark_external',jsonb_build_object('deliveryId',delivery,'leaseToken',claimed->>'leaseToken','status','sent','errorCode','','providerMessageId','fixture-provider-2'));
 perform platform.notification_gateway('record_provider_receipt','{"providerMessageId":"fixture-provider-1","providerStatus":"failed","providerTimestamp":"","errorCode":"131049","payloadFingerprint":"late-failure-1"}');
 perform pg_temp.check_true((select status='sent' and provider_message_id='fixture-provider-2' from platform.notification_channel_deliveries where id=delivery),'old provider id remains mapped without downgrading newer attempt');
 perform platform.notification_gateway('record_provider_receipt','{"providerMessageId":"fixture-provider-2","providerStatus":"read","providerTimestamp":"","errorCode":"","payloadFingerprint":"read-2"}');
 perform platform.notification_gateway('record_provider_receipt','{"providerMessageId":"fixture-provider-2","providerStatus":"failed","providerTimestamp":"","errorCode":"131000","payloadFingerprint":"late-failure-2"}');
 perform pg_temp.check_true((select status='read' and delivered_at is not null and read_at is not null and next_attempt_at is null from platform.notification_channel_deliveries where id=delivery),'read survives late failure');
 perform pg_temp.check_true(platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')='[]','success never reclaimed');
 begin
  perform platform_private.retry_communication_delivery(gen_random_uuid(),delivery,2,gen_random_uuid());
  raise exception 'successful retry accepted';
 exception when invalid_parameter_value then null;end;
 perform pg_temp.check_true(not has_function_privilege('authenticated','platform_private.retry_communication_delivery(uuid,uuid,integer,uuid)','execute'),'no direct retry privilege');
 perform pg_temp.check_true(not has_table_privilege('authenticated','platform.notification_delivery_provider_receipts','select'),'history is protected');
 marked:=platform_private.list_communication_intents(gen_random_uuid(),'a0000000-0000-4000-8000-000000000002',null)->'intents'->0;
 perform pg_temp.check_true(marked->>'deliveryId'=delivery::text and marked->>'retryCycle'='2','review projection uses the same delivery and retry cycle');
 perform pg_temp.check_true(marked->>'canRetry'='false' and jsonb_array_length(marked->'deliveryHistory')>10,'complete history and terminal eligibility reach the UI contract');
 raise notice 'PASS: bounded retries, sync/async outcomes, history, manual cycles, idempotency and protected grants';
end $$;
rollback;
