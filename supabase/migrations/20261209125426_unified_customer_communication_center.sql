begin;

create table platform.customer_conversations(
 id uuid primary key default extensions.gen_random_uuid(),
 channel text not null check(channel in('whatsapp')),
 normalized_destination text not null,
 linked_person_id uuid references platform.people(id) on delete set null,
 event_id uuid references reservations.events(id) on delete set null,
 booking_id uuid references reservations.bookings(id) on delete set null,
 link_state text not null default 'unlinked' check(link_state in('linked','ambiguous','unlinked')),
 last_customer_message_at timestamptz,
 service_window_expires_at timestamptz,
 last_message_at timestamptz not null default statement_timestamp(),
 created_at timestamptz not null default statement_timestamp(),updated_at timestamptz not null default statement_timestamp(),
 unique(channel,normalized_destination),
 check(service_window_expires_at is not distinct from case when last_customer_message_at is null then null else last_customer_message_at+interval '24 hours' end)
);
create index customer_conversations_event_recent_idx on platform.customer_conversations(event_id,last_message_at desc);
alter table platform.customer_conversations enable row level security;alter table platform.customer_conversations force row level security;
revoke all on platform.customer_conversations from public,anon,authenticated,service_role;

create table platform.customer_conversation_messages(
 id uuid primary key default extensions.gen_random_uuid(),conversation_id uuid not null references platform.customer_conversations(id) on delete cascade,
 direction text not null check(direction in('inbound','outbound')),channel text not null check(channel='whatsapp'),provider text not null,
 provider_message_id text,provider_event_id text,message_type text not null,body text,content_metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(content_metadata)='object'),
 communication_intent_id uuid references platform.communication_intents(id) on delete set null,
 notification_delivery_id uuid references platform.notification_channel_deliveries(id) on delete set null,
 business_context jsonb not null default '{}'::jsonb check(jsonb_typeof(business_context)='object'),
 delivery_status text check(delivery_status in('pending','sent','delivered','read','failed','submission_uncertain','expired','cancelled')),
 provider_timestamp timestamptz,created_at timestamptz not null default statement_timestamp(),
 unique(provider,provider_message_id),unique(provider,provider_event_id)
);
create index customer_conversation_messages_timeline_idx on platform.customer_conversation_messages(conversation_id,created_at,id);
create unique index customer_conversation_messages_intent_uidx on platform.customer_conversation_messages(communication_intent_id) where communication_intent_id is not null;
create unique index customer_conversation_messages_delivery_uidx on platform.customer_conversation_messages(notification_delivery_id) where notification_delivery_id is not null;
alter table platform.customer_conversation_messages enable row level security;alter table platform.customer_conversation_messages force row level security;
revoke all on platform.customer_conversation_messages from public,anon,authenticated,service_role;

create table platform.customer_conversation_reads(
 conversation_id uuid not null references platform.customer_conversations(id) on delete cascade,user_id uuid not null references platform.profiles(user_id) on delete cascade,
 last_read_at timestamptz not null default statement_timestamp(),primary key(conversation_id,user_id)
);
alter table platform.customer_conversation_reads enable row level security;alter table platform.customer_conversation_reads force row level security;
revoke all on platform.customer_conversation_reads from public,anon,authenticated,service_role;

create table platform.customer_communication_provider_observations(
 id uuid primary key default extensions.gen_random_uuid(),message_id uuid not null references platform.customer_conversation_messages(id) on delete cascade,
 provider text not null,event_kind text not null,billable boolean,category text,pricing_type text,cost numeric,currency text,
 payload_fingerprint text not null,created_at timestamptz not null default statement_timestamp(),unique(provider,payload_fingerprint)
);
alter table platform.customer_communication_provider_observations enable row level security;alter table platform.customer_communication_provider_observations force row level security;
revoke all on platform.customer_communication_provider_observations from public,anon,authenticated,service_role;

create or replace function platform_private.resolve_customer_conversation_match(p_destination text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare v_phone text:=platform_private.canonical_phone_storage(p_destination);v_count int;v_person uuid;v_event uuid;v_booking uuid;
begin
 select count(distinct p.id),(array_agg(p.id order by p.id))[1] into v_count,v_person from platform.people p where p.phone=v_phone;
 if v_count<>1 then return jsonb_build_object('linkState',case when v_count>1 then 'ambiguous' else 'unlinked' end);end if;
 select (array_agg(x.event_id order by x.event_id))[1],(array_agg(x.booking_id order by x.booking_id))[1] into v_event,v_booking from(
  select b.event_id,b.id booking_id from reservations.bookings b join reservations.participants rp on rp.id=b.participant_id and rp.scope_partition_id=b.scope_partition_id
  where rp.person_id=v_person and b.lifecycle_status='active'
 )x having count(distinct x.event_id)=1;
 return jsonb_build_object('linkState','linked','personId',v_person,'eventId',v_event,'bookingId',v_booking);
end $function$;
revoke all on function platform_private.resolve_customer_conversation_match(text) from public,anon,authenticated,service_role;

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
 else raise exception 'CUSTOMER_COMMUNICATION_PROVIDER_OPERATION_NOT_ALLOWED' using errcode='42501';end if;
end $function$;
revoke all on function platform.communication_provider_gateway(text,jsonb) from public,anon,authenticated;grant execute on function platform.communication_provider_gateway(text,jsonb) to service_role;

create or replace function platform_private.list_customer_conversations(p_device uuid,p_event uuid,p_query text,p_unread_only boolean,p_link_state text,p_window text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;rows jsonb;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;
 select coalesce(jsonb_agg(jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',c.linked_person_id,'customerName',pe.full_name,'eventId',c.event_id,'bookingId',c.booking_id,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'lastMessageAt',c.last_message_at,'lastMessage',lm.body,'unreadCount',(select count(*) from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz))) order by c.last_message_at desc),'[]') into rows
 from platform.customer_conversations c left join platform.people pe on pe.id=c.linked_person_id left join lateral(select m.body from platform.customer_conversation_messages m where m.conversation_id=c.id order by m.created_at desc,m.id desc limit 1)lm on true
 where(c.event_id=(ctx->>'eventId')::uuid or c.event_id is null) and(nullif(btrim(p_query),'') is null or pe.full_name ilike '%'||p_query||'%' or c.normalized_destination like '%'||pg_catalog.regexp_replace(pg_catalog.translate(p_query,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'[^0-9]','','g')||'%') and(not p_unread_only or exists(select 1 from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz))) and(p_link_state is null or c.link_state=p_link_state) and(p_window is null or(p_window='open' and c.service_window_expires_at>statement_timestamp())or(p_window='closed' and coalesce(c.service_window_expires_at,'epoch'::timestamptz)<=statement_timestamp()));
 return jsonb_build_object('eventId',(ctx->>'eventId')::uuid,'conversations',rows);
end $function$;
revoke all on function platform_private.list_customer_conversations(uuid,uuid,text,boolean,text,text) from public,anon,authenticated,service_role;

create or replace function platform_private.get_customer_conversation(p_device uuid,p_event uuid,p_conversation uuid,p_mark_read boolean)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;c platform.customer_conversations%rowtype;messages jsonb;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;select * into c from platform.customer_conversations where id=p_conversation and(event_id=(ctx->>'eventId')::uuid or event_id is null);if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 if p_mark_read then insert into platform.customer_conversation_reads(conversation_id,user_id,last_read_at)values(c.id,uid,statement_timestamp())on conflict(conversation_id,user_id)do update set last_read_at=excluded.last_read_at;end if;
 select coalesce(jsonb_agg(jsonb_build_object('messageId',m.id,'direction',m.direction,'provider',m.provider,'messageType',m.message_type,'body',m.body,'deliveryStatus',m.delivery_status,'providerTimestamp',m.provider_timestamp,'createdAt',m.created_at)order by m.created_at,m.id),'[]')into messages from platform.customer_conversation_messages m where m.conversation_id=c.id;
 return jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',c.linked_person_id,'customerName',(select full_name from platform.people where id=c.linked_person_id),'eventId',c.event_id,'bookingId',c.booking_id,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'messages',messages);
end $function$;
revoke all on function platform_private.get_customer_conversation(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;

create or replace function platform_private.open_customer_conversation(p_device uuid,p_event uuid,p_booking uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;person uuid;phone text;conversation platform.customer_conversations%rowtype;
begin
 ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');
 select rp.person_id,pe.phone into person,phone from reservations.bookings b join reservations.participants rp on rp.id=b.participant_id and rp.scope_partition_id=b.scope_partition_id join platform.people pe on pe.id=rp.person_id where b.id=p_booking and b.event_id=(ctx->>'eventId')::uuid and b.lifecycle_status='active';
 if person is null or nullif(btrim(phone),'') is null then raise exception 'CUSTOMER_CONVERSATION_DESTINATION_UNAVAILABLE' using errcode='P0002';end if;
 phone:=platform_private.normalize_communication_phone_destination(phone);
 insert into platform.customer_conversations(channel,normalized_destination,linked_person_id,event_id,booking_id,link_state)
 values('whatsapp',phone,person,(ctx->>'eventId')::uuid,p_booking,'linked')
 on conflict(channel,normalized_destination)do update set linked_person_id=case when platform.customer_conversations.link_state='linked' then platform.customer_conversations.linked_person_id else excluded.linked_person_id end,event_id=case when platform.customer_conversations.link_state='linked' then platform.customer_conversations.event_id else excluded.event_id end,booking_id=case when platform.customer_conversations.link_state='linked' then platform.customer_conversations.booking_id else excluded.booking_id end,link_state='linked',updated_at=statement_timestamp()
 returning * into conversation;
 if conversation.linked_person_id is distinct from person or conversation.event_id is distinct from (ctx->>'eventId')::uuid then raise exception 'CUSTOMER_CONVERSATION_LINK_CONFLICT' using errcode='42501';end if;
 return jsonb_build_object('conversationId',conversation.id,'eventId',conversation.event_id,'bookingId',conversation.booking_id);
end $function$;
revoke all on function platform_private.open_customer_conversation(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function platform_private.send_customer_service_message(p_device uuid,p_event uuid,p_conversation uuid,p_operation uuid,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;actor uuid;c platform.customer_conversations%rowtype;ne uuid;dest uuid;intent uuid;delivery uuid;message uuid;fingerprint text;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.send');actor:=(ctx->>'actorUserId')::uuid;if p_operation is null or char_length(btrim(coalesce(p_body,''))) not between 1 and 2000 then raise exception 'CUSTOMER_SERVICE_MESSAGE_INVALID' using errcode='22023';end if;
 select * into c from platform.customer_conversations where id=p_conversation and(event_id=(ctx->>'eventId')::uuid or event_id is null)for update;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;if c.service_window_expires_at is null or c.service_window_expires_at<=statement_timestamp() then raise exception 'CUSTOMER_SERVICE_WINDOW_CLOSED' using errcode='42501';end if;
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)values('communication.whatsapp.service','reservations','customer_conversation',c.id::text,'event',(ctx->>'eventId'),'رسالة خدمة WhatsApp',left(btrim(p_body),500),'./#/reservations/communications?eventId='||(ctx->>'eventId')||'&conversationId='||c.id,'customer-service:'||p_operation)on conflict(dedupe_key)do nothing returning id into ne;if ne is null then select id into ne from platform.notification_events where dedupe_key='customer-service:'||p_operation;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination)values(ne,'phone',c.normalized_destination)on conflict do nothing;select id into dest from platform.notification_destinations where notification_event_id=ne and destination_kind='phone' and destination=c.normalized_destination;
 fingerprint:=encode(extensions.digest(convert_to(c.id::text||':'||p_operation::text||':'||btrim(p_body),'UTF8'),'sha256'),'hex');
 insert into platform.communication_intents(event_id,notification_event_id,destination_id,source_aggregate_type,source_aggregate_id,source_revision,dependency_fingerprint,operation_identity,normalized_destination,intended_channel,message_purpose,draft_render_data,review_state,reviewed_by,reviewed_at,created_by,updated_by)
 values((ctx->>'eventId')::uuid,ne,dest,'customer_conversation',c.id::text,1,fingerprint,p_operation::text,c.normalized_destination,'whatsapp','customer.service.freeform',jsonb_build_object('body',btrim(p_body)), 'ready',actor,statement_timestamp(),actor,actor)on conflict(operation_identity,normalized_destination,intended_channel,policy_version)do nothing returning id into intent;
 if intent is null then select id into intent from platform.communication_intents where operation_identity=p_operation::text and normalized_destination=c.normalized_destination and intended_channel='whatsapp';end if;
 insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)values(ne,dest,'whatsapp')on conflict do nothing;select id into delivery from platform.notification_channel_deliveries where notification_event_id=ne and destination_id=dest and channel='whatsapp';
 insert into platform.customer_conversation_messages(conversation_id,direction,channel,provider,message_type,body,communication_intent_id,notification_delivery_id,delivery_status,business_context)values(c.id,'outbound','whatsapp','gupshup','text',btrim(p_body),intent,delivery,'pending',jsonb_build_object('eventId',(ctx->>'eventId'),'operationId',p_operation))on conflict do nothing returning id into message;
 update platform.customer_conversations set event_id=coalesce(event_id,(ctx->>'eventId')::uuid),last_message_at=statement_timestamp(),updated_at=statement_timestamp()where id=c.id;
 return jsonb_build_object('conversationId',c.id,'messageId',message,'deliveryId',delivery,'status','pending');
end $function$;
revoke all on function platform_private.send_customer_service_message(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;

create or replace function platform_private.link_customer_conversation(p_device uuid,p_event uuid,p_conversation uuid,p_person uuid,p_booking uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;c platform.customer_conversations%rowtype;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.manage');if not exists(select 1 from platform.people where id=p_person)then raise exception 'CUSTOMER_PERSON_NOT_FOUND' using errcode='P0002';end if;if p_booking is not null and not exists(select 1 from reservations.bookings b join reservations.participants rp on rp.id=b.participant_id and rp.scope_partition_id=b.scope_partition_id where b.id=p_booking and b.event_id=(ctx->>'eventId')::uuid and rp.person_id=p_person)then raise exception 'CUSTOMER_BOOKING_LINK_INVALID' using errcode='42501';end if;update platform.customer_conversations set linked_person_id=p_person,event_id=(ctx->>'eventId')::uuid,booking_id=p_booking,link_state='linked',updated_at=statement_timestamp()where id=p_conversation and(event_id is null or event_id=(ctx->>'eventId')::uuid)returning * into c;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;return jsonb_build_object('conversationId',c.id,'linkState',c.link_state,'personId',c.linked_person_id,'eventId',c.event_id,'bookingId',c.booking_id);end $function$;
revoke all on function platform_private.link_customer_conversation(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function platform_private.sync_customer_message_delivery()returns trigger language plpgsql security definer set search_path='' as $function$
begin if new.channel='whatsapp' and(new.status is distinct from old.status or new.provider_message_id is distinct from old.provider_message_id)then update platform.customer_conversation_messages set delivery_status=new.status,provider_message_id=coalesce(new.provider_message_id,provider_message_id)where notification_delivery_id=new.id;end if;return new;end $function$;
revoke all on function platform_private.sync_customer_message_delivery() from public,anon,authenticated,service_role;
create trigger customer_message_delivery_sync after update of status,provider_message_id on platform.notification_channel_deliveries for each row execute function platform_private.sync_customer_message_delivery();

do $route$
declare o regprocedure:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;d text;anchor text:=$a$    when 'list_communication_intents' then$a$;branches text:=$b$    when 'list_customer_conversations' then
      perform platform_private.require_exact_jsonb_keys(p_args,array['p_event_id'],array['p_query','p_unread_only','p_link_state','p_window']);return platform_private.list_customer_conversations(v_session.device_id,(p_args->>'p_event_id')::uuid,p_args->>'p_query',coalesce((p_args->>'p_unread_only')::boolean,false),p_args->>'p_link_state',p_args->>'p_window');
    when 'get_customer_conversation' then
      perform platform_private.require_exact_jsonb_keys(p_args,array['p_event_id','p_conversation_id'],array['p_mark_read']);return platform_private.get_customer_conversation(v_session.device_id,(p_args->>'p_event_id')::uuid,(p_args->>'p_conversation_id')::uuid,coalesce((p_args->>'p_mark_read')::boolean,false));
    when 'open_customer_conversation' then
      perform platform_private.require_exact_jsonb_keys(p_args,array['p_event_id','p_booking_id']);return platform_private.open_customer_conversation(v_session.device_id,(p_args->>'p_event_id')::uuid,(p_args->>'p_booking_id')::uuid);
    when 'send_customer_service_message' then
      perform platform_private.require_exact_jsonb_keys(p_args,array['p_event_id','p_conversation_id','p_operation_id','p_body']);return platform_private.send_customer_service_message(v_session.device_id,(p_args->>'p_event_id')::uuid,(p_args->>'p_conversation_id')::uuid,(p_args->>'p_operation_id')::uuid,p_args->>'p_body');
    when 'link_customer_conversation' then
      perform platform_private.require_exact_jsonb_keys(p_args,array['p_event_id','p_conversation_id','p_person_id'],array['p_booking_id']);return platform_private.link_customer_conversation(v_session.device_id,(p_args->>'p_event_id')::uuid,(p_args->>'p_conversation_id')::uuid,(p_args->>'p_person_id')::uuid,nullif(p_args->>'p_booking_id','')::uuid);
$b$;
begin d:=pg_get_functiondef(o);if position('list_customer_conversations' in d)=0 then if position(anchor in d)=0 then raise exception 'CUSTOMER_COMMUNICATION_DISPATCH_ANCHOR_MISMATCH';end if;execute replace(d,anchor,branches||anchor);end if;end $route$;

commit;
