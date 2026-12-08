begin;
create or replace function reservations_private.correct_approved_public_registration_member_role(p_device_id uuid,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare m reservations.public_registration_request_members%rowtype;r reservations.public_registration_requests%rowtype;e reservations.events%rowtype;b reservations.bookings%rowtype;
ctx jsonb;replay jsonb;result jsonb;created jsonb;v_actor uuid;v_target text:=p_args->>'p_role';v_guardian uuid:=nullif(p_args->>'p_guardian_member_key','')::uuid;v_type uuid:=nullif(p_args->>'p_booking_type_id','')::uuid;v_op uuid:=(p_args->>'p_operation_id')::uuid;v_age int;v_booking_id uuid;
begin
 perform platform_private.require_exact_jsonb_keys(p_args,array['p_operation_id','p_member_id','p_role','p_guardian_member_key','p_booking_type_id']);
 select * into m from reservations.public_registration_request_members where id=(p_args->>'p_member_id')::uuid for update;
 if not found or m.review_state<>'approved' or m.resolved_person_id is null then raise exception 'PUBLIC_REGISTRATION_APPROVED_MEMBER_NOT_FOUND' using errcode='P0002';end if;
 select * into r from reservations.public_registration_requests where id=m.request_id;
 select * into e from reservations.events where id=r.event_id;
 ctx:=reservations_private.resolve_event_scope(p_device_id,e.id,'reservations.booking.update');v_actor:=(ctx->>'actorUserId')::uuid;
 replay:=reservations_private.begin_operation(v_op,ctx,'correct_public_registration_member_role',p_args);if replay is not null then return replay;end if;
 if v_target not in('adult','child_paid','child_dependent') or m.ordinal=0 then raise exception 'PUBLIC_REGISTRATION_MEMBER_ROLE_TRANSITION_INVALID' using errcode='22023';end if;
 if v_target like 'child_%' then
  if v_guardian is null or not exists(select 1 from reservations.public_registration_request_members g where g.request_id=m.request_id and g.member_key=v_guardian and g.review_state='approved' and g.role in('primary','adult') and g.resolved_person_id is not null) then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_INVALID' using errcode='22023';end if;
 else if v_guardian is not null then raise exception 'PUBLIC_REGISTRATION_GUARDIAN_NOT_ALLOWED' using errcode='22023';end if;end if;
 if (v_target='child_dependent' and v_type is not null) or (v_target<>'child_dependent' and v_type is null) then raise exception 'PUBLIC_REGISTRATION_BOOKING_TYPE_ROLE_MISMATCH' using errcode='22023';end if;
 if v_type is not null and not exists(select 1 from reservations.booking_types bt where bt.id=v_type and bt.event_id=e.id and (bt.active or bt.id=m.booking_type_id)) then raise exception 'PUBLIC_REGISTRATION_BOOKING_TYPE_INVALID' using errcode='22023';end if;
 v_age:=reservations_private.require_public_registration_member_age(e.start_date,m.date_of_birth,v_target);
 if v_target='adult' and char_length(btrim(m.phone))<7 then raise exception 'PUBLIC_REGISTRATION_ADULT_PHONE_REQUIRED' using errcode='22023';end if;

 if v_target='child_dependent' and m.booking_id is not null then
  select * into b from reservations.bookings where id=m.booking_id for update;
  if b.lifecycle_status<>'active' then raise exception 'PUBLIC_REGISTRATION_ROLE_BOOKING_NOT_ACTIVE' using errcode='55000';end if;
  if exists(select 1 from reservations.payments where booking_id=b.id and status='active')
    or exists(select 1 from reservations.attendance_records where booking_id=b.id and attended)
    or exists(select 1 from public.conference_accommodation_occupancies o join public.conference_participations cp on cp.id=o.participation_id where cp.person_id=m.resolved_person_id and cp.conference_id=e.conference_id)
    or exists(select 1 from public.conference_room_assignments ra join public.conference_accommodation_occupancies o on o.id=ra.key_holder_occupancy_id join public.conference_participations cp on cp.id=o.participation_id where cp.person_id=m.resolved_person_id and cp.conference_id=e.conference_id)
    or exists(select 1 from reservations.operational_reviews where booking_id=b.id and review_status='completed')
  then raise exception 'PUBLIC_REGISTRATION_ROLE_TRANSITION_HAS_OPERATIONAL_STATE' using errcode='55000';end if;
  update reservations.public_registration_request_members set role='child_dependent',guardian_member_key=v_guardian,booking_type_id=null,booking_id=null where id=m.id;
  update reservations.bookings set lifecycle_status='deleted',deleted_at=statement_timestamp(),deleted_by=v_actor,deleted_by_device_id=p_device_id,revision=revision+1,updated_at=statement_timestamp(),updated_by=v_actor where id=b.id;
  v_booking_id:=null;
 elsif m.booking_id is null then
  created:=reservations.mutate(p_device_id,'create_booking',reservations_private.public_registration_booking_args(uuid_generate_v5(v_op,'role-transition-booking'),e.id,v_type,m.full_name,case when v_target='child_paid' then coalesce(nullif(btrim(m.phone),''),(select phone from reservations.public_registration_request_members where request_id=m.request_id and member_key=v_guardian)) else m.phone end,v_age,m.church,m.governorate,m.city_or_village,m.service_sector,m.service_sector_other,m.notes,m.gender,m.date_of_birth,m.resolved_person_id));
  v_booking_id=(created->>'bookingId')::uuid;
  update reservations.public_registration_request_members set role=v_target,guardian_member_key=case when v_target='child_paid' then v_guardian end,booking_type_id=v_type,booking_id=v_booking_id where id=m.id;
 else
  select * into b from reservations.bookings where id=m.booking_id for update;
  if b.lifecycle_status<>'active' then raise exception 'PUBLIC_REGISTRATION_ROLE_BOOKING_NOT_ACTIVE' using errcode='55000';end if;
  update reservations.bookings set booking_type_id=v_type,booking_type_name_snapshot=bt.name,price_snapshot=bt.price,attendance_segments_snapshot=bt.eligible_attendance_segments,revision=reservations.bookings.revision+1,updated_at=statement_timestamp(),updated_by=v_actor from reservations.booking_types bt where reservations.bookings.id=b.id and bt.id=v_type;
  v_booking_id=b.id;
  update reservations.public_registration_request_members set role=v_target,guardian_member_key=case when v_target='child_paid' then v_guardian end,booking_type_id=v_type where id=m.id;
 end if;
 result:=jsonb_build_object('memberId',m.id,'role',v_target,'bookingId',v_booking_id);
 perform reservations_private.audit(ctx,'public_registration.member_role_corrected','public_registration_request_member',m.id,v_op,to_jsonb(m),result);
 return reservations_private.complete_operation(v_op,ctx,'correct_public_registration_member_role',p_args,result);
end $function$;
revoke all on function reservations_private.correct_approved_public_registration_member_role(uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function reservations.mutate(p_device_id uuid,p_operation text,p_args jsonb) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_result jsonb;v_intent_id uuid;v_operation_id uuid:=nullif(p_args->>'p_operation_id','')::uuid;
begin
 if p_operation='create_event' then v_result:=reservations_private.create_event_authorized(p_device_id,p_args);
 elsif p_operation='correct_public_registration_member_role' then v_result:=reservations_private.correct_approved_public_registration_member_role(p_device_id,p_args);
 else v_result:=reservations.mutate_pre_authorization_architecture_reconciliation(p_device_id,p_operation,p_args);end if;
 v_intent_id:=platform_private.stage_reservations_business_communication(p_operation,v_operation_id,p_args,v_result);
 if v_intent_id is not null then v_result:=v_result||jsonb_build_object('communicationIntentId',v_intent_id);end if;return v_result;
end $function$;
commit;