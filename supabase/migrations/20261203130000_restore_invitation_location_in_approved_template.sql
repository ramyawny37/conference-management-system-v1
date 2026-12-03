begin;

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
begin
  if p_source_type='public_registration_request' then
    select * into r from reservations.public_registration_requests where id=p_source_id::uuid;
    if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    select channel.public_id into v_public_id from reservations.public_registration_channels channel where channel.id=r.channel_id and channel.event_id=r.event_id;
    if v_public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    v_title:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل' when 'rejected' then 'تم رفض طلب التسجيل' when 'waitlisted' then 'تم وضع طلب التسجيل في قائمة الانتظار' else 'تم تحديث طلب التسجيل' end;
    v_body:=case r.state when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.' when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.' when 'waitlisted' then 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.' else 'تم تحديث حالة طلب التسجيل الخاص بك.' end;
    if p_purpose like 'registration.member.%' then v_title:='تم تحديث حالة فرد من طلبك'; v_body:='تم تحديث حالة أحد الأفراد ضمن طلب التسجيل الخاص بك.'; end if;
    v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference;
  elsif p_source_type='event_invitation' then
    select * into e from reservations.events where id=p_source_id::uuid;
    select * into c from reservations.public_registration_channels where event_id=p_source_id::uuid;
    if e.id is null or c.public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    v_invitation_greeting:='بيك في بيتك';
    v_invitation_event_name:=e.name;
    v_invitation_event_date:=case when e.start_date=e.end_date then to_char(e.start_date,'DD/MM/YYYY') else to_char(e.start_date,'DD/MM/YYYY')||' – '||to_char(e.end_date,'DD/MM/YYYY') end;
    v_invitation_event_details:=v_invitation_event_date||case when nullif(btrim(coalesce(e.location,'')),'') is not null then E'\n📍 '||btrim(e.location) else '' end;
    v_target:='./public-registration.html?event='||c.public_id::text;
    v_title:='دعوة – '||e.name;
    v_body:=concat_ws(E'\n','أهلاً '||v_invitation_greeting||' 🌷','يسعدنا دعوتك للمشاركة في '||v_invitation_event_name||'.','موعد الفعالية: '||v_invitation_event_date,case when nullif(btrim(coalesce(e.location,'')),'') is not null then 'المكان: '||btrim(e.location) end,'نتمنى نشوفك ونفرح بوجودك معانا ❤️','للتعرف على التفاصيل وإتمام التسجيل، اضغط على الزر أدناه.');
    v_template_params:=jsonb_build_object('greeting',v_invitation_greeting,'eventName',v_invitation_event_name,'eventDate',v_invitation_event_details);
  elsif p_source_type in('booking','booking_type','payment_state','accommodation') then
    select * into b from reservations.bookings where id=p_source_id::uuid;
    if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    select participant.full_name into v_participant_name from reservations.participants participant where participant.id=b.participant_id;
    if v_participant_name is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    if p_purpose='booking.apologized' then v_title:='تم تسجيل الاعتذار';v_body:='تم تسجيل اعتذار الحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
    elsif p_source_type='payment_state' then v_title:='تحديث حالة الدفعة';v_body:='تم تحديث حالة الدفعات للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
    elsif p_source_type='accommodation' then v_title:='تحديث بيانات التسكين';v_body:='تم تحديث بيانات التسكين للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.';
    else v_title:='تحديث بيانات الحجز';v_body:='تم تحديث الحجز رقم '||b.booking_number||' إلى نوع '||b.booking_type_name_snapshot||'.';end if;
    v_target:='./?module=reservations&route=participants/'||b.id::text;
  else raise exception 'COMMUNICATION_RENDERER_UNSUPPORTED' using errcode='22023'; end if;
  return coalesce(p_current_draft,'{}'::jsonb)||jsonb_build_object('title',v_title,'body',v_body,'targetUrl',v_target)||v_template_params;
end
$function$;

revoke all on function platform_private.render_current_communication_draft(text,text,text,jsonb) from public,anon,authenticated,service_role;

commit;
