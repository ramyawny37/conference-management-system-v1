begin;

create or replace function platform_private.stage_reservations_business_communication(
  p_operation text,
  p_operation_id uuid,
  p_args jsonb,
  p_result jsonb
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  v_booking_id uuid;
  v_booking reservations.bookings%rowtype;
  v_participant reservations.participants%rowtype;
  v_source_type text;
  v_purpose text;
  v_snapshot jsonb;
  v_draft jsonb;
  v_event_id uuid;
  v_destination_id uuid;
  v_intent_id uuid;
  v_dedupe text;
begin
  if p_operation not in ('update_participant_booking','record_payment','cancel_booking') then return null; end if;
  if p_operation_id is null then raise exception 'COMMUNICATION_OPERATION_ID_REQUIRED' using errcode='22023'; end if;

  v_booking_id:=coalesce(nullif(p_result->>'bookingId','')::uuid,nullif(p_args->>'p_booking_id','')::uuid);
  if v_booking_id is null then return null; end if;
  select * into v_booking from reservations.bookings where id=v_booking_id;
  if not found then return null; end if;
  select * into v_participant from reservations.participants where id=v_booking.participant_id and scope_partition_id=v_booking.scope_partition_id;
  if not found or nullif(btrim(v_participant.phone),'') is null then return null; end if;

  if p_operation='record_payment' then v_source_type:='payment_state'; v_purpose:='payment.updated';
  elsif p_operation='cancel_booking' then v_source_type:='booking'; v_purpose:='booking.apologized';
  else v_source_type:='booking'; v_purpose:='booking.updated';
  end if;

  v_snapshot:=platform_private.communication_source_snapshot(v_source_type,v_booking.id::text);
  v_draft:=platform_private.render_current_communication_draft(v_source_type,v_booking.id::text,v_purpose,'{}'::jsonb);
  v_dedupe:='communication:'||p_operation_id::text||':whatsapp';

  insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)
  values('reservations.communication_candidate','reservations','booking',v_booking.id::text,'event',v_booking.event_id::text,
         v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe)
  on conflict(dedupe_key) do nothing returning id into v_event_id;
  if v_event_id is null then select id into v_event_id from platform.notification_events where dedupe_key=v_dedupe; end if;

  insert into platform.notification_destinations(notification_event_id,destination_kind,destination)
  values(v_event_id,'phone',v_participant.phone) on conflict do nothing;
  select id into v_destination_id from platform.notification_destinations
  where notification_event_id=v_event_id and destination_kind='phone' and destination=v_participant.phone;

  v_intent_id:=platform_private.create_staged_communication_intent(
    v_event_id,v_booking.event_id,v_source_type,v_booking.id::text,
    (v_snapshot->>'sourceRevision')::bigint,v_snapshot->>'dependencyFingerprint',
    p_operation_id::text,v_destination_id,v_participant.phone,'whatsapp',v_purpose,v_draft
  );
  return v_intent_id;
end $$;

revoke all on function platform_private.stage_reservations_business_communication(text,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.render_current_communication_draft(p_source_type text,p_source_id text,p_purpose text,p_current_draft jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r reservations.public_registration_requests%rowtype; b reservations.bookings%rowtype; v_public_id uuid; v_participant_name text; v_title text; v_body text; v_target text;
begin
 if p_source_type='public_registration_request' then
  select * into r from reservations.public_registration_requests where id=p_source_id::uuid;
  if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
  select c.public_id into v_public_id from reservations.public_registration_channels c where c.id=r.channel_id and c.event_id=r.event_id;
  if v_public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
  v_title:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل' when 'rejected' then 'تم رفض طلب التسجيل' when 'waitlisted' then 'تم وضع طلب التسجيل في قائمة الانتظار' else 'تم تحديث طلب التسجيل' end;
  v_body:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.' when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.' when 'waitlisted' then 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.' else 'تم تحديث حالة طلب التسجيل الخاص بك.' end;
  if p_purpose like 'registration.member.%' then v_title:='تم تحديث حالة فرد من طلبك'; v_body:='تم تحديث حالة أحد الأفراد ضمن طلب التسجيل الخاص بك.'; end if;
  v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference;
 elsif p_source_type in('booking','booking_type','payment_state','accommodation') then
  select * into b from reservations.bookings where id=p_source_id::uuid;
  if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
  select participant.full_name into v_participant_name from reservations.participants participant where participant.id=b.participant_id;
  if v_participant_name is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
  if p_purpose='booking.apologized' then v_title:='تم تسجيل الاعتذار'; v_body:='تم تسجيل اعتذار الحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
  elsif p_source_type='payment_state' then v_title:='تحديث حالة الدفعة'; v_body:='تم تحديث حالة الدفعات للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
  elsif p_source_type='accommodation' then v_title:='تحديث بيانات التسكين'; v_body:='تم تحديث بيانات التسكين للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
  else v_title:='تحديث بيانات الحجز'; v_body:='تم تحديث الحجز رقم '||b.booking_number||' إلى نوع '||b.booking_type_name_snapshot||'.'; end if;
  v_target:='./?module=reservations&route=participants/'||b.id::text;
 else raise exception 'COMMUNICATION_RENDERER_UNSUPPORTED' using errcode='22023'; end if;
 return coalesce(p_current_draft,'{}'::jsonb)||jsonb_build_object('title',v_title,'body',v_body,'targetUrl',v_target);
end $$;
revoke all on function platform_private.render_current_communication_draft(text,text,text,jsonb) from public,anon,authenticated,service_role;

create or replace function reservations.mutate(p_device_id uuid,p_operation text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_intent_id uuid; v_operation_id uuid:=nullif(p_args->>'p_operation_id','')::uuid;
begin
 if p_operation='create_event' then
   v_result:=reservations_private.create_event_authorized(p_device_id,p_args);
 else
   v_result:=reservations.mutate_pre_authorization_architecture_reconciliation(p_device_id,p_operation,p_args);
 end if;
 v_intent_id:=platform_private.stage_reservations_business_communication(p_operation,v_operation_id,p_args,v_result);
 if v_intent_id is not null then v_result:=v_result||jsonb_build_object('communicationIntentId',v_intent_id); end if;
 return v_result;
end $$;
revoke all on function reservations.mutate(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function reservations.mutate(uuid,text,jsonb) to service_role;

commit;
