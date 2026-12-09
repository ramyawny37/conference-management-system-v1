begin;
create or replace function platform_private.open_customer_conversation(p_device uuid,p_event uuid,p_booking uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 ctx jsonb; participant_person uuid; person uuid; raw_phone text; phone text;
 conversation platform.customer_conversations%rowtype; matched_person_count integer;
begin
 ctx:=reservations_private.resolve_event_scope(p_device,p_event,'reservations.communication.view');
 select rp.person_id,coalesce(nullif(btrim(pe.phone),''),nullif(btrim(rp.phone),''))
 into participant_person,raw_phone
 from reservations.bookings b
 join reservations.participants rp on rp.id=b.participant_id and rp.scope_partition_id=b.scope_partition_id
 left join platform.people pe on pe.id=rp.person_id
 where b.id=p_booking and b.event_id=(ctx->>'eventId')::uuid and b.lifecycle_status='active';
 if raw_phone is null then raise exception 'CUSTOMER_CONVERSATION_DESTINATION_UNAVAILABLE' using errcode='P0002';end if;
 begin phone:=platform_private.normalize_communication_phone_destination(raw_phone);
 exception when sqlstate '22023' then raise exception 'CUSTOMER_CONVERSATION_DESTINATION_UNAVAILABLE' using errcode='P0002';end;
 person:=participant_person;
 if person is null then
   select count(*),min(pe.id::text)::uuid into matched_person_count,person
   from platform.people pe
   where platform_private.normalize_person_phone_storage(pe.phone)=platform_private.normalize_person_phone_storage(raw_phone)
     and nullif(platform_private.normalize_person_phone_storage(pe.phone),'') is not null;
   if matched_person_count<>1 then person:=null;end if;
 end if;
 select * into conversation from platform.customer_conversations
 where channel='whatsapp' and normalized_destination=phone for update;
 if found then
   if conversation.link_state='linked' and person is not null and conversation.linked_person_id is distinct from person then
     raise exception 'CUSTOMER_CONVERSATION_LINK_CONFLICT' using errcode='42501';
   end if;
   update platform.customer_conversations
   set linked_person_id=coalesce(linked_person_id,person),
       link_state=case when coalesce(linked_person_id,person) is null then link_state else 'linked' end,
       updated_at=statement_timestamp()
   where id=conversation.id returning * into conversation;
 else
   insert into platform.customer_conversations(channel,normalized_destination,linked_person_id,event_id,booking_id,link_state)
   values('whatsapp',phone,person,(ctx->>'eventId')::uuid,p_booking,case when person is null then 'unlinked' else 'linked' end)
   returning * into conversation;
 end if;
 return jsonb_build_object('conversationId',conversation.id,'eventId',(ctx->>'eventId')::uuid,'bookingId',p_booking,'personId',conversation.linked_person_id);
end $function$;
revoke all on function platform_private.open_customer_conversation(uuid,uuid,uuid) from public,anon,authenticated,service_role;
commit;