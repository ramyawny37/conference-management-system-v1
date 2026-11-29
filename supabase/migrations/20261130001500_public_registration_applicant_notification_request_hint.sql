create or replace function platform_private.stage_public_registration_decision_notification() returns trigger language plpgsql security definer set search_path='' as $function$
declare v_event_id uuid;v_title text;v_body text;v_target text;v_dedupe text;v_destination_id uuid;v_public_id uuid;
begin
 if new.state not in('approved','rejected','waitlisted') or new.state is not distinct from old.state then return new;end if;
 select c.public_id into v_public_id from reservations.public_registration_channels c where c.id=new.channel_id;
 v_title:=case new.state when 'approved' then 'تم اعتماد طلب التسجيل' when 'rejected' then 'تم رفض طلب التسجيل' else 'تم وضع طلب التسجيل في قائمة الانتظار' end;
 v_body:=case new.state when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.' when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.' else 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.' end;
 v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||new.request_reference;
 v_dedupe:='public-registration-decision:'||new.id::text||':'||new.revision::text;
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key) values('public_registration.decision','reservations','public_registration_request',new.id::text,'event',new.event_id::text,v_title,v_body,v_target,v_dedupe) on conflict(dedupe_key) do update set dedupe_key=excluded.dedupe_key returning id into v_event_id;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_event_id,'phone',new.submitted_phone) on conflict do nothing;
 select id into v_destination_id from platform.notification_destinations where notification_event_id=v_event_id and destination_kind='phone' and destination=new.submitted_phone;
 insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel) values(v_event_id,v_destination_id,'whatsapp'),(v_event_id,v_destination_id,'sms') on conflict do nothing;
 insert into platform.notification_destinations(notification_event_id,destination_kind,applicant_push_subscription_id)
 select v_event_id,'applicant_push_subscription',s.id from platform.notification_applicant_push_subscriptions s where s.request_id=new.id and s.active on conflict do nothing;
 insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)
 select v_event_id,d.id,'web_push' from platform.notification_destinations d where d.notification_event_id=v_event_id and d.destination_kind='applicant_push_subscription' on conflict do nothing;
 return new;
end $function$;

revoke all on function platform_private.stage_public_registration_decision_notification() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION platform_private.stage_public_registration_member_decision_notification(p_request_id uuid, p_member_key uuid, p_operation_id uuid, p_state text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r reservations.public_registration_requests%rowtype;m reservations.public_registration_request_members%rowtype;v_event_id uuid;v_destination_id uuid;v_public_id uuid;v_title text;v_body text;begin
 if p_state not in('approved','rejected','waitlisted')then raise exception 'PUBLIC_REGISTRATION_MEMBER_DECISION_INVALID' using errcode='22023';end if;
 select * into r from reservations.public_registration_requests where id=p_request_id;select * into m from reservations.public_registration_request_members where request_id=p_request_id and member_key=p_member_key;select public_id into v_public_id from reservations.public_registration_channels where id=r.channel_id;
 v_title:=case p_state when'approved'then'تم اعتماد فرد من طلبك' when'rejected'then'تم رفض فرد من طلبك' else'تم وضع فرد في قائمة الانتظار'end;
 v_body:=case p_state when'approved'then'تم اعتماد '||m.full_name||' ضمن طلب التسجيل.' when'rejected'then'تم رفض '||m.full_name||' ضمن طلب التسجيل.' else'تم وضع '||m.full_name||' في قائمة الانتظار.'end;
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)
 values('public_registration.decision','reservations','public_registration_request',r.id::text,'event',r.event_id::text,v_title,v_body,'./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference,'public-registration-member-decision:'||p_operation_id::text)
 on conflict(dedupe_key)do update set dedupe_key=excluded.dedupe_key returning id into v_event_id;
 if nullif(btrim(r.submitted_phone),'')is not null then insert into platform.notification_destinations(notification_event_id,destination_kind,destination)values(v_event_id,'phone',r.submitted_phone)on conflict do nothing;select id into v_destination_id from platform.notification_destinations where notification_event_id=v_event_id and destination_kind='phone' and destination=r.submitted_phone;insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)values(v_event_id,v_destination_id,'whatsapp'),(v_event_id,v_destination_id,'sms')on conflict do nothing;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,applicant_push_subscription_id)select v_event_id,'applicant_push_subscription',s.id from platform.notification_applicant_push_subscriptions s where s.request_id=r.id and s.active on conflict do nothing;
 insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)select v_event_id,d.id,'web_push' from platform.notification_destinations d where d.notification_event_id=v_event_id and d.destination_kind='applicant_push_subscription' on conflict do nothing;
end $function$

;

revoke all on function platform_private.stage_public_registration_member_decision_notification(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
