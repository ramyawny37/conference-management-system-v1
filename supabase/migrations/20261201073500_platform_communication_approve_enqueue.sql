begin;

create or replace function platform_private.transition_communication_intent(
  p_intent_id uuid,p_expected_revision bigint,p_action text,p_actor uuid,
  p_scheduled_for timestamptz default null,p_draft jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  i platform.communication_intents%rowtype;
  snapshot jsonb;
  target_state text;
  next_draft jsonb;
  v_cancellation_reason text;
  v_queued boolean:=false;
begin
  select * into i from platform.communication_intents where id=p_intent_id for update;
  if not found then raise exception 'COMMUNICATION_INTENT_NOT_FOUND' using errcode='P0002'; end if;
  if i.review_revision<>p_expected_revision then raise exception 'COMMUNICATION_INTENT_REVISION_CONFLICT' using errcode='40001'; end if;
  if i.review_state in('cancelled','ready') then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
  snapshot:=platform_private.communication_source_snapshot(i.source_aggregate_type,i.source_aggregate_id);

  if p_action='approve' then
    if i.review_state<>'pending_review' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
    if (snapshot->>'revision')::bigint<>i.source_revision or snapshot->>'fingerprint'<>i.dependency_fingerprint then target_state:='stale';
    else target_state:='ready'; end if;
  elsif p_action='edit' then
    if i.review_state<>'pending_review' or jsonb_typeof(p_draft)<>'object'
       or nullif(btrim(p_draft->>'body'),'') is null then
      raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';
    end if;
    target_state:='pending_review';
  elsif p_action='postpone' then
    if i.review_state<>'pending_review' or p_scheduled_for is null or p_scheduled_for<=statement_timestamp() then
      raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';
    end if;
    target_state:='postponed';
  elsif p_action='resume' then
    if i.review_state<>'postponed' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
    target_state:='pending_review';
  elsif p_action='cancel' then
    if i.review_state not in('pending_review','postponed','stale') then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
    v_cancellation_reason:=nullif(btrim(p_draft->>'cancellationReason'),'');
    if v_cancellation_reason is null or char_length(v_cancellation_reason)>240 then
      raise exception 'COMMUNICATION_CANCELLATION_REASON_REQUIRED' using errcode='22023';
    end if;
    target_state:='cancelled';
  elsif p_action='regenerate' then
    if i.review_state<>'stale' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
    target_state:='pending_review';
  else raise exception 'COMMUNICATION_REVIEW_ACTION_INVALID' using errcode='22023'; end if;

  next_draft:=case
    when p_action='edit' then p_draft
    when p_action='regenerate' then platform_private.render_current_communication_draft(
      i.source_aggregate_type,i.source_aggregate_id,i.message_purpose,i.draft_render_data)
    else i.draft_render_data end;

  update platform.communication_intents set
    review_state=target_state,
    scheduled_for=case when target_state='postponed' then p_scheduled_for else null end,
    source_revision=case when p_action='regenerate' then (snapshot->>'revision')::bigint else source_revision end,
    dependency_fingerprint=case when p_action='regenerate' then snapshot->>'fingerprint' else dependency_fingerprint end,
    draft_render_data=next_draft,review_revision=review_revision+1,updated_at=statement_timestamp(),updated_by=p_actor,
    reviewed_at=case when target_state='ready' then statement_timestamp() when target_state='pending_review' then null else reviewed_at end,
    reviewed_by=case when target_state='ready' then p_actor when target_state='pending_review' then null else reviewed_by end,
    cancelled_at=case when target_state='cancelled' then statement_timestamp() else null end,
    cancellation_reason=case when target_state='cancelled' then v_cancellation_reason else null end
  where id=i.id returning * into i;

  if target_state='ready' then
    if i.destination_id is null or i.intended_channel not in('whatsapp','sms','email') then
      raise exception 'COMMUNICATION_DELIVERY_TARGET_INVALID' using errcode='22023';
    end if;
    insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)
    values(i.notification_event_id,i.destination_id,i.intended_channel)
    on conflict do nothing;
    select exists(
      select 1 from platform.notification_channel_deliveries d
      where d.notification_event_id=i.notification_event_id
        and d.destination_id=i.destination_id and d.channel=i.intended_channel
        and d.status in('pending','failed','sent')
    ) into v_queued;
    if not v_queued then raise exception 'COMMUNICATION_DELIVERY_ENQUEUE_FAILED' using errcode='40001'; end if;
  end if;

  insert into platform.communication_intent_versions(
    intent_id,review_revision,review_state,source_revision,dependency_fingerprint,draft_render_data,changed_by,change_reason
  ) values(i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,i.draft_render_data,p_actor,p_action);

  return jsonb_build_object('intentId',i.id,'reviewState',i.review_state,'reviewRevision',i.review_revision,'queuedDelivery',v_queued);
end $function$;
revoke all on function platform_private.transition_communication_intent(uuid,bigint,text,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.stage_reservations_business_communication(
  p_operation text,p_operation_id uuid,p_args jsonb,p_result jsonb
) returns uuid language plpgsql security definer set search_path='' as $function$
declare
  v_booking_id uuid;v_booking reservations.bookings%rowtype;v_participant reservations.participants%rowtype;
  v_source_type text;v_purpose text;v_snapshot jsonb;v_draft jsonb;v_event_id uuid;v_destination_id uuid;
  v_intent_id uuid;v_dedupe text;v_phone text;
begin
  if p_operation not in ('update_participant_booking','record_payment','cancel_booking') then return null; end if;
  if p_operation_id is null then raise exception 'COMMUNICATION_OPERATION_ID_REQUIRED' using errcode='22023'; end if;
  v_booking_id:=coalesce(nullif(p_result->>'bookingId','')::uuid,nullif(p_args->>'p_booking_id','')::uuid);
  if v_booking_id is null then return null; end if;
  select * into v_booking from reservations.bookings where id=v_booking_id;
  if not found then return null; end if;
  select * into v_participant from reservations.participants where id=v_booking.participant_id and scope_partition_id=v_booking.scope_partition_id;
  if not found or nullif(btrim(v_participant.phone),'') is null then return null; end if;
  v_phone:=platform_private.normalize_communication_phone_destination(v_participant.phone);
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
  insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_event_id,'phone',v_phone) on conflict do nothing;
  select id into v_destination_id from platform.notification_destinations where notification_event_id=v_event_id and destination_kind='phone' and destination=v_phone;
  v_intent_id:=platform_private.create_staged_communication_intent(v_event_id,v_booking.event_id,v_source_type,v_booking.id::text,(v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text,v_destination_id,v_phone,'whatsapp',v_purpose,v_draft);
  return v_intent_id;
end $function$;
revoke all on function platform_private.stage_reservations_business_communication(text,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.dispatch_public_registration_decision_notification(p_outbox_id uuid)
returns void language plpgsql security definer set search_path='' as $function$
declare
  o platform.notification_outbox%rowtype;r reservations.public_registration_requests%rowtype;
  v_event_id uuid;v_destination_id uuid;v_phone text;
begin
  select * into o from platform.notification_outbox where id=p_outbox_id;
  if not found or o.event_type<>'public_registration.decision' or nullif(btrim(o.operation_identity),'') is null
     or o.communication_source_revision is null or o.communication_dependency_fingerprint is null or o.communication_purpose is null then
    raise exception 'PUBLIC_REGISTRATION_DECISION_OUTBOX_INVALID' using errcode='22023';
  end if;
  select * into r from reservations.public_registration_requests where id=o.resource_id::uuid;
  if not found or r.event_id::text is distinct from o.scope_id then raise exception 'PUBLIC_REGISTRATION_DECISION_OUTBOX_SCOPE_INVALID' using errcode='40001'; end if;
  insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)
  values(o.event_type,o.module_key,o.resource_type,o.resource_id,o.scope_type,o.scope_id,o.title,o.body,o.target_url,o.dedupe_key)
  on conflict(dedupe_key) do nothing returning id into v_event_id;
  if v_event_id is null then select id into v_event_id from platform.notification_events where dedupe_key=o.dedupe_key; end if;
  if nullif(btrim(r.submitted_phone),'') is not null then
    v_phone:=platform_private.normalize_communication_phone_destination(r.submitted_phone);
    insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_event_id,'phone',v_phone) on conflict do nothing;
    select id into v_destination_id from platform.notification_destinations where notification_event_id=v_event_id and destination_kind='phone' and destination=v_phone;
    perform platform_private.create_staged_communication_intent(v_event_id,r.event_id,'public_registration_request',r.id::text,
      o.communication_source_revision,o.communication_dependency_fingerprint,o.operation_identity,v_destination_id,v_phone,'whatsapp',
      o.communication_purpose,jsonb_build_object('title',o.title,'body',o.body,'targetUrl',o.target_url));
  end if;
  insert into platform.notification_destinations(notification_event_id,destination_kind,applicant_push_subscription_id)
  select v_event_id,'applicant_push_subscription',s.id from platform.notification_applicant_push_subscriptions s
  where s.request_id=r.id and s.active on conflict do nothing;
  insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)
  select v_event_id,d.id,'web_push' from platform.notification_destinations d
  where d.notification_event_id=v_event_id and d.destination_kind='applicant_push_subscription' on conflict do nothing;
end $function$;
revoke all on function platform_private.dispatch_public_registration_decision_notification(uuid) from public,anon,authenticated,service_role;

do $verify$
begin
  if exists(
    select 1 from platform.notification_channel_deliveries d
    where d.channel in('whatsapp','sms','email') and d.status in('pending','failed')
      and not exists(
        select 1 from platform.communication_intents i
        where i.notification_event_id=d.notification_event_id and i.destination_id=d.destination_id
          and i.intended_channel=d.channel and i.review_state='ready'
      )
  ) then raise exception 'UNREVIEWED_EXTERNAL_DELIVERY_PRESENT'; end if;
end $verify$;

commit;
