begin;

-- Do not change attempt accounting underneath an already claimed dispatch.
lock table platform.notification_channel_deliveries in access exclusive mode;
do $$begin
 if exists(select 1 from platform.notification_channel_deliveries where channel='whatsapp'
  and (status='submission_uncertain' or lease_expires_at>statement_timestamp())) then
  raise exception 'WHATSAPP_ACTIVE_SUBMISSION_REQUIRES_RECONCILIATION';
 end if;
end $$;

-- Extend the existing provider journal; no second queue or delivery identity.
-- Old receipts remain explicitly unnumbered: missing historical attempts cannot
-- be reconstructed honestly from the aggregate attempt_count.
alter table platform.notification_channel_deliveries
  add column retry_cycle integer not null default 1 check(retry_cycle>0);
alter table platform.notification_delivery_provider_receipts
  alter column provider_message_id drop not null,
  add column record_kind text not null default 'webhook' check(record_kind in('webhook','attempt','submission','manual_retry')),
  add column retry_cycle integer check(retry_cycle>0),
  add column attempt_number integer check(attempt_number between 0 and 5),
  add column attempt_type text check(attempt_type in('automatic','manual')),
  add column lease_token uuid,
  add column operation_id uuid,
  add column actor_user_id uuid,
  add column provider_response jsonb;
alter table platform.notification_delivery_provider_receipts drop constraint notification_delivery_provider_receipts_provider_status_check;
alter table platform.notification_delivery_provider_receipts add constraint notification_delivery_provider_receipts_provider_status_check
  check(provider_status in('pending','submission_uncertain','sent','delivered','read','failed'));
create unique index notification_receipt_operation_identity on platform.notification_delivery_provider_receipts(operation_id) where operation_id is not null;
create unique index notification_receipt_attempt_identity on platform.notification_delivery_provider_receipts(delivery_id,retry_cycle,attempt_number,record_kind) where record_kind in('attempt','submission');
create index notification_receipt_history on platform.notification_delivery_provider_receipts(delivery_id,created_at,id);

-- Meta error-code documentation: 131049 requires at least 24 hours. Keep the
-- existing progressive backoff for documented transient errors; unknown errors
-- require review rather than guessing that resubmission is safe.
create function platform_private.whatsapp_retry_delay(p_error text,p_attempt integer)
returns interval language sql immutable set search_path='' as $$
 select case
 when substring(coalesce(p_error,'') from '^([0-9]+)')='131049'
   then interval '24 hours' * power(2,least(greatest(p_attempt-1,0),4))
 when substring(coalesce(p_error,'') from '^([0-9]+)') in('2','4','429','80007','130429','131000','131016','131056','131057','133004')
   then make_interval(secs=>least(1800,30*power(2,least(greatest(p_attempt-1,0),6))))
 else null end
$$;
revoke all on function platform_private.whatsapp_retry_delay(text,integer) from public,anon,authenticated,service_role;

-- Only the existing webhook trigger reconciles provider milestones. Old-attempt
-- failures cannot downgrade a newer attempt; delivery/read evidence always wins.
create or replace function platform_private.reconcile_notification_provider_receipt()
returns trigger language plpgsql security definer set search_path='' as $$
declare d platform.notification_channel_deliveries%rowtype;v_time timestamptz;v_delay interval;
begin
 if new.record_kind<>'webhook' then return new;end if;
 select * into d from platform.notification_channel_deliveries where id=new.delivery_id for update;
 if d.channel<>'whatsapp' or d.status in('cancelled','expired') then return new;end if;
 v_time:=coalesce(new.provider_timestamp,new.created_at);
 if new.provider_status in('delivered','read') then
  update platform.notification_channel_deliveries set
   status=case when d.status='read' or new.provider_status='read' then 'read' else 'delivered' end,
   sent_at=coalesce(sent_at,v_time),delivered_at=coalesce(delivered_at,v_time),
   read_at=case when new.provider_status='read' then coalesce(read_at,v_time) else read_at end,
   last_error_code=null,next_attempt_at=null
  where id=d.id;
 elsif d.status not in('delivered','read') and new.provider_message_id=d.provider_message_id
   and (new.retry_cycle is null or (new.retry_cycle=d.retry_cycle and new.attempt_number=d.attempt_count)) then
  if new.provider_status='failed' then
   v_delay:=platform_private.whatsapp_retry_delay(new.error_code,d.attempt_count);
   update platform.notification_channel_deliveries set status='failed',
    last_error_code=coalesce(new.error_code,'WHATSAPP_PROVIDER_FAILED'),
    next_attempt_at=case when d.attempt_count<5 and v_delay is not null
      then coalesce(d.next_attempt_at,greatest(v_time,statement_timestamp())+v_delay) else null end
   where id=d.id;
  elsif new.provider_status='sent' and d.status in('sent','submission_uncertain') then
   update platform.notification_channel_deliveries set status='sent',sent_at=coalesce(sent_at,v_time),next_attempt_at=null where id=d.id;
  end if;
 end if;
 return new;
end $$;
revoke all on function platform_private.reconcile_notification_provider_receipt() from public,anon,authenticated,service_role;

-- Keep the public gateway and its service-role boundary. Replace only its
-- external branches, and restore the original Web Push policy accidentally
-- changed by deployed migration 20261203125134.
do $patch$
declare d text;start_pos integer;end_pos integer;push_part text;external_part text;
begin
 d:=pg_get_functiondef('platform.notification_gateway(text,jsonb)'::regprocedure);
 if position('<<gateway>>' in d)=0 then d:=replace(d,'declare result jsonb;','<<gateway>> declare result jsonb;');end if;
 start_pos:=position($m$ elsif p_operation='claim_external' then$m$ in d);
 end_pos:=position($m$ else raise exception 'PLATFORM_NOTIFICATION_OPERATION_NOT_ALLOWED'$m$ in d);
 if start_pos=0 or end_pos<=start_pos then raise exception 'WHATSAPP_GATEWAY_BOUNDARIES_CHANGED';end if;
 push_part:=substring(d from 1 for start_pos-1);
 push_part:=replace(push_part,$old$and d.attempt_count<5
      and((d.status='pending' and d.next_attempt_at is null)
        or(d.status='failed' and d.next_attempt_at is not null and d.next_attempt_at<=statement_timestamp()))$old$,
 $new$and d.status in('pending','failed') and d.attempt_count<5
      and(d.next_attempt_at is null or d.next_attempt_at<=statement_timestamp())$new$);
 push_part:=replace(push_part,$old$when status_value='failed' and left(coalesce(p_args->>'errorCode',''),6) not in('131049','131050','131026','132018') then$old$,$new$when status_value='failed' then$new$);
 external_part:=$external$
 elsif p_operation='claim_external' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['channel','limit','messagePurposes']);
  if p_args->>'channel'<>'whatsapp' then raise exception 'PLATFORM_NOTIFICATION_EXTERNAL_CHANNEL_INVALID' using errcode='22023';end if;
  if jsonb_typeof(p_args->'messagePurposes')<>'array' or jsonb_array_length(p_args->'messagePurposes')=0 then raise exception 'PLATFORM_NOTIFICATION_EXTERNAL_PURPOSES_REQUIRED' using errcode='22023';end if;
  lease:=extensions.gen_random_uuid();
  with candidates as(
   select d.id from platform.notification_channel_deliveries d
   join platform.notification_destinations nd on nd.id=d.destination_id
   where d.channel='whatsapp' and nd.destination_kind='phone' and d.attempt_count<5
    and ((d.status='pending' and d.next_attempt_at is null) or (d.status='failed' and d.next_attempt_at<=statement_timestamp()))
    and (d.lease_expires_at is null or d.lease_expires_at<=statement_timestamp())
    and exists(select 1 from platform.communication_intents i where i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id
     and i.intended_channel=d.channel and i.review_state='ready' and i.message_purpose in(select jsonb_array_elements_text(p_args->'messagePurposes')))
   order by d.created_at,d.id for update of d skip locked limit least(greatest((p_args->>'limit')::int,1),100)
  ),claimed as(
   update platform.notification_channel_deliveries d set lease_token=lease,lease_expires_at=statement_timestamp()+interval '2 minutes',
    status='submission_uncertain',next_attempt_at=null,attempt_count=d.attempt_count+1,last_attempt_at=statement_timestamp(),provider_message_id=null
   from candidates c where d.id=c.id returning d.*
  ),journal as(
   insert into platform.notification_delivery_provider_receipts(delivery_id,provider_status,payload_fingerprint,record_kind,retry_cycle,attempt_number,attempt_type,lease_token)
   select id,'submission_uncertain',lease_token::text,'attempt',retry_cycle,attempt_count,
    case when retry_cycle>1 and attempt_count=1 then 'manual' else 'automatic' end,lease_token from claimed returning id
  )
  select coalesce(jsonb_agg(jsonb_build_object('deliveryId',d.id,'leaseToken',d.lease_token,'notificationEventId',d.notification_event_id,
   'destination',i.normalized_destination,'messagePurpose',i.message_purpose,'draftRenderData',i.draft_render_data,'reviewRevision',i.review_revision) order by d.created_at,d.id),'[]'::jsonb)
  into result from claimed d join lateral(select i.* from platform.communication_intents i
   where i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id and i.intended_channel=d.channel and i.review_state='ready'
    and i.message_purpose in(select jsonb_array_elements_text(p_args->'messagePurposes'))
   order by i.created_at desc,i.id limit 1) i on true;
  return result;
 elsif p_operation='mark_external' then
  perform platform_private.require_exact_jsonb_keys(p_args-'providerResponse',array['deliveryId','leaseToken','status','errorCode','providerMessageId']);
  delivery_id:=(p_args->>'deliveryId')::uuid;lease:=(p_args->>'leaseToken')::uuid;status_value:=p_args->>'status';provider_id:=nullif(btrim(p_args->>'providerMessageId'),'');
  if status_value not in('sent','failed','submission_uncertain') then raise exception 'PLATFORM_NOTIFICATION_DELIVERY_STATUS_INVALID' using errcode='22023';end if;
  if status_value='sent' and provider_id is null then raise exception 'PLATFORM_NOTIFICATION_PROVIDER_MESSAGE_ID_REQUIRED' using errcode='22023';end if;
  perform 1 from platform.notification_channel_deliveries where id=delivery_id and channel='whatsapp' and lease_token=lease for update;
  if not found then
   if exists(select 1 from platform.notification_delivery_provider_receipts r where r.delivery_id=gateway.delivery_id and r.lease_token=lease and r.record_kind='submission'
    and r.provider_status=status_value and r.provider_message_id is not distinct from provider_id and r.error_code is not distinct from nullif(p_args->>'errorCode','')) then
    return jsonb_build_object('deliveryId',delivery_id,'status',status_value,'providerMessageId',provider_id,'replayed',true);
   end if;
   raise exception 'PLATFORM_NOTIFICATION_DELIVERY_LEASE_INVALID' using errcode='42501';
  end if;
  -- A late response from the same lease may resolve uncertainty. Expiration does
  -- not authorize another send, so it must not discard a genuine provider ID.
  insert into platform.notification_delivery_provider_receipts(delivery_id,provider_message_id,provider_status,error_code,payload_fingerprint,record_kind,retry_cycle,attempt_number,attempt_type,lease_token,provider_response)
  select d.id,provider_id,status_value,nullif(p_args->>'errorCode',''),lease::text,'submission',d.retry_cycle,d.attempt_count,
   case when d.retry_cycle>1 and d.attempt_count=1 then 'manual' else 'automatic' end,lease,
   jsonb_build_object('status',status_value,'providerMessageId',provider_id,'error',nullif(p_args->>'errorCode',''),'httpStatus',p_args->'providerResponse'->'httpStatus','description',left(p_args->'providerResponse'->>'description',1000))
  from platform.notification_channel_deliveries d where d.id=delivery_id;
  update platform.notification_channel_deliveries set status=case when status in('delivered','read','cancelled','expired') then status else status_value end,
   last_error_code=case when status in('delivered','read') then last_error_code else nullif(p_args->>'errorCode','') end,
   provider_message_id=coalesce(provider_id,provider_message_id),
   next_attempt_at=case when status not in('delivered','read','cancelled','expired') and status_value='failed' and attempt_count<5
    then statement_timestamp()+platform_private.whatsapp_retry_delay(p_args->>'errorCode',attempt_count) else null end,
   lease_token=null,lease_expires_at=null
  where id=delivery_id;
  return jsonb_build_object('deliveryId',delivery_id,'status',status_value,'providerMessageId',provider_id);
 elsif p_operation='record_provider_receipt' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['providerMessageId','providerStatus','providerTimestamp','errorCode','payloadFingerprint']);
  provider_id:=nullif(btrim(p_args->>'providerMessageId'),'');status_value:=p_args->>'providerStatus';
  if provider_id is null or status_value not in('sent','delivered','read','failed') or nullif(btrim(p_args->>'payloadFingerprint'),'') is null then
   raise exception 'PLATFORM_NOTIFICATION_PROVIDER_RECEIPT_INVALID' using errcode='22023';end if;
  select d.id into delivery_id from platform.notification_channel_deliveries d where d.channel='whatsapp'
   and (d.provider_message_id=provider_id or exists(select 1 from platform.notification_delivery_provider_receipts r where r.delivery_id=d.id and r.provider_message_id=provider_id))
   order by d.id limit 1 for update;
  if delivery_id is null then raise exception 'PLATFORM_NOTIFICATION_PROVIDER_MESSAGE_NOT_FOUND' using errcode='P0002';end if;
  insert into platform.notification_delivery_provider_receipts(delivery_id,provider_message_id,provider_status,provider_timestamp,error_code,payload_fingerprint,retry_cycle,attempt_number,attempt_type)
  select gateway.delivery_id,provider_id,status_value,nullif(p_args->>'providerTimestamp','')::timestamptz,nullif(p_args->>'errorCode',''),p_args->>'payloadFingerprint',r.retry_cycle,r.attempt_number,r.attempt_type
  from (select 1) anchor left join lateral(select r.retry_cycle,r.attempt_number,r.attempt_type from platform.notification_delivery_provider_receipts r
   where r.delivery_id=gateway.delivery_id and r.provider_message_id=provider_id and r.record_kind='submission' order by r.created_at desc limit 1) r on true
  on conflict(provider_message_id,provider_status,payload_fingerprint) do nothing;
  return jsonb_build_object('deliveryId',delivery_id,'providerMessageId',provider_id,'providerStatus',status_value);
$external$;
 execute push_part||external_part||substring(d from end_pos);
end $patch$;

create function platform_private.communication_delivery_retry_eligible(d platform.notification_channel_deliveries)
returns boolean language sql stable set search_path='' as $$
 select coalesce(d.channel='whatsapp' and d.status='failed' and d.next_attempt_at is null
  and (d.lease_expires_at is null or d.lease_expires_at<=statement_timestamp())
  and left(coalesce(d.last_error_code,''),6) not in('131050','130403','130472')
  and (left(coalesce(d.last_error_code,''),6)<>'131049' or statement_timestamp()>=greatest(d.last_attempt_at,
   (select max(greatest(r.created_at,r.provider_timestamp)) from platform.notification_delivery_provider_receipts r
    where r.delivery_id=d.id and r.provider_status='failed' and (r.retry_cycle=d.retry_cycle or r.retry_cycle is null)))
   +platform_private.whatsapp_retry_delay(d.last_error_code,d.attempt_count)),false)
$$;
revoke all on function platform_private.communication_delivery_retry_eligible(platform.notification_channel_deliveries) from public,anon,authenticated,service_role;

create function platform_private.retry_communication_delivery(p_device_id uuid,p_delivery_id uuid,p_expected_cycle integer,p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d platform.notification_channel_deliveries%rowtype;i platform.communication_intents%rowtype;context jsonb;previous platform.notification_delivery_provider_receipts%rowtype;
begin
 if p_operation_id is null or p_expected_cycle is null then raise exception 'COMMUNICATION_RETRY_ARGUMENT_INVALID' using errcode='22023';end if;
 select ci.* into i from platform.communication_intents ci join platform.notification_channel_deliveries cd
  on cd.notification_event_id=ci.notification_event_id and cd.destination_id=ci.destination_id and cd.channel=ci.intended_channel
  where cd.id=p_delivery_id order by ci.created_at desc,ci.id limit 1;
 if i.id is null then raise exception 'COMMUNICATION_DELIVERY_NOT_FOUND' using errcode='P0002';end if;
 context:=reservations_private.resolve_event_scope(p_device_id,i.event_id,'reservations.communication.send');
 perform 1 from platform.communication_intents where id=i.id for update;
 select * into d from platform.notification_channel_deliveries where id=p_delivery_id for update;
 select * into previous from platform.notification_delivery_provider_receipts where operation_id=p_operation_id;
 if found then
  if previous.delivery_id<>d.id or previous.actor_user_id is distinct from (context->>'actorUserId')::uuid or previous.retry_cycle<>p_expected_cycle+1 then
   raise exception 'COMMUNICATION_RETRY_IDEMPOTENCY_CONFLICT' using errcode='22023';end if;
  return jsonb_build_object('deliveryId',d.id,'retryCycle',previous.retry_cycle,'replayed',true,'status',d.status);
 end if;
 if not platform_private.communication_delivery_retry_eligible(d) or d.retry_cycle<>p_expected_cycle
  or (select review_state from platform.communication_intents where id=i.id)<>'ready' then
  raise exception 'COMMUNICATION_DELIVERY_RETRY_INELIGIBLE' using errcode='22023';end if;
 insert into platform.notification_delivery_provider_receipts(delivery_id,provider_status,payload_fingerprint,record_kind,retry_cycle,attempt_number,attempt_type,operation_id,actor_user_id)
 values(d.id,'pending',p_operation_id::text,'manual_retry',d.retry_cycle+1,0,'manual',p_operation_id,(context->>'actorUserId')::uuid);
 update platform.notification_channel_deliveries set status='pending',retry_cycle=retry_cycle+1,attempt_count=0,
  next_attempt_at=null,lease_token=null,lease_expires_at=null,provider_message_id=null,last_error_code=null,sent_at=null
 where id=d.id;
 return jsonb_build_object('deliveryId',d.id,'retryCycle',d.retry_cycle+1,'status','pending','replayed',false);
end $$;
revoke all on function platform_private.retry_communication_delivery(uuid,uuid,integer,uuid) from public,anon,authenticated,service_role;

do $route$
declare d text;anchor text:=E'    when \'list_communication_intents\' then';
begin
 d:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);
 if position(anchor in d)=0 then raise exception 'COMMUNICATION_RETRY_DISPATCH_ANCHOR_MISSING';end if;
 execute replace(d,anchor,E'    when \'retry_communication_delivery\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_delivery_id\',\'p_expected_cycle\',\'p_operation_id\']);\n      return platform_private.retry_communication_delivery(v_session.device_id,(p_args->>\'p_delivery_id\')::uuid,(p_args->>\'p_expected_cycle\')::integer,(p_args->>\'p_operation_id\')::uuid);\n'||anchor);
end $route$;

create function platform_private.communication_delivery_history(p_delivery_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',r.id,'kind',r.record_kind,'retryCycle',r.retry_cycle,'attemptNumber',r.attempt_number,'attemptType',r.attempt_type,
  'timestamp',r.created_at,'providerTimestamp',r.provider_timestamp,'status',r.provider_status,
  'providerMessageId',r.provider_message_id,'errorCode',r.error_code,'providerResponse',r.provider_response
 ) order by r.created_at,r.id),'[]'::jsonb)
 from platform.notification_delivery_provider_receipts r where r.delivery_id=p_delivery_id
$$;
revoke all on function platform_private.communication_delivery_history(uuid) from public,anon,authenticated,service_role;

do $projection$
declare d text;anchor text:=$a$'deliveryStatus',delivery.status,$a$;
begin
 d:=pg_get_functiondef('platform_private.list_communication_intents(uuid,uuid,text)'::regprocedure);
 if position(anchor in d)=0 or position('select d.status,d.attempt_count,d.sent_at,d.delivered_at,d.read_at,d.last_error_code' in d)=0 then
  raise exception 'COMMUNICATION_HISTORY_PROJECTION_CHANGED';end if;
 d:=replace(d,'select d.status,d.attempt_count,d.sent_at,d.delivered_at,d.read_at,d.last_error_code',
  'select d.*,platform_private.communication_delivery_retry_eligible(d) as retry_eligible');
 d:=replace(d,anchor,$a$'deliveryStatus',delivery.status,
    'deliveryId',delivery.id,'retryCycle',delivery.retry_cycle,'nextAttemptAt',delivery.next_attempt_at,
    'canRetry',coalesce(delivery.retry_eligible and i.review_state='ready',false),
    'deliveryHistory',platform_private.communication_delivery_history(delivery.id),$a$);
 execute d;
end $projection$;

commit;
