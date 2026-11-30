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
  v_public_id uuid;
  v_participant_name text;
  v_title text;
  v_body text;
  v_target text;
begin
  if p_source_type='public_registration_request' then
    select * into r from reservations.public_registration_requests where id=p_source_id::uuid;
    if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    select c.public_id into v_public_id
    from reservations.public_registration_channels c
    where c.id=r.channel_id and c.event_id=r.event_id;
    if v_public_id is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    v_title:=case r.state
      when 'approved' then 'تم اعتماد طلب التسجيل'
      when 'rejected' then 'تم رفض طلب التسجيل'
      when 'waitlisted' then 'تم وضع طلب التسجيل في قائمة الانتظار'
      else 'تم تحديث طلب التسجيل'
    end;
    v_body:=case r.state
      when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.'
      when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.'
      when 'waitlisted' then 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.'
      else 'تم تحديث حالة طلب التسجيل الخاص بك.'
    end;
    if p_purpose like 'registration.member.%' then
      v_title:='تم تحديث حالة فرد من طلبك';
      v_body:='تم تحديث حالة أحد الأفراد ضمن طلب التسجيل الخاص بك.';
    end if;
    v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference;
  elsif p_source_type in('booking','booking_type','payment_state','accommodation') then
    select * into b from reservations.bookings where id=p_source_id::uuid;
    if not found then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    select participant.full_name into v_participant_name
    from reservations.participants participant where participant.id=b.participant_id;
    if v_participant_name is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002'; end if;
    v_title:=case p_source_type
      when 'payment_state' then 'تحديث حالة الدفعة'
      when 'accommodation' then 'تحديث بيانات التسكين'
      else 'تحديث بيانات الحجز'
    end;
    v_body:=case p_source_type
      when 'payment_state' then 'تم تحديث حالة الدفعات للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.'
      when 'accommodation' then 'تم تحديث بيانات التسكين للحجز رقم '||b.booking_number||' باسم '||v_participant_name||'.'
      else 'تم تحديث الحجز رقم '||b.booking_number||' إلى نوع '||b.booking_type_name_snapshot||'.'
    end;
    v_target:='./?module=reservations&route=participants/'||b.id::text;
  else
    raise exception 'COMMUNICATION_RENDERER_UNSUPPORTED' using errcode='22023';
  end if;
  return coalesce(p_current_draft,'{}'::jsonb)
    || jsonb_build_object('title',v_title,'body',v_body,'targetUrl',v_target);
end
$function$;
revoke all on function platform_private.render_current_communication_draft(text,text,text,jsonb)
  from public,anon,authenticated,service_role;

commit;
