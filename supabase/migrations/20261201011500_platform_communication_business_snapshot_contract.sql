begin;
create or replace function platform_private.stage_reservations_business_communication(
  p_operation text,p_operation_id uuid,p_args jsonb,p_result jsonb
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_booking_id uuid;v_booking reservations.bookings%rowtype;v_participant reservations.participants%rowtype;v_source_type text;v_purpose text;v_snapshot jsonb;v_draft jsonb;v_event_id uuid;v_destination_id uuid;v_intent_id uuid;v_dedupe text;
begin
 if p_operation not in ('update_participant_booking','record_payment','cancel_booking') then return null; end if;
 if p_operation_id is null then raise exception 'COMMUNICATION_OPERATION_ID_REQUIRED' using errcode='22023'; end if;
 v_booking_id:=coalesce(nullif(p_result->>'bookingId','')::uuid,nullif(p_args->>'p_booking_id','')::uuid);
 if v_booking_id is null then return null; end if;
 select * into v_booking from reservations.bookings where id=v_booking_id;
 if not found then return null; end if;
 select * into v_participant from reservations.participants where id=v_booking.participant_id and scope_partition_id=v_booking.scope_partition_id;
 if not found or nullif(btrim(v_participant.phone),'') is null then return null; end if;
 if p_operation='record_payment' then v_source_type:='payment_state';v_purpose:='payment.updated';
 elsif p_operation='cancel_booking' then v_source_type:='booking';v_purpose:='booking.apologized';
 else v_source_type:='booking';v_purpose:='booking.updated';end if;
 v_snapshot:=platform_private.communication_source_snapshot(v_source_type,v_booking.id::text);
 if nullif(v_snapshot->>'revision','') is null or nullif(v_snapshot->>'fingerprint','') is null then raise exception 'COMMUNICATION_SOURCE_SNAPSHOT_INVALID' using errcode='40001'; end if;
 v_draft:=platform_private.render_current_communication_draft(v_source_type,v_booking.id::text,v_purpose,'{}'::jsonb);
 v_dedupe:='communication:'||p_operation_id::text||':whatsapp';
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)
 values('reservations.communication_candidate','reservations','booking',v_booking.id::text,'event',v_booking.event_id::text,v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe)
 on conflict(dedupe_key) do nothing returning id into v_event_id;
 if v_event_id is null then select id into v_event_id from platform.notification_events where dedupe_key=v_dedupe;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_event_id,'phone',v_participant.phone) on conflict do nothing;
 select id into v_destination_id from platform.notification_destinations where notification_event_id=v_event_id and destination_kind='phone' and destination=v_participant.phone;
 v_intent_id:=platform_private.create_staged_communication_intent(v_event_id,v_booking.event_id,v_source_type,v_booking.id::text,(v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text,v_destination_id,v_participant.phone,'whatsapp',v_purpose,v_draft);
 return v_intent_id;
end $$;
revoke all on function platform_private.stage_reservations_business_communication(text,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
commit;
