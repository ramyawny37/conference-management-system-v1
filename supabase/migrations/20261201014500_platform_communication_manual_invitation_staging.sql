begin;

create or replace function platform_private.communication_source_snapshot(p_source_type text,p_source_id text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare payload jsonb;revision_value bigint;
begin
 if p_source_type='public_registration_request' then
  select r.revision,jsonb_build_object('state',r.state,'decisionReason',r.decision_reason,'submittedPhone',r.submitted_phone,'bookingTypeId',r.booking_type_id)
  into revision_value,payload from reservations.public_registration_requests r where r.id=p_source_id::uuid;
 elsif p_source_type='event_invitation' then
  select greatest(e.revision,c.revision),
    jsonb_build_object('eventName',e.name,'startDate',e.start_date,'endDate',e.end_date,'location',e.location,
      'publicId',c.public_id,'inviteImagePath',c.invite_image_path,'channelRevision',c.revision)
  into revision_value,payload
  from reservations.events e join reservations.public_registration_channels c on c.event_id=e.id
  where e.id=p_source_id::uuid;
 elsif p_source_type in('booking','booking_type','payment_state','accommodation') then
  select b.revision,jsonb_build_object('bookingTypeId',b.booking_type_id,'bookingTypeName',b.booking_type_name_snapshot,'price',b.price_snapshot,'lifecycleStatus',b.lifecycle_status,
   'paymentState',(select jsonb_build_object('count',count(*),'amount',coalesce(sum(p.amount) filter(where p.status='active'),0),'latestChange',greatest(max(p.created_at),max(p.voided_at))) from reservations.payments p where p.booking_id=b.id),
   'accommodation',(select coalesce(jsonb_agg(jsonb_build_object('roomId',o.room_id,'revision',o.revision) order by o.room_id),'[]'::jsonb)
    from reservations.participants rp join public.conference_participations cp on cp.person_id=rp.person_id
    join reservations.events re on re.id=b.event_id and re.conference_id=cp.conference_id
    left join public.conference_accommodation_occupancies o on o.participation_id=cp.id where rp.id=b.participant_id))
  into revision_value,payload from reservations.bookings b where b.id=p_source_id::uuid;
 else raise exception 'COMMUNICATION_SOURCE_TYPE_UNSUPPORTED' using errcode='22023';end if;
 if payload is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
 return jsonb_build_object('revision',revision_value,'fingerprint',encode(extensions.digest(convert_to(payload::text,'UTF8'),'sha256'),'hex'),'dependencies',payload);
end $function$;
revoke all on function platform_private.communication_source_snapshot(text,text) from public,anon,authenticated,service_role;

create or replace function platform_private.render_current_communication_draft(p_source_type text,p_source_id text,p_purpose text,p_current_draft jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare r reservations.public_registration_requests%rowtype;b reservations.bookings%rowtype;e reservations.events%rowtype;c reservations.public_registration_channels%rowtype;v_public_id uuid;v_participant_name text;v_title text;v_body text;v_target text;v_custom text;
begin
 if p_source_type='public_registration_request' then
  select * into r from reservations.public_registration_requests where id=p_source_id::uuid;
  if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
  select channel.public_id into v_public_id from reservations.public_registration_channels channel where channel.id=r.channel_id and channel.event_id=r.event_id;
  if v_public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
  v_title:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل' when 'rejected' then 'تم رفض طلب التسجيل' when 'waitlisted' then 'تم وضع طلب التسجيل في قائمة الانتظار' else 'تم تحديث طلب التسجيل' end;
  v_body:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.' when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.' when 'waitlisted' then 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.' else 'تم تحديث حالة طلب التسجيل الخاص بك.' end;
  if p_purpose like 'registration.member.%' then v_title:='تم تحديث حالة فرد من طلبك';v_body:='تم تحديث حالة أحد الأفراد ضمن طلب التسجيل الخاص بك.';end if;
  v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference;
 elsif p_source_type='event_invitation' then
  select * into e from reservations.events where id=p_source_id::uuid;
  select * into c from reservations.public_registration_channels where event_id=p_source_id::uuid;
  if e.id is null or c.public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
  v_target:='./public-registration.html?event='||c.public_id::text;
  v_custom:=nullif(btrim(coalesce(p_current_draft->>'customMessage','')),'');
  v_title:='دعوة – '||e.name;
  v_body:=concat_ws(E'\n',v_custom,'🤍 أهلاً بيك في بيتك','يسعدنا دعوتك للمشاركة في «'||e.name||'»',
    case when e.start_date=e.end_date then '📅 '||e.start_date::text else '📅 '||e.start_date::text||' – '||e.end_date::text end,
    case when nullif(btrim(coalesce(e.location,'')),'') is not null then '📍 '||e.location end,
    'إرسالية اصنع فرق','«لِوَقْتٍ مِثْلِ هَذَا»','للتسجيل في الفعالية 👇',v_target,'مستنيينك 🤍');
 elsif p_source_type in('booking','booking_type','payment_state','accommodation') then
  select * into b from reservations.bookings where id=p_source_id::uuid;
  if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
  select participant.full_name into v_participant_name from reservations.participants participant where participant.id=b.participant_id;
  if v_participant_name is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
  if p_purpose='booking.apologized' then v_title:='تم تسجيل الاعتذار';v_body:='تم تسجيل اعتذار الحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
  elsif p_source_type='payment_state' then v_title:='تحديث حالة الدفعة';v_body:='تم تحديث حالة الدفعات للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
  elsif p_source_type='accommodation' then v_title:='تحديث بيانات التسكين';v_body:='تم تحديث بيانات التسكين للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
  else v_title:='تحديث بيانات الحجز';v_body:='تم تحديث الحجز رقم '||b.booking_number||' إلى نوع '||b.booking_type_name_snapshot||'.';end if;
  v_target:='./?module=reservations&route=participants/'||b.id::text;
 else raise exception 'COMMUNICATION_RENDERER_UNSUPPORTED' using errcode='22023';end if;
 return coalesce(p_current_draft,'{}'::jsonb)||jsonb_build_object('title',v_title,'body',v_body,'targetUrl',v_target);
end $function$;
revoke all on function platform_private.render_current_communication_draft(text,text,text,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.stage_public_registration_invitation(p_device_id uuid,p_operation_id uuid,p_event_id uuid,p_phone text,p_custom_message text default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_context jsonb;v_event reservations.events%rowtype;v_channel reservations.public_registration_channels%rowtype;v_snapshot jsonb;v_draft jsonb;v_notification_event_id uuid;v_destination_id uuid;v_intent_id uuid;v_phone text:=btrim(coalesce(p_phone,''));v_dedupe text;
begin
 if p_operation_id is null or p_event_id is null or char_length(v_phone) not between 7 and 20 or v_phone!~'^[+0-9 ()-]+$' or char_length(coalesce(p_custom_message,''))>1000 then
  raise exception 'COMMUNICATION_INVITATION_ARGUMENT_INVALID' using errcode='22023';
 end if;
 v_context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.manage');
 select * into v_event from reservations.events where id=(v_context->>'eventId')::uuid;
 select * into v_channel from reservations.public_registration_channels where event_id=v_event.id;
 if v_event.id is null or v_channel.public_id is null then raise exception 'PUBLIC_REGISTRATION_NOT_CONFIGURED' using errcode='22023';end if;
 v_snapshot:=platform_private.communication_source_snapshot('event_invitation',v_event.id::text);
 v_draft:=platform_private.render_current_communication_draft('event_invitation',v_event.id::text,'invitation.manual',
   jsonb_strip_nulls(jsonb_build_object('customMessage',nullif(btrim(coalesce(p_custom_message,'')),''),'inviteImagePath',v_channel.invite_image_path)));
 v_dedupe:='communication-invitation:'||p_operation_id::text||':whatsapp';
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)
 values('reservations.invitation_candidate','reservations','event',v_event.id::text,'event',v_event.id::text,v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe)
 on conflict(dedupe_key) do nothing returning id into v_notification_event_id;
 if v_notification_event_id is null then select id into v_notification_event_id from platform.notification_events where dedupe_key=v_dedupe;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination)
 values(v_notification_event_id,'phone',v_phone) on conflict do nothing;
 select id into v_destination_id from platform.notification_destinations where notification_event_id=v_notification_event_id and destination_kind='phone' and destination=v_phone;
 v_intent_id:=platform_private.create_staged_communication_intent(v_notification_event_id,v_event.id,'event_invitation',v_event.id::text,
   (v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text,v_destination_id,v_phone,'whatsapp','invitation.manual',v_draft);
 return jsonb_build_object('communicationIntentId',v_intent_id);
end $function$;
revoke all on function platform_private.stage_public_registration_invitation(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;

do $route$
declare o oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;d text;n text;
anchor text:=E'    when \'list_communication_intents\' then';
injection text:=E'    when \'stage_public_registration_invitation\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_event_id\',\'p_phone\',\'p_custom_message\']);\n      return platform_private.stage_public_registration_invitation(v_session.device_id,(p_args->>\'p_operation_id\')::uuid,(p_args->>\'p_event_id\')::uuid,p_args->>\'p_phone\',p_args->>\'p_custom_message\');\n    when \'list_communication_intents\' then';
begin
 select pg_get_functiondef(o) into d;
 if position('stage_public_registration_invitation' in d)>0 then return;end if;
 if position(anchor in d)=0 then raise exception 'COMMUNICATION_INVITATION_DISPATCH_ANCHOR_MISMATCH';end if;
 n:=replace(d,anchor,injection);execute n;
end $route$;

do $verify$ declare d text:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);begin
 if position('stage_public_registration_invitation' in d)=0 then raise exception 'COMMUNICATION_INVITATION_DISPATCH_MISSING';end if;
end $verify$;

commit;
