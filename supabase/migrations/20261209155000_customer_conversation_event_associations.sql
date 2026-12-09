begin;
create table platform.customer_conversation_event_links(
 conversation_id uuid not null references platform.customer_conversations(id) on delete cascade,
 event_id uuid not null references reservations.events(id) on delete cascade,
 booking_id uuid references reservations.bookings(id) on delete set null,
 linked_person_id uuid references platform.people(id) on delete set null,
 link_source text not null check(link_source in('automatic','manual','legacy')),
 created_at timestamptz not null default statement_timestamp(),
 updated_at timestamptz not null default statement_timestamp(),
 primary key(conversation_id,event_id)
);
create index customer_conversation_event_links_event_idx on platform.customer_conversation_event_links(event_id,conversation_id);
alter table platform.customer_conversation_event_links enable row level security;
alter table platform.customer_conversation_event_links force row level security;
revoke all on platform.customer_conversation_event_links from public,anon,authenticated,service_role;

insert into platform.customer_conversation_event_links(conversation_id,event_id,booking_id,linked_person_id,link_source)
select id,event_id,booking_id,linked_person_id,'legacy' from platform.customer_conversations where event_id is not null
on conflict(conversation_id,event_id) do nothing;

create or replace function platform_private.open_customer_conversation(p_device uuid,p_event uuid,p_booking uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;participant_person uuid;person uuid;raw_phone text;phone text;conversation platform.customer_conversations%rowtype;matched_person_count integer;
begin
 ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');
 select rp.person_id,coalesce(nullif(btrim(pe.phone),''),nullif(btrim(rp.phone),'')) into participant_person,raw_phone
 from reservations.bookings b join reservations.participants rp on rp.id=b.participant_id and rp.scope_partition_id=b.scope_partition_id left join platform.people pe on pe.id=rp.person_id
 where b.id=p_booking and b.event_id=(ctx->>'eventId')::uuid and b.lifecycle_status='active';
 if raw_phone is null then raise exception 'CUSTOMER_CONVERSATION_DESTINATION_UNAVAILABLE' using errcode='P0002';end if;
 begin phone:=platform_private.normalize_communication_phone_destination(raw_phone);exception when sqlstate '22023' then raise exception 'CUSTOMER_CONVERSATION_DESTINATION_UNAVAILABLE' using errcode='P0002';end;
 person:=participant_person;
 if person is null then select count(*),min(pe.id::text)::uuid into matched_person_count,person from platform.people pe where platform_private.canonical_phone_storage(pe.phone)=platform_private.canonical_phone_storage(raw_phone) and nullif(platform_private.canonical_phone_storage(pe.phone),'') is not null;if matched_person_count<>1 then person:=null;end if;end if;
 select * into conversation from platform.customer_conversations where channel='whatsapp' and normalized_destination=phone for update;
 if found then
  if conversation.link_state='linked' and person is not null and conversation.linked_person_id is distinct from person then raise exception 'CUSTOMER_CONVERSATION_LINK_CONFLICT' using errcode='42501';end if;
  update platform.customer_conversations set linked_person_id=coalesce(linked_person_id,person),link_state=case when coalesce(linked_person_id,person) is null then link_state else 'linked' end,updated_at=statement_timestamp() where id=conversation.id returning * into conversation;
 else
  insert into platform.customer_conversations(channel,normalized_destination,linked_person_id,event_id,booking_id,link_state) values('whatsapp',phone,person,(ctx->>'eventId')::uuid,p_booking,case when person is null then 'unlinked' else 'linked' end) returning * into conversation;
 end if;
 insert into platform.customer_conversation_event_links(conversation_id,event_id,booking_id,linked_person_id,link_source)
 values(conversation.id,(ctx->>'eventId')::uuid,p_booking,person,'automatic')
 on conflict(conversation_id,event_id) do update set booking_id=excluded.booking_id,linked_person_id=coalesce(excluded.linked_person_id,platform.customer_conversation_event_links.linked_person_id),updated_at=statement_timestamp();
 return jsonb_build_object('conversationId',conversation.id,'eventId',(ctx->>'eventId')::uuid,'bookingId',p_booking,'personId',conversation.linked_person_id);
end $function$;

create or replace function platform_private.list_customer_conversations(p_device uuid,p_event uuid,p_query text,p_unread_only boolean,p_link_state text,p_window text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;rows jsonb;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;
 select coalesce(jsonb_agg(jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',coalesce(l.linked_person_id,c.linked_person_id),'customerName',pe.full_name,'eventId',l.event_id,'bookingId',l.booking_id,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'lastMessageAt',c.last_message_at,'lastMessage',lm.body,'unreadCount',(select count(*) from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz))) order by c.last_message_at desc),'[]') into rows
 from platform.customer_conversation_event_links l join platform.customer_conversations c on c.id=l.conversation_id left join platform.people pe on pe.id=coalesce(l.linked_person_id,c.linked_person_id) left join lateral(select m.body from platform.customer_conversation_messages m where m.conversation_id=c.id order by m.created_at desc,m.id desc limit 1)lm on true
 where l.event_id=(ctx->>'eventId')::uuid and(nullif(btrim(p_query),'') is null or pe.full_name ilike '%'||p_query||'%' or c.normalized_destination like '%'||pg_catalog.regexp_replace(pg_catalog.translate(p_query,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'[^0-9]','','g')||'%') and(not p_unread_only or exists(select 1 from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz))) and(p_link_state is null or c.link_state=p_link_state) and(p_window is null or(p_window='open' and c.service_window_expires_at>statement_timestamp())or(p_window='closed' and coalesce(c.service_window_expires_at,'epoch'::timestamptz)<=statement_timestamp()));
 return jsonb_build_object('eventId',(ctx->>'eventId')::uuid,'conversations',rows);
end $function$;

create or replace function platform_private.get_customer_conversation(p_device uuid,p_event uuid,p_conversation uuid,p_mark_read boolean)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;c platform.customer_conversations%rowtype;l platform.customer_conversation_event_links%rowtype;messages jsonb;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;
 select * into l from platform.customer_conversation_event_links where conversation_id=p_conversation and event_id=(ctx->>'eventId')::uuid;
 if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 select * into c from platform.customer_conversations where id=p_conversation;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 if p_mark_read then insert into platform.customer_conversation_reads(conversation_id,user_id,last_read_at)values(c.id,uid,statement_timestamp())on conflict(conversation_id,user_id)do update set last_read_at=excluded.last_read_at;end if;
 select coalesce(jsonb_agg(jsonb_build_object('messageId',m.id,'direction',m.direction,'provider',m.provider,'messageType',m.message_type,'body',m.body,'deliveryStatus',m.delivery_status,'providerTimestamp',m.provider_timestamp,'createdAt',m.created_at)order by m.created_at,m.id),'[]')into messages from platform.customer_conversation_messages m where m.conversation_id=c.id;
 return jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',coalesce(l.linked_person_id,c.linked_person_id),'customerName',(select full_name from platform.people where id=coalesce(l.linked_person_id,c.linked_person_id)),'eventId',l.event_id,'bookingId',l.booking_id,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'messages',messages);
end $function$;

create or replace function platform_private.send_customer_service_message(p_device uuid,p_event uuid,p_conversation uuid,p_operation uuid,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;actor uuid;c platform.customer_conversations%rowtype;ne uuid;dest uuid;intent uuid;delivery uuid;message uuid;fingerprint text;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.send');actor:=(ctx->>'actorUserId')::uuid;if p_operation is null or char_length(btrim(coalesce(p_body,''))) not between 1 and 2000 then raise exception 'CUSTOMER_SERVICE_MESSAGE_INVALID' using errcode='22023';end if;
 if not exists(select 1 from platform.customer_conversation_event_links where conversation_id=p_conversation and event_id=(ctx->>'eventId')::uuid)then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 select * into c from platform.customer_conversations where id=p_conversation for update;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;if c.service_window_expires_at is null or c.service_window_expires_at<=statement_timestamp() then raise exception 'CUSTOMER_SERVICE_WINDOW_CLOSED' using errcode='42501';end if;
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)values('communication.whatsapp.service','reservations','customer_conversation',c.id::text,'event',(ctx->>'eventId'),'رسالة خدمة WhatsApp',left(btrim(p_body),500),'./#/reservations/communications?eventId='||(ctx->>'eventId')||'&conversationId='||c.id,'customer-service:'||p_operation)on conflict(dedupe_key)do nothing returning id into ne;if ne is null then select id into ne from platform.notification_events where dedupe_key='customer-service:'||p_operation;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination)values(ne,'phone',c.normalized_destination)on conflict do nothing;select id into dest from platform.notification_destinations where notification_event_id=ne and destination_kind='phone' and destination=c.normalized_destination;
 fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('conversationId',c.id,'channel',c.channel,'destination',c.normalized_destination)::text,'UTF8'),'sha256'),'hex');
 insert into platform.communication_intents(event_id,notification_event_id,destination_id,source_aggregate_type,source_aggregate_id,source_revision,dependency_fingerprint,operation_identity,normalized_destination,intended_channel,message_purpose,draft_render_data,review_state,reviewed_by,reviewed_at,created_by,updated_by)
 values((ctx->>'eventId')::uuid,ne,dest,'customer_conversation',c.id::text,1,fingerprint,p_operation::text,c.normalized_destination,'whatsapp','customer.service.freeform',jsonb_build_object('body',btrim(p_body)),'ready',actor,statement_timestamp(),actor,actor)on conflict(operation_identity,normalized_destination,intended_channel,policy_version)do nothing returning id into intent;
 if intent is null then select id into intent from platform.communication_intents where operation_identity=p_operation::text and normalized_destination=c.normalized_destination and intended_channel='whatsapp';end if;
 insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)values(ne,dest,'whatsapp')on conflict do nothing;select id into delivery from platform.notification_channel_deliveries where notification_event_id=ne and destination_id=dest and channel='whatsapp';
 insert into platform.customer_conversation_messages(conversation_id,direction,channel,provider,message_type,body,communication_intent_id,notification_delivery_id,delivery_status,business_context)values(c.id,'outbound','whatsapp','gupshup','text',btrim(p_body),intent,delivery,'pending',jsonb_build_object('eventId',(ctx->>'eventId'),'operationId',p_operation))on conflict do nothing returning id into message;
 update platform.customer_conversations set last_message_at=statement_timestamp(),updated_at=statement_timestamp()where id=c.id;
 return jsonb_build_object('conversationId',c.id,'messageId',message,'deliveryId',delivery,'status','pending');
end $function$;

create or replace function platform_private.link_customer_conversation(p_device uuid,p_event uuid,p_conversation uuid,p_person uuid,p_booking uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;c platform.customer_conversations%rowtype;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.manage');if not exists(select 1 from platform.people where id=p_person)then raise exception 'CUSTOMER_PERSON_NOT_FOUND' using errcode='P0002';end if;
 if p_booking is not null and not exists(select 1 from reservations.bookings b join reservations.participants rp on rp.id=b.participant_id and rp.scope_partition_id=b.scope_partition_id where b.id=p_booking and b.event_id=(ctx->>'eventId')::uuid and (rp.person_id=p_person or (rp.person_id is null and platform_private.canonical_phone_storage(rp.phone)=(select platform_private.canonical_phone_storage(phone) from platform.people where id=p_person))))then raise exception 'CUSTOMER_BOOKING_LINK_INVALID' using errcode='42501';end if;
 select * into c from platform.customer_conversations where id=p_conversation for update;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 if c.link_state='linked' and c.linked_person_id is distinct from p_person then raise exception 'CUSTOMER_CONVERSATION_LINK_CONFLICT' using errcode='42501';end if;
 update platform.customer_conversations set linked_person_id=p_person,link_state='linked',updated_at=statement_timestamp() where id=c.id returning * into c;
 insert into platform.customer_conversation_event_links(conversation_id,event_id,booking_id,linked_person_id,link_source)values(c.id,(ctx->>'eventId')::uuid,p_booking,p_person,'manual')on conflict(conversation_id,event_id)do update set booking_id=excluded.booking_id,linked_person_id=excluded.linked_person_id,link_source='manual',updated_at=statement_timestamp();
 return jsonb_build_object('conversationId',c.id,'linkState',c.link_state,'personId',p_person,'eventId',(ctx->>'eventId')::uuid,'bookingId',p_booking);
end $function$;

revoke all on function platform_private.open_customer_conversation(uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function platform_private.list_customer_conversations(uuid,uuid,text,boolean,text,text) from public,anon,authenticated,service_role;
revoke all on function platform_private.get_customer_conversation(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
revoke all on function platform_private.send_customer_service_message(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
revoke all on function platform_private.link_customer_conversation(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
commit;