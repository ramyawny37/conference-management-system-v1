begin;
create or replace function platform_private.list_customer_conversations(p_device uuid,p_event uuid,p_query text,p_unread_only boolean,p_link_state text,p_window text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;rows jsonb;
begin
 ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;
 with scoped as(
   select c.*,l.event_id as scoped_event_id,l.booking_id as scoped_booking_id,l.linked_person_id as scoped_person_id
   from platform.customer_conversations c join platform.customer_conversation_event_links l on l.conversation_id=c.id
   where l.event_id=(ctx->>'eventId')::uuid and coalesce(p_link_state,'')<>'unassigned'
   union all
   select c.*,null::uuid,null::uuid,null::uuid
   from platform.customer_conversations c
   where p_link_state='unassigned' and not exists(select 1 from platform.customer_conversation_event_links x where x.conversation_id=c.id)
 )
 select coalesce(jsonb_agg(jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',coalesce(c.scoped_person_id,c.linked_person_id),'customerName',pe.full_name,'eventId',c.scoped_event_id,'bookingId',c.scoped_booking_id,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'lastMessageAt',c.last_message_at,'lastMessage',lm.body,'unreadCount',(select count(*) from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz))) order by c.last_message_at desc),'[]') into rows
 from scoped c left join platform.people pe on pe.id=coalesce(c.scoped_person_id,c.linked_person_id) left join lateral(select m.body from platform.customer_conversation_messages m where m.conversation_id=c.id order by m.created_at desc,m.id desc limit 1)lm on true
 where(nullif(btrim(p_query),'') is null or pe.full_name ilike '%'||p_query||'%' or c.normalized_destination like '%'||pg_catalog.regexp_replace(pg_catalog.translate(p_query,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'[^0-9]','','g')||'%')
 and(not p_unread_only or exists(select 1 from platform.customer_conversation_messages m left join platform.customer_conversation_reads r on r.conversation_id=c.id and r.user_id=uid where m.conversation_id=c.id and m.direction='inbound' and m.created_at>coalesce(r.last_read_at,'epoch'::timestamptz)))
 and(p_link_state is null or p_link_state='unassigned' or c.link_state=p_link_state)
 and(p_window is null or(p_window='open' and c.service_window_expires_at>statement_timestamp())or(p_window='closed' and coalesce(c.service_window_expires_at,'epoch'::timestamptz)<=statement_timestamp()));
 return jsonb_build_object('eventId',(ctx->>'eventId')::uuid,'scope',case when p_link_state='unassigned' then 'unassigned' else 'event' end,'conversations',rows);
end $function$;

create or replace function platform_private.get_customer_conversation(p_device uuid,p_event uuid,p_conversation uuid,p_mark_read boolean)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;uid uuid;c platform.customer_conversations%rowtype;l platform.customer_conversation_event_links%rowtype;messages jsonb;unassigned boolean:=false;
begin
 ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');uid:=(ctx->>'actorUserId')::uuid;
 select * into l from platform.customer_conversation_event_links where conversation_id=p_conversation and event_id=(ctx->>'eventId')::uuid;
 if not found then
   select not exists(select 1 from platform.customer_conversation_event_links where conversation_id=p_conversation) into unassigned;
   if not unassigned then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 end if;
 select * into c from platform.customer_conversations where id=p_conversation;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;
 if p_mark_read then insert into platform.customer_conversation_reads(conversation_id,user_id,last_read_at)values(c.id,uid,statement_timestamp())on conflict(conversation_id,user_id)do update set last_read_at=excluded.last_read_at;end if;
 select coalesce(jsonb_agg(jsonb_build_object('messageId',m.id,'direction',m.direction,'provider',m.provider,'messageType',m.message_type,'body',m.body,'deliveryStatus',m.delivery_status,'providerTimestamp',m.provider_timestamp,'createdAt',m.created_at)order by m.created_at,m.id),'[]')into messages from platform.customer_conversation_messages m where m.conversation_id=c.id;
 return jsonb_build_object('conversationId',c.id,'destination',c.normalized_destination,'linkState',c.link_state,'personId',case when unassigned then c.linked_person_id else coalesce(l.linked_person_id,c.linked_person_id) end,'customerName',(select full_name from platform.people where id=case when unassigned then c.linked_person_id else coalesce(l.linked_person_id,c.linked_person_id) end),'eventId',case when unassigned then null else l.event_id end,'bookingId',case when unassigned then null else l.booking_id end,'unassigned',unassigned,'lastCustomerMessageAt',c.last_customer_message_at,'serviceWindowExpiresAt',c.service_window_expires_at,'serviceWindowOpen',c.service_window_expires_at>statement_timestamp(),'messages',messages);
end $function$;
revoke all on function platform_private.list_customer_conversations(uuid,uuid,text,boolean,text,text) from public,anon,authenticated,service_role;
revoke all on function platform_private.get_customer_conversation(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
commit;