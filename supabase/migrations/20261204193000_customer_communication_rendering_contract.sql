begin;

-- Customer-facing communication renderer/stager hardening.
-- invitation.manual/event_invitation is intentionally preserved byte-for-byte in behavior.

create or replace function platform_private.render_current_communication_draft(
  p_source_type text,
  p_source_id text,
  p_purpose text,
  p_current_draft jsonb
) returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  r reservations.public_registration_requests%rowtype;
  b reservations.bookings%rowtype;
  e reservations.events%rowtype;
  c reservations.public_registration_channels%rowtype;
  v_public_id uuid;
  v_participant_name text;
  v_title text;
  v_body text;
  v_target text;
  v_invitation_greeting text;
  v_invitation_event_name text;
  v_invitation_event_date text;
  v_invitation_event_details text;
  v_template_params jsonb := '{}'::jsonb;
  v_payment_amount text;
  v_booking_status text;
begin
  if p_source_type='public_registration_request' then
    select * into r from reservations.public_registration_requests where id=p_source_id::uuid;
    if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    select channel.public_id into v_public_id
      from reservations.public_registration_channels channel
      where channel.id=r.channel_id and channel.event_id=r.event_id;
    if v_public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    v_title:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل' when 'rejected' then 'تم رفض طلب التسجيل' when 'waitlisted' then 'تم وضع طلب التسجيل في قائمة الانتظار' else 'تم تحديث طلب التسجيل' end;
    v_body:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.' when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.' when 'waitlisted' then 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.' else 'تم تحديث حالة طلب التسجيل الخاص بك.' end;
    if p_purpose like 'registration.member.%' then v_title:='تم تحديث حالة فرد من طلبك'; v_body:='تم تحديث حالة أحد الأفراد ضمن طلب التسجيل الخاص بك.'; end if;
    v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference;

  elsif p_source_type='event_invitation' then
    -- Protected existing invitation contract. Do not merge customer-update semantics into it.
    select * into e from reservations.events where id=p_source_id::uuid;
    select * into c from reservations.public_registration_channels where event_id=p_source_id::uuid;
    if e.id is null or c.public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    v_invitation_greeting:='بيك في بيتك';
    v_invitation_event_name:=e.name;
    v_invitation_event_date:=case when e.start_date=e.end_date then to_char(e.start_date,'DD/MM/YYYY') else to_char(e.start_date,'DD/MM/YYYY')||' – '||to_char(e.end_date,'DD/MM/YYYY') end;
    v_invitation_event_details:=v_invitation_event_date||case when nullif(btrim(coalesce(e.location,'')),'') is not null then ' — '||btrim(e.location) else '' end;
    v_target:='./public-registration.html?event='||c.public_id::text;
    v_title:='دعوة – '||e.name;
    v_body:=concat_ws(E'\n','أهلاً '||v_invitation_greeting||' 🌷','يسعدنا دعوتك للمشاركة في '||v_invitation_event_name||'.','موعد الفعالية: '||v_invitation_event_date,case when nullif(btrim(coalesce(e.location,'')),'') is not null then 'المكان: '||btrim(e.location) end,'نتمنى نشوفك ونفرح بوجودك معانا ❤️','للتعرف على التفاصيل وإتمام التسجيل، اضغط على الزر أدناه.');
    v_template_params:=jsonb_build_object('greeting',v_invitation_greeting,'eventName',v_invitation_event_name,'eventDate',v_invitation_event_details);

  elsif p_source_type in('booking','booking_type','payment_state','accommodation') then
    select * into b from reservations.bookings where id=p_source_id::uuid;
    if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    select participant.full_name into v_participant_name
      from reservations.participants participant where participant.id=b.participant_id;
    if v_participant_name is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    select * into e from reservations.events where id=b.event_id;
    select * into c from reservations.public_registration_channels where event_id=b.event_id;
    if e.id is null or c.public_id is null then
      raise exception 'COMMUNICATION_PUBLIC_FOLLOWUP_UNAVAILABLE' using errcode='P0002';
    end if;

    v_target:='./public-registration.html?event='||c.public_id::text;
    v_booking_status:=case
      when p_purpose='booking.apologized' or b.lifecycle_status='apologized' then 'اعتذار'
      when b.lifecycle_status='active' then 'تم الحجز'
      else coalesce(nullif(btrim(b.lifecycle_status),''),'تم تحديث الحجز')
    end;

    if p_purpose='booking.apologized' then
      v_title:='تم تسجيل الاعتذار';
      v_body:='تم تسجيل اعتذار الحجز الخاص بك في فعالية '||e.name||'.';
      v_template_params:=jsonb_build_object('eventName',e.name,'bookingStatus',v_booking_status);
    elsif p_source_type='payment_state' then
      v_payment_amount:=nullif(btrim(p_current_draft->>'paymentAmount'),'');
      if v_payment_amount is null then
        raise exception 'COMMUNICATION_PAYMENT_OPERATION_AMOUNT_REQUIRED' using errcode='22023';
      end if;
      v_title:='تم استلام دفعة';
      v_body:='تم استلام دفعة بقيمة '||v_payment_amount||' لحجزك في فعالية '||e.name||'.';
      v_template_params:=jsonb_build_object('eventName',e.name,'paymentAmount',v_payment_amount);
    elsif p_source_type='accommodation' then
      v_title:='تحديث بيانات التسكين';
      v_body:='تم تحديث بيانات التسكين الخاصة بحجزك في فعالية '||e.name||'. يمكنك متابعة أحدث تفاصيل الغرفة من رابط الحجز.';
      v_template_params:=jsonb_build_object('eventName',e.name,'accommodationStatus','تم تحديث بيانات التسكين');
    else
      v_title:='تحديث بيانات الحجز';
      v_body:='تم تحديث بيانات حجزك في فعالية '||e.name||'.';
      v_template_params:=jsonb_build_object('eventName',e.name,'bookingStatus',v_booking_status);
    end if;
  else
    raise exception 'COMMUNICATION_RENDERER_UNSUPPORTED' using errcode='22023';
  end if;

  return coalesce(p_current_draft,'{}'::jsonb)
    || jsonb_build_object('title',v_title,'body',v_body,'targetUrl',v_target)
    || v_template_params;
end
$function$;
revoke all on function platform_private.render_current_communication_draft(text,text,text,jsonb)
  from public,anon,authenticated,service_role;

create or replace function platform_private.stage_reservations_business_communication(
  p_operation text,p_operation_id uuid,p_args jsonb,p_result jsonb
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_booking_id uuid;
  v_booking reservations.bookings%rowtype;
  v_participant reservations.participants%rowtype;
  v_source_type text;
  v_purpose text;
  v_snapshot jsonb;
  v_draft jsonb;
  v_seed_draft jsonb:='{}'::jsonb;
  v_event_id uuid;
  v_destination_id uuid;
  v_intent_id uuid;
  v_dedupe text;
  v_phone text;
  v_old_booking_type_id uuid;
  v_payment_amount numeric;
begin
  if p_operation not in ('update_participant_booking','record_payment','cancel_booking') then return null; end if;
  if p_operation_id is null then raise exception 'COMMUNICATION_OPERATION_ID_REQUIRED' using errcode='22023'; end if;

  v_booking_id:=coalesce(nullif(p_result->>'bookingId','')::uuid,nullif(p_args->>'p_booking_id','')::uuid);
  if v_booking_id is null then return null; end if;
  select * into v_booking from reservations.bookings where id=v_booking_id;
  if not found then return null; end if;

  -- Profile-only participant edits are not customer booking-status events.
  if p_operation='update_participant_booking' then
    select nullif(ae.old_values->>'booking_type_id','')::uuid
      into v_old_booking_type_id
      from platform.audit_events ae
      where ae.operation_id=p_operation_id
        and ae.action='booking.updated'
        and ae.entity_type='booking'
        and ae.entity_id=v_booking.id
      order by ae.occurred_at desc,ae.id desc
      limit 1;
    if v_old_booking_type_id is null or v_old_booking_type_id is not distinct from v_booking.booking_type_id then
      return null;
    end if;
  end if;

  select * into v_participant from reservations.participants
    where id=v_booking.participant_id and scope_partition_id=v_booking.scope_partition_id;
  if not found or nullif(btrim(v_participant.phone),'') is null then return null; end if;
  v_phone:=platform_private.normalize_communication_phone_destination(v_participant.phone);

  if p_operation='record_payment' then
    v_source_type:='payment_state';
    v_purpose:='payment.updated';
    v_payment_amount:=nullif(p_args->>'p_amount','')::numeric;
    if v_payment_amount is null or v_payment_amount<=0 then
      raise exception 'COMMUNICATION_PAYMENT_OPERATION_AMOUNT_REQUIRED' using errcode='22023';
    end if;
    v_seed_draft:=jsonb_build_object('paymentAmount',trim(to_char(v_payment_amount,'FM999999999999990D00'))||' جنيه');
  elsif p_operation='cancel_booking' then
    v_source_type:='booking';v_purpose:='booking.apologized';
  else
    v_source_type:='booking';v_purpose:='booking.updated';
  end if;

  v_snapshot:=platform_private.communication_source_snapshot(v_source_type,v_booking.id::text);
  if nullif(v_snapshot->>'revision','') is null or nullif(v_snapshot->>'fingerprint','') is null then
    raise exception 'COMMUNICATION_SOURCE_SNAPSHOT_INVALID' using errcode='40001';
  end if;
  v_draft:=platform_private.render_current_communication_draft(v_source_type,v_booking.id::text,v_purpose,v_seed_draft);

  v_dedupe:='communication:'||p_operation_id::text||':whatsapp';
  insert into platform.notification_events(
    event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key
  ) values(
    'reservations.communication_candidate','reservations','booking',v_booking.id::text,'event',v_booking.event_id::text,
    v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe
  ) on conflict(dedupe_key) do nothing returning id into v_event_id;
  if v_event_id is null then
    select id into v_event_id from platform.notification_events where dedupe_key=v_dedupe;
  end if;

  insert into platform.notification_destinations(notification_event_id,destination_kind,destination)
    values(v_event_id,'phone',v_phone) on conflict do nothing;
  select id into v_destination_id from platform.notification_destinations
    where notification_event_id=v_event_id and destination_kind='phone' and destination=v_phone;

  v_intent_id:=platform_private.create_staged_communication_intent(
    v_event_id,v_booking.event_id,v_source_type,v_booking.id::text,
    (v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text,
    v_destination_id,v_phone,'whatsapp',v_purpose,v_draft
  );
  return v_intent_id;
end
$function$;
revoke all on function platform_private.stage_reservations_business_communication(text,uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;

commit;
