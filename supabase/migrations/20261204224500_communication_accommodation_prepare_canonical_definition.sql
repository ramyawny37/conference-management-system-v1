begin;

-- Canonicalize the full accommodation prepare definition. The previous migration
-- intentionally patched the prior body in place; this replacement removes any
-- baseline-dependent semantic drift while preserving the proven behavior.
create or replace function platform_private.prepare_accommodation_communications(p_device_id uuid,p_operation_id uuid,p_event_id uuid,p_booking_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_context jsonb;v_event reservations.events%rowtype;v_channel reservations.public_registration_channels%rowtype;v_booking reservations.bookings%rowtype;v_participant reservations.participants%rowtype;v_snapshot jsonb;v_draft jsonb;v_phone text;v_last_fingerprint text;v_notification_event_id uuid;v_destination_id uuid;v_intent_id uuid;v_dedupe text;v_results jsonb:='[]'::jsonb;v_status text;v_staged int:=0;v_up_to_date int:=0;v_not_accommodated int:=0;v_invalid_phone int:=0;v_public_unavailable int:=0;v_total int:=0;rec record;
begin
 if p_operation_id is null or p_event_id is null then raise exception 'COMMUNICATION_ACCOMMODATION_ARGUMENT_INVALID' using errcode='22023';end if;
 v_context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.manage');select * into v_event from reservations.events where id=(v_context->>'eventId')::uuid;
 if v_event.conference_id is null or v_event.scope_type<>'conference' then raise exception 'COMMUNICATION_ACCOMMODATION_CONFERENCE_REQUIRED' using errcode='22023';end if;
 if platform_private.communication_policy_mode(v_event.id,'accommodation.updated')='off' then raise exception 'COMMUNICATION_ACCOMMODATION_POLICY_OFF' using errcode='22023';end if;
 if platform_private.communication_policy_mode(v_event.id,'accommodation.updated')='auto' then raise exception 'COMMUNICATION_ACCOMMODATION_REVIEW_REQUIRED' using errcode='22023';end if;
 select * into v_channel from reservations.public_registration_channels where event_id=v_event.id;
 for rec in select b.id booking_id from reservations.bookings b where b.event_id=v_event.id and b.lifecycle_status='active' and b.deleted_at is null and(p_booking_id is null or b.id=p_booking_id) order by b.created_at,b.id loop
  v_total:=v_total+1;v_status:=null;v_phone:=null;v_last_fingerprint:=null;v_intent_id:=null;select * into v_booking from reservations.bookings where id=rec.booking_id;select * into v_participant from reservations.participants where id=v_booking.participant_id;v_snapshot:=platform_private.communication_source_snapshot('accommodation',v_booking.id::text);
  if coalesce(v_snapshot->'dependencies'->>'occupancyId','')='' then v_status:='not_accommodated';v_not_accommodated:=v_not_accommodated+1;
  elsif v_channel.public_id is null or not coalesce(v_channel.show_accommodation,false) then v_status:='public_followup_unavailable';v_public_unavailable:=v_public_unavailable+1;
  else
   begin v_phone:=platform_private.normalize_communication_phone_destination(v_participant.phone);exception when sqlstate '22023' then v_phone:=null;end;
   if v_phone is null then v_status:='invalid_phone';v_invalid_phone:=v_invalid_phone+1;
   else
    select i.dependency_fingerprint into v_last_fingerprint
    from platform.communication_intents i
    left join platform.notification_channel_deliveries d on d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel
    where i.event_id=v_event.id and i.source_aggregate_type='accommodation' and i.source_aggregate_id=v_booking.id::text
      and i.message_purpose='accommodation.updated' and i.dependency_fingerprint=v_snapshot->>'fingerprint'
      and i.review_state<>'cancelled'
      and (d.id is null or d.status not in('cancelled','expired'))
    order by i.created_at desc,i.id desc limit 1;
    if v_last_fingerprint is null then
      select i.dependency_fingerprint into v_last_fingerprint from platform.communication_intents i join platform.notification_channel_deliveries d on d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel where i.event_id=v_event.id and i.source_aggregate_type='accommodation' and i.source_aggregate_id=v_booking.id::text and i.message_purpose='accommodation.updated' and d.status in('sent','delivered','read') order by coalesce(d.read_at,d.delivered_at,d.sent_at,d.created_at) desc,d.id desc limit 1;
    end if;
    if v_last_fingerprint=v_snapshot->>'fingerprint' then v_status:='up_to_date';v_up_to_date:=v_up_to_date+1;
    else
     v_draft:=platform_private.render_current_communication_draft('accommodation',v_booking.id::text,'accommodation.updated','{}'::jsonb);v_dedupe:='communication-accommodation:'||p_operation_id::text||':'||v_booking.id::text||':whatsapp';
     insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key) values('reservations.accommodation_candidate','reservations','booking',v_booking.id::text,'event',v_event.id::text,v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe) on conflict(dedupe_key) do nothing returning id into v_notification_event_id;
     if v_notification_event_id is null then select id into v_notification_event_id from platform.notification_events where dedupe_key=v_dedupe;end if;
     insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_notification_event_id,'phone',v_phone) on conflict do nothing;select id into v_destination_id from platform.notification_destinations where notification_event_id=v_notification_event_id and destination_kind='phone' and destination=v_phone;
     v_intent_id:=platform_private.create_staged_communication_intent(v_notification_event_id,v_event.id,'accommodation',v_booking.id::text,(v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text||':'||v_booking.id::text,v_destination_id,v_phone,'whatsapp','accommodation.updated',v_draft);v_status:='staged';v_staged:=v_staged+1;
    end if;
   end if;
  end if;
  v_results:=v_results||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('bookingId',v_booking.id,'participantName',v_participant.full_name,'status',v_status,'communicationIntentId',v_intent_id)));
 end loop;
 if p_booking_id is not null and v_total=0 then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode='P0002';end if;
 return jsonb_build_object('eventId',v_event.id,'mode',case when p_booking_id is null then 'bulk' else 'individual' end,'summary',jsonb_build_object('total',v_total,'staged',v_staged,'upToDate',v_up_to_date,'notAccommodated',v_not_accommodated,'invalidPhone',v_invalid_phone,'publicFollowupUnavailable',v_public_unavailable),'results',v_results);
end $function$;
revoke all on function platform_private.prepare_accommodation_communications(uuid,uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

do $verify$
declare d text;
begin
  select pg_get_functiondef('platform_private.prepare_accommodation_communications(uuid,uuid,uuid,uuid)'::regprocedure) into d;
  if position('i.dependency_fingerprint=v_snapshot->>''fingerprint''' in d)=0
     or position('d.status not in(''cancelled'',''expired'')' in d)=0 then
    raise exception 'COMMUNICATION_ACCOMMODATION_CANONICAL_DEFINITION_MISSING';
  end if;
end
$verify$;

commit;
