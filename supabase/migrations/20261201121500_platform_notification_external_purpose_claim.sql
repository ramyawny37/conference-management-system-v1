begin;\n\n-- Successor contract: external workers may claim only purposes with configured provider templates.\n
create table if not exists platform.notification_delivery_provider_receipts(
  id uuid primary key default extensions.gen_random_uuid(),
  delivery_id uuid not null references platform.notification_channel_deliveries(id) on delete cascade,
  provider_message_id text not null,
  provider_status text not null check(provider_status in('sent','delivered','read','failed')),
  provider_timestamp timestamptz,
  error_code text,
  payload_fingerprint text not null,
  created_at timestamptz not null default statement_timestamp(),
  unique(provider_message_id,provider_status,payload_fingerprint)
);
alter table platform.notification_delivery_provider_receipts enable row level security;
revoke all on platform.notification_delivery_provider_receipts from public,anon,authenticated;
grant select,insert on platform.notification_delivery_provider_receipts to service_role;

create or replace function platform.notification_gateway(p_operation text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare result jsonb;delivery_id uuid;status_value text;lease uuid;provider_id text;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'PLATFORM_NOTIFICATION_BACKEND_REQUIRED' using errcode='42501';end if;
 if p_operation='enqueue' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['eventType','moduleKey','resourceType','resourceId','scopeType','scopeId','title','body','targetUrl','dedupeKey']);
  return platform_private.enqueue_notification(p_args->>'eventType',p_args->>'moduleKey',p_args->>'resourceType',p_args->>'resourceId',p_args->>'scopeType',p_args->>'scopeId',p_args->>'title',p_args->>'body',p_args->>'targetUrl',p_args->>'dedupeKey');
 elsif p_operation='claim' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['limit']);lease:=extensions.gen_random_uuid();
  with candidates as(
    select d.id from platform.notification_channel_deliveries d
    join platform.notification_destinations nd on nd.id=d.destination_id
    left join platform.notification_push_subscriptions ps on ps.id=nd.push_subscription_id
    left join platform.notification_applicant_push_subscriptions aps on aps.id=nd.applicant_push_subscription_id
    join platform.notification_events e on e.id=d.notification_event_id
    where d.channel='web_push' and d.status in('pending','failed') and d.attempt_count<5
      and(d.next_attempt_at is null or d.next_attempt_at<=statement_timestamp())
      and(d.lease_expires_at is null or d.lease_expires_at<=statement_timestamp())
      and((nd.destination_kind='push_subscription' and ps.active and platform_private.notification_subscription_is_authorized(ps.id,e.module_key,e.scope_type,e.scope_id))
       or(nd.destination_kind='applicant_push_subscription' and aps.active and aps.request_id::text=e.resource_id and e.event_type='public_registration.decision'))
    order by d.notification_event_id,d.id for update of d skip locked limit least(greatest((p_args->>'limit')::int,1),100)
  ),claimed as(
    update platform.notification_channel_deliveries d set lease_token=lease,lease_expires_at=statement_timestamp()+interval '2 minutes'
    from candidates c where d.id=c.id returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('deliveryId',d.id,'leaseToken',d.lease_token,'notificationEventId',e.id,'audience',case when nd.destination_kind='applicant_push_subscription' then 'applicant' else 'platform' end,'endpoint',coalesce(ps.endpoint,aps.endpoint),'p256dh',coalesce(ps.p256dh,aps.p256dh),'auth',coalesce(ps.auth_secret,aps.auth_secret),'title',e.title,'body',e.body,'targetUrl',e.target_url,'eventType',e.event_type) order by e.created_at,d.id),'[]'::jsonb)
  into result from claimed d
  join platform.notification_destinations nd on nd.id=d.destination_id
  left join platform.notification_push_subscriptions ps on ps.id=nd.push_subscription_id
  left join platform.notification_applicant_push_subscriptions aps on aps.id=nd.applicant_push_subscription_id
  join platform.notification_events e on e.id=d.notification_event_id;
  return result;
 elsif p_operation='mark' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['deliveryId','leaseToken','status','errorCode']);
  delivery_id:=(p_args->>'deliveryId')::uuid;lease:=(p_args->>'leaseToken')::uuid;status_value:=p_args->>'status';
  if status_value not in('sent','failed','expired') then raise exception 'PLATFORM_NOTIFICATION_DELIVERY_STATUS_INVALID' using errcode='22023';end if;
  update platform.notification_channel_deliveries set status=status_value,attempt_count=attempt_count+1,last_attempt_at=statement_timestamp(),
    last_error_code=nullif(p_args->>'errorCode',''),delivered_at=case when status_value='sent' then statement_timestamp() else delivered_at end,
    next_attempt_at=case when status_value='failed' then statement_timestamp()+make_interval(secs=>least(1800,30*(2^least(attempt_count,6)))) else null end,
    lease_token=null,lease_expires_at=null
  where id=delivery_id and channel='web_push' and lease_token=lease and lease_expires_at>statement_timestamp();
  if not found then raise exception 'PLATFORM_NOTIFICATION_DELIVERY_LEASE_INVALID' using errcode='42501';end if;
  if status_value='expired' then
    update platform.notification_push_subscriptions s set active=false,updated_at=statement_timestamp()
      from platform.notification_channel_deliveries d join platform.notification_destinations nd on nd.id=d.destination_id
      where d.id=delivery_id and nd.push_subscription_id=s.id;
    update platform.notification_applicant_push_subscriptions s set active=false,updated_at=statement_timestamp()
      from platform.notification_channel_deliveries d join platform.notification_destinations nd on nd.id=d.destination_id
      where d.id=delivery_id and nd.applicant_push_subscription_id=s.id;
  end if;
  return jsonb_build_object('deliveryId',delivery_id,'status',status_value);
 elsif p_operation='claim_external' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['channel','limit','messagePurposes']);
  if p_args->>'channel'<>'whatsapp' then raise exception 'PLATFORM_NOTIFICATION_EXTERNAL_CHANNEL_INVALID' using errcode='22023';end if;\n  if jsonb_typeof(p_args->'messagePurposes')<>'array' or jsonb_array_length(p_args->'messagePurposes')=0 then raise exception 'PLATFORM_NOTIFICATION_EXTERNAL_PURPOSES_REQUIRED' using errcode='22023';end if;
  lease:=extensions.gen_random_uuid();
  with candidates as(
    select d.id from platform.notification_channel_deliveries d
    join platform.notification_destinations nd on nd.id=d.destination_id
    join platform.communication_intents i on i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id and i.intended_channel=d.channel
    where d.channel=p_args->>'channel' and nd.destination_kind='phone' and i.review_state='ready'\n      and i.message_purpose in(select jsonb_array_elements_text(p_args->'messagePurposes'))
      and d.status in('pending','failed') and d.attempt_count<5
      and(d.next_attempt_at is null or d.next_attempt_at<=statement_timestamp())
      and(d.lease_expires_at is null or d.lease_expires_at<=statement_timestamp())
    order by d.created_at,d.id for update of d skip locked limit least(greatest((p_args->>'limit')::int,1),100)
  ),claimed as(
    update platform.notification_channel_deliveries d set lease_token=lease,lease_expires_at=statement_timestamp()+interval '2 minutes'
    from candidates c where d.id=c.id returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'deliveryId',d.id,'leaseToken',d.lease_token,'notificationEventId',d.notification_event_id,
    'destination',i.normalized_destination,'messagePurpose',i.message_purpose,'draftRenderData',i.draft_render_data,
    'reviewRevision',i.review_revision
  ) order by d.created_at,d.id),'[]'::jsonb) into result
  from claimed d join platform.communication_intents i
    on i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id and i.intended_channel=d.channel and i.review_state='ready';
  return result;
 elsif p_operation='mark_external' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['deliveryId','leaseToken','status','errorCode','providerMessageId']);
  delivery_id:=(p_args->>'deliveryId')::uuid;lease:=(p_args->>'leaseToken')::uuid;status_value:=p_args->>'status';provider_id:=nullif(btrim(p_args->>'providerMessageId'),'');
  if status_value not in('sent','failed') then raise exception 'PLATFORM_NOTIFICATION_DELIVERY_STATUS_INVALID' using errcode='22023';end if;
  if status_value='sent' and provider_id is null then raise exception 'PLATFORM_NOTIFICATION_PROVIDER_MESSAGE_ID_REQUIRED' using errcode='22023';end if;
  update platform.notification_channel_deliveries set status=status_value,attempt_count=attempt_count+1,last_attempt_at=statement_timestamp(),
    last_error_code=nullif(p_args->>'errorCode',''),provider_message_id=case when status_value='sent' then provider_id else provider_message_id end,
    delivered_at=case when status_value='sent' then statement_timestamp() else delivered_at end,
    next_attempt_at=case when status_value='failed' then statement_timestamp()+make_interval(secs=>least(1800,30*(2^least(attempt_count,6)))) else null end,
    lease_token=null,lease_expires_at=null
  where id=delivery_id and channel='whatsapp' and lease_token=lease and lease_expires_at>statement_timestamp()
    and exists(select 1 from platform.communication_intents i where i.notification_event_id=notification_channel_deliveries.notification_event_id and i.destination_id=notification_channel_deliveries.destination_id and i.intended_channel='whatsapp' and i.review_state='ready');
  if not found then raise exception 'PLATFORM_NOTIFICATION_DELIVERY_LEASE_INVALID' using errcode='42501';end if;
  return jsonb_build_object('deliveryId',delivery_id,'status',status_value,'providerMessageId',provider_id);
 elsif p_operation='record_provider_receipt' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['providerMessageId','providerStatus','providerTimestamp','errorCode','payloadFingerprint']);
  provider_id:=nullif(btrim(p_args->>'providerMessageId'),'');status_value:=p_args->>'providerStatus';
  if provider_id is null or status_value not in('sent','delivered','read','failed') or nullif(btrim(p_args->>'payloadFingerprint'),'') is null then
    raise exception 'PLATFORM_NOTIFICATION_PROVIDER_RECEIPT_INVALID' using errcode='22023';
  end if;
  select id into delivery_id from platform.notification_channel_deliveries where channel='whatsapp' and provider_message_id=provider_id;
  if delivery_id is null then raise exception 'PLATFORM_NOTIFICATION_PROVIDER_MESSAGE_NOT_FOUND' using errcode='P0002';end if;
  insert into platform.notification_delivery_provider_receipts(delivery_id,provider_message_id,provider_status,provider_timestamp,error_code,payload_fingerprint)
  values(delivery_id,provider_id,status_value,nullif(p_args->>'providerTimestamp','')::timestamptz,nullif(p_args->>'errorCode',''),p_args->>'payloadFingerprint')
  on conflict(provider_message_id,provider_status,payload_fingerprint) do nothing;
  if status_value='failed' then update platform.notification_channel_deliveries set last_error_code=coalesce(nullif(p_args->>'errorCode',''),'WHATSAPP_PROVIDER_FAILED') where id=delivery_id;end if;
  return jsonb_build_object('deliveryId',delivery_id,'providerMessageId',provider_id,'providerStatus',status_value);
 else raise exception 'PLATFORM_NOTIFICATION_OPERATION_NOT_ALLOWED' using errcode='42501';end if;
end $function$;

revoke all on function platform.notification_gateway(text,jsonb) from public,anon,authenticated;
grant execute on function platform.notification_gateway(text,jsonb) to service_role;

do $verify$
begin
 if exists(select 1 from platform.notification_channel_deliveries d where d.channel in('whatsapp','sms','email') and d.status in('pending','failed') and not exists(
   select 1 from platform.communication_intents i where i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id and i.intended_channel=d.channel and i.review_state='ready'
 )) then raise exception 'UNREVIEWED_EXTERNAL_DELIVERY_PRESENT';end if;
end $verify$;

commit;
