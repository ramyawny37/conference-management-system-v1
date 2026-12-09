begin;

-- Event-scoped inboxes must never leak the global/unlinked queue into every event.
create or replace function platform_private.list_customer_conversations(p_device uuid,p_event uuid,p_query text,p_unread_only boolean,p_link_state text,p_window text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;rows jsonb;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;
 select coalesce(jsonb_agg(jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',c.linked_person_id,'customerName',pe.full_name,'eventId',c.event_id,'bookingId',c.booking_id,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'lastMessageAt',c.last_message_at,'lastMessage',lm.body,'unreadCount',(select count(*) from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz))) order by c.last_message_at desc),'[]') into rows
 from platform.customer_conversations c left join platform.people pe on pe.id=c.linked_person_id left join lateral(select m.body from platform.customer_conversation_messages m where m.conversation_id=c.id order by m.created_at desc,m.id desc limit 1)lm on true
 where c.event_id=(ctx->>'eventId')::uuid and and(nullif(btrim(p_query),'') is null or pe.full_name ilike '%'||p_query||'%' or c.normalized_destination like '%'||pg_catalog.regexp_replace(pg_catalog.translate(p_query,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'[^0-9]','','g')||'%') and(not p_unread_only or exists(select 1 from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz))) and(p_link_state is null or c.link_state=p_link_state) and(p_window is null or(p_window='open' and c.service_window_expires_at>statement_timestamp())or(p_window='closed' and coalesce(c.service_window_expires_at,'epoch'::timestamptz)<=statement_timestamp()));
 return jsonb_build_object('eventId',(ctx->>'eventId')::uuid,'conversations',rows);
end $function$;
revoke all on function platform_private.list_customer_conversations(uuid,uuid,text,boolean,text,text) from public,anon,authenticated,service_role;

create or replace function platform_private.get_customer_conversation(p_device uuid,p_event uuid,p_conversation uuid,p_mark_read boolean)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;c platform.customer_conversations%rowtype;messages jsonb;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;select * into c from platform.customer_conversations where id=p_conversation and event_id=(ctx->>'eventId')::uuid;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 if p_mark_read then insert into platform.customer_conversation_reads(conversation_id,user_id,last_read_at)values(c.id,uid,statement_timestamp())on conflict(conversation_id,user_id)do update set last_read_at=excluded.last_read_at;end if;
 select coalesce(jsonb_agg(jsonb_build_object('messageId',m.id,'direction',m.direction,'provider',m.provider,'messageType',m.message_type,'body',m.body,'deliveryStatus',m.delivery_status,'providerTimestamp',m.provider_timestamp,'createdAt',m.created_at)order by m.created_at,m.id),'[]')into messages from platform.customer_conversation_messages m where m.conversation_id=c.id;
 return jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',c.linked_person_id,'customerName',(select full_name from platform.people where id=c.linked_person_id),'eventId',c.event_id,'bookingId',c.booking_id,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'messages',messages);
end $function$;
revoke all on function platform_private.get_customer_conversation(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;

-- Persist provider billing classifications for outbound customer-service messages.
create or replace function platform.communication_provider_gateway(p_operation text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_destination text;v_match jsonb;v_conversation platform.customer_conversations%rowtype;v_message platform.customer_conversation_messages%rowtype;v_ts timestamptz;v_delivery uuid;v_lease uuid;v_status text;v_result jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'PLATFORM_NOTIFICATION_BACKEND_REQUIRED' using errcode='42501';end if;
 if p_operation='record_inbound' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['provider','providerMessageId','providerEventId','source','messageType','body','providerTimestamp','metadata','billing','payloadFingerprint']);
  if p_args->>'provider'<>'gupshup' or nullif(btrim(p_args->>'providerMessageId'),'') is null or nullif(btrim(p_args->>'payloadFingerprint'),'') is null then raise exception 'CUSTOMER_INBOUND_INVALID' using errcode='22023';end if;
  v_destination:=platform_private.normalize_communication_phone_destination(p_args->>'source');v_ts:=coalesce(nullif(p_args->>'providerTimestamp','')::timestamptz,statement_timestamp());v_match:=platform_private.resolve_customer_conversation_match(v_destination);
  insert into platform.customer_conversations(channel,normalized_destination,linked_person_id,event_id,booking_id,link_state,last_customer_message_at,service_window_expires_at,last_message_at)
  values('whatsapp',v_destination,nullif(v_match->>'personId','')::uuid,nullif(v_match->>'eventId','')::uuid,nullif(v_match->>'bookingId','')::uuid,v_match->>'linkState',v_ts,v_ts+interval '24 hours',v_ts)
  on conflict(channel,normalized_destination) do update set
   linked_person_id=coalesce(platform.customer_conversations.linked_person_id,excluded.linked_person_id),event_id=coalesce(platform.customer_conversations.event_id,excluded.event_id),booking_id=coalesce(platform.customer_conversations.booking_id,excluded.booking_id),
   link_state=case when platform.customer_conversations.link_state='linked' then 'linked' else excluded.link_state end,last_customer_message_at=greatest(platform.customer_conversations.last_customer_message_at,excluded.last_customer_message_at),
   service_window_expires_at=greatest(platform.customer_conversations.last_customer_message_at,excluded.last_customer_message_at)+interval '24 hours',last_message_at=greatest(platform.customer_conversations.last_message_at,excluded.last_message_at),updated_at=statement_timestamp()
  returning * into v_conversation;
  insert into platform.customer_conversation_messages(conversation_id,direction,channel,provider,provider_message_id,provider_event_id,message_type,body,content_metadata,provider_timestamp,created_at)
  values(v_conversation.id,'inbound','whatsapp','gupshup',p_args->>'providerMessageId',nullif(p_args->>'providerEventId',''),p_args->>'messageType',nullif(p_args->>'body',''),coalesce(p_args->'metadata','{}'),v_ts,v_ts)
  on conflict(provider,provider_message_id) do nothing returning * into v_message;
  if v_message.id is null then select * into v_message from platform.customer_conversation_messages where provider='gupshup' and provider_message_id=p_args->>'providerMessageId';return jsonb_build_object('conversationId',v_message.conversation_id,'messageId',v_message.id,'duplicate',true);end if;
  if jsonb_typeof(p_args->'billing')='object' and p_args->'billing'<>'{}'::jsonb then
   insert into platform.customer_communication_provider_observations(message_id,provider,event_kind,billable,category,pricing_type,cost,currency,payload_fingerprint)
   values(v_message.id,'gupshup','inbound',case when p_args->'billing'?'billable' then (p_args->'billing'->>'billable')::boolean end,nullif(p_args->'billing'->>'category',''),nullif(p_args->'billing'->>'pricingType',''),nullif(p_args->'billing'->>'cost','')::numeric,nullif(p_args->'billing'->>'currency',''),p_args->>'payloadFingerprint') on conflict do nothing;
  end if;
  if v_conversation.event_id is not null then perform platform_private.enqueue_notification_core('communication.whatsapp.inbound','reservations','customer_conversation',v_conversation.id::text,'event',v_conversation.event_id::text,'رسالة WhatsApp جديدة',coalesce((select full_name from platform.people where id=v_conversation.linked_person_id),v_destination)||': '||left(coalesce(v_message.body,'رسالة جديدة'),120),'./#/reservations/communications?eventId='||v_conversation.event_id::text||'&conversationId='||v_conversation.id::text,'communication-inbound:'||v_message.id::text);end if;
  return jsonb_build_object('conversationId',v_conversation.id,'messageId',v_message.id,'duplicate',false,'linkState',v_conversation.link_state,'serviceWindowExpiresAt',v_conversation.service_window_expires_at);
 elsif p_operation='claim_customer_service' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['limit']);v_lease:=extensions.gen_random_uuid();
  with candidates as(select d.id from platform.notification_channel_deliveries d join platform.communication_intents i on i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id and i.intended_channel=d.channel join platform.customer_conversation_messages m on m.notification_delivery_id=d.id join platform.customer_conversations c on c.id=m.conversation_id where d.channel='whatsapp' and i.message_purpose='customer.service.freeform' and i.review_state='ready' and d.status in('pending','failed') and d.attempt_count<5 and c.service_window_expires_at>statement_timestamp() and(d.next_attempt_at is null or d.next_attempt_at<=statement_timestamp())and(d.lease_expires_at is null or d.lease_expires_at<=statement_timestamp()) order by d.created_at for update of d skip locked limit least(greatest((p_args->>'limit')::int,1),100)),claimed as(update platform.notification_channel_deliveries d set lease_token=v_lease,lease_expires_at=statement_timestamp()+interval '2 minutes' from candidates c where d.id=c.id returning d.*)
  select coalesce(jsonb_agg(jsonb_build_object('deliveryId',d.id,'leaseToken',d.lease_token,'destination',i.normalized_destination,'body',i.draft_render_data->>'body') order by d.created_at),'[]') into v_result from claimed d join platform.communication_intents i on i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id and i.intended_channel=d.channel;return v_result;
 elsif p_operation='mark_customer_service' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['deliveryId','leaseToken','status','errorCode','providerMessageId','providerResponse']);v_delivery:=(p_args->>'deliveryId')::uuid;v_lease:=(p_args->>'leaseToken')::uuid;v_status:=p_args->>'status';
  if v_status not in('sent','failed','submission_uncertain') then raise exception 'CUSTOMER_SERVICE_STATUS_INVALID' using errcode='22023';end if;
  update platform.notification_channel_deliveries set status=v_status,attempt_count=attempt_count+1,last_attempt_at=statement_timestamp(),last_error_code=nullif(p_args->>'errorCode',''),provider_message_id=case when v_status='sent' then nullif(p_args->>'providerMessageId','') else provider_message_id end,delivered_at=case when v_status='sent' then statement_timestamp() else delivered_at end,next_attempt_at=case when v_status='failed' then statement_timestamp()+make_interval(secs=>least(1800,30*(2^least(attempt_count,6)))) else null end,lease_token=null,lease_expires_at=null where id=v_delivery and lease_token=v_lease and lease_expires_at>statement_timestamp();if not found then raise exception 'PLATFORM_NOTIFICATION_DELIVERY_LEASE_INVALID' using errcode='42501';end if;
  update platform.customer_conversation_messages set delivery_status=v_status,provider_message_id=coalesce(nullif(p_args->>'providerMessageId',''),provider_message_id) where notification_delivery_id=v_delivery;
  return jsonb_build_object('deliveryId',v_delivery,'status',v_status);
 elsif p_operation='record_billing' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['providerMessageId','billable','category','pricingType','billingSource','payloadFingerprint']);
  if nullif(btrim(p_args->>'providerMessageId'),'') is null or nullif(btrim(p_args->>'payloadFingerprint'),'') is null then raise exception 'CUSTOMER_BILLING_INVALID' using errcode='22023';end if;
  select * into v_message from platform.customer_conversation_messages where provider='gupshup' and provider_message_id=p_args->>'providerMessageId';
  if v_message.id is null then return jsonb_build_object('linked',false);end if;
  insert into platform.customer_communication_provider_observations(message_id,provider,event_kind,billable,category,pricing_type,payload_fingerprint)
  values(v_message.id,'gupshup','billing:'||coalesce(nullif(p_args->>'billingSource',''),'unknown'),
    case when p_args?'billable' and jsonb_typeof(p_args->'billable')='boolean' then (p_args->>'billable')::boolean end,
    nullif(p_args->>'category',''),nullif(p_args->>'pricingType',''),p_args->>'payloadFingerprint')
  on conflict(provider,payload_fingerprint) do nothing;
  return jsonb_build_object('linked',true,'messageId',v_message.id); else raise exception 'CUSTOMER_COMMUNICATION_PROVIDER_OPERATION_NOT_ALLOWED' using errcode='42501';end if;
end $function$;
revoke all on function platform.communication_provider_gateway(text,jsonb) from public,anon,authenticated;grant execute on function platform.communication_provider_gateway(text,jsonb) to service_role;

commit;
