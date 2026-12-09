begin;
CREATE OR REPLACE FUNCTION platform_private.communication_source_snapshot(p_source_type text, p_source_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare payload jsonb;revision_value bigint;
begin
 if p_source_type='public_registration_request' then select r.revision,jsonb_build_object('state',r.state,'decisionReason',r.decision_reason,'submittedPhone',r.submitted_phone,'bookingTypeId',r.booking_type_id) into revision_value,payload from reservations.public_registration_requests r where r.id=p_source_id::uuid;
 elsif p_source_type='event_invitation' then select greatest(e.revision,c.revision),jsonb_build_object('eventName',e.name,'startDate',e.start_date,'endDate',e.end_date,'location',e.location,'publicId',c.public_id,'inviteImagePath',c.invite_image_path,'channelRevision',c.revision) into revision_value,payload from reservations.events e join reservations.public_registration_channels c on c.event_id=e.id where e.id=p_source_id::uuid;
 elsif p_source_type in('booking','booking_type') then select b.revision,jsonb_build_object('bookingTypeId',b.booking_type_id,'bookingTypeName',b.booking_type_name_snapshot,'price',b.price_snapshot,'lifecycleStatus',b.lifecycle_status) into revision_value,payload from reservations.bookings b where b.id=p_source_id::uuid;
 elsif p_source_type='payment_state' then select b.revision,jsonb_build_object('lifecycleStatus',b.lifecycle_status,'paymentState',(select jsonb_build_object('count',count(*),'amount',coalesce(sum(p.amount) filter(where p.status='active'),0),'latestChange',greatest(max(p.created_at),max(p.voided_at))) from reservations.payments p where p.booking_id=b.id)) into revision_value,payload from reservations.bookings b where b.id=p_source_id::uuid;
 elsif p_source_type='customer_conversation' then
  select 1,jsonb_build_object('conversationId',c.id,'channel',c.channel,'destination',c.normalized_destination)
  into revision_value,payload from platform.customer_conversations c where c.id=p_source_id::uuid;
 elsif p_source_type='accommodation' then
  select greatest(b.revision,coalesce(cp.revision,0),coalesce(o.revision,0)),jsonb_build_object('conferenceId',e.conference_id,'participationId',cp.id,'participationStatus',cp.status,'occupancyId',o.id,'roomId',o.room_id,'occupancyRevision',o.revision)
  into revision_value,payload from reservations.bookings b join reservations.events e on e.id=b.event_id join reservations.participants rp on rp.id=b.participant_id
  left join public.conference_participations cp on cp.conference_id=e.conference_id and cp.person_id=rp.person_id
  left join lateral (select x.id,x.room_id,x.revision from public.conference_accommodation_occupancies x where x.conference_id=e.conference_id and x.participation_id=cp.id order by x.arrival_day desc,x.id limit 1) o on true where b.id=p_source_id::uuid;
 else raise exception 'COMMUNICATION_SOURCE_TYPE_UNSUPPORTED' using errcode='22023';end if;
 if payload is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
 return jsonb_build_object('revision',greatest(coalesce(revision_value,1),1),'fingerprint',encode(extensions.digest(convert_to(payload::text,'UTF8'),'sha256'),'hex'),'dependencies',payload);
end $function$


create or replace function platform_private.send_customer_service_message(p_device uuid,p_event uuid,p_conversation uuid,p_operation uuid,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare ctx jsonb;actor uuid;c platform.customer_conversations%rowtype;ne uuid;dest uuid;intent uuid;delivery uuid;message uuid;fingerprint text;
begin ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.send');actor:=(ctx->>'actorUserId')::uuid;if p_operation is null or char_length(btrim(coalesce(p_body,''))) not between 1 and 2000 then raise exception 'CUSTOMER_SERVICE_MESSAGE_INVALID' using errcode='22023';end if;
 select * into c from platform.customer_conversations where id=p_conversation and(event_id=(ctx->>'eventId')::uuid or event_id is null)for update;if not found then raise exception 'CUSTOMER_CONVERSATION_NOT_FOUND' using errcode='P0002';end if;if c.service_window_expires_at is null or c.service_window_expires_at<=statement_timestamp() then raise exception 'CUSTOMER_SERVICE_WINDOW_CLOSED' using errcode='42501';end if;
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)values('communication.whatsapp.service','reservations','customer_conversation',c.id::text,'event',(ctx->>'eventId'),'رسالة خدمة WhatsApp',left(btrim(p_body),500),'./#/reservations/communications?eventId='||(ctx->>'eventId')||'&conversationId='||c.id,'customer-service:'||p_operation)on conflict(dedupe_key)do nothing returning id into ne;if ne is null then select id into ne from platform.notification_events where dedupe_key='customer-service:'||p_operation;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination)values(ne,'phone',c.normalized_destination)on conflict do nothing;select id into dest from platform.notification_destinations where notification_event_id=ne and destination_kind='phone' and destination=c.normalized_destination;
 fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('conversationId',c.id,'channel',c.channel,'destination',c.normalized_destination)::text,'UTF8'),'sha256'),'hex');
 insert into platform.communication_intents(event_id,notification_event_id,destination_id,source_aggregate_type,source_aggregate_id,source_revision,dependency_fingerprint,operation_identity,normalized_destination,intended_channel,message_purpose,draft_render_data,review_state,reviewed_by,reviewed_at,created_by,updated_by)
 values((ctx->>'eventId')::uuid,ne,dest,'customer_conversation',c.id::text,1,fingerprint,p_operation::text,c.normalized_destination,'whatsapp','customer.service.freeform',jsonb_build_object('body',btrim(p_body)), 'ready',actor,statement_timestamp(),actor,actor)on conflict(operation_identity,normalized_destination,intended_channel,policy_version)do nothing returning id into intent;
 if intent is null then select id into intent from platform.communication_intents where operation_identity=p_operation::text and normalized_destination=c.normalized_destination and intended_channel='whatsapp';end if;
 insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)values(ne,dest,'whatsapp')on conflict do nothing;select id into delivery from platform.notification_channel_deliveries where notification_event_id=ne and destination_id=dest and channel='whatsapp';
 insert into platform.customer_conversation_messages(conversation_id,direction,channel,provider,message_type,body,communication_intent_id,notification_delivery_id,delivery_status,business_context)values(c.id,'outbound','whatsapp','gupshup','text',btrim(p_body),intent,delivery,'pending',jsonb_build_object('eventId',(ctx->>'eventId'),'operationId',p_operation))on conflict do nothing returning id into message;
 update platform.customer_conversations set event_id=coalesce(event_id,(ctx->>'eventId')::uuid),last_message_at=statement_timestamp(),updated_at=statement_timestamp()where id=c.id;
 return jsonb_build_object('conversationId',c.id,'messageId',message,'deliveryId',delivery,'status','pending');
end $function$;
revoke all on function platform_private.send_customer_service_message(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;

update platform.communication_intents i
set source_revision=1,
    dependency_fingerprint=encode(extensions.digest(convert_to(jsonb_build_object('conversationId',c.id,'channel',c.channel,'destination',c.normalized_destination)::text,'UTF8'),'sha256'),'hex'),
    updated_at=statement_timestamp()
from platform.customer_conversations c
where i.source_aggregate_type='customer_conversation' and i.source_aggregate_id=c.id::text
  and (i.source_revision<>1 or i.dependency_fingerprint is distinct from encode(extensions.digest(convert_to(jsonb_build_object('conversationId',c.id,'channel',c.channel,'destination',c.normalized_destination)::text,'UTF8'),'sha256'),'hex'));
commit;
