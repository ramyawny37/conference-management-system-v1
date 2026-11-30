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
  v_public_id uuid;
  v_title text;
  v_body text;
  v_target text;
begin
  if p_source_type<>'public_registration_request' then
    raise exception 'COMMUNICATION_RENDERER_UNSUPPORTED' using errcode='22023';
  end if;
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
  return coalesce(p_current_draft,'{}'::jsonb)
    || jsonb_build_object('title',v_title,'body',v_body,'targetUrl',v_target);
end
$function$;
revoke all on function platform_private.render_current_communication_draft(text,text,text,jsonb)
  from public,anon,authenticated,service_role;

create or replace function platform_private.transition_communication_intent(
  p_intent_id uuid,
  p_expected_revision bigint,
  p_action text,
  p_actor uuid,
  p_scheduled_for timestamptz default null,
  p_draft jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  i platform.communication_intents%rowtype;
  snapshot jsonb;
  target_state text;
  next_draft jsonb;
  v_cancellation_reason text;
begin
  select * into i from platform.communication_intents where id=p_intent_id for update;
  if not found then raise exception 'COMMUNICATION_INTENT_NOT_FOUND' using errcode='P0002'; end if;
  if i.review_revision<>p_expected_revision then raise exception 'COMMUNICATION_INTENT_REVISION_CONFLICT' using errcode='40001'; end if;
  if i.review_state='cancelled' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
  snapshot:=platform_private.communication_source_snapshot(i.source_aggregate_type,i.source_aggregate_id);

  if p_action='approve' then
    if i.review_state<>'pending_review' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
    if (snapshot->>'revision')::bigint<>i.source_revision or snapshot->>'fingerprint'<>i.dependency_fingerprint then
      target_state:='stale';
    else
      target_state:='ready';
    end if;
  elsif p_action='edit' then
    if i.review_state not in('pending_review','ready') or jsonb_typeof(p_draft)<>'object'
       or nullif(btrim(p_draft->>'body'),'') is null then
      raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';
    end if;
    target_state:='pending_review';
  elsif p_action='postpone' then
    if i.review_state not in('pending_review','ready') or p_scheduled_for is null
       or p_scheduled_for<=statement_timestamp() then
      raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';
    end if;
    target_state:='postponed';
  elsif p_action='resume' then
    if i.review_state<>'postponed' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
    target_state:='pending_review';
  elsif p_action='cancel' then
    if i.review_state not in('pending_review','postponed','ready','stale') then
      raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';
    end if;
    v_cancellation_reason:=nullif(btrim(p_draft->>'cancellationReason'),'');
    if v_cancellation_reason is null or char_length(v_cancellation_reason)>240 then
      raise exception 'COMMUNICATION_CANCELLATION_REASON_REQUIRED' using errcode='22023';
    end if;
    target_state:='cancelled';
  elsif p_action='regenerate' then
    if i.review_state<>'stale' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023'; end if;
    target_state:='pending_review';
  else
    raise exception 'COMMUNICATION_REVIEW_ACTION_INVALID' using errcode='22023';
  end if;

  next_draft:=case
    when p_action='edit' then p_draft
    when p_action='regenerate' then platform_private.render_current_communication_draft(
      i.source_aggregate_type,i.source_aggregate_id,i.message_purpose,i.draft_render_data
    )
    else i.draft_render_data
  end;
  update platform.communication_intents set
    review_state=target_state,
    scheduled_for=case when target_state='postponed' then p_scheduled_for else null end,
    source_revision=case when p_action='regenerate' then (snapshot->>'revision')::bigint else source_revision end,
    dependency_fingerprint=case when p_action='regenerate' then snapshot->>'fingerprint' else dependency_fingerprint end,
    draft_render_data=next_draft,
    review_revision=review_revision+1,
    updated_at=statement_timestamp(),
    updated_by=p_actor,
    reviewed_at=case when target_state='ready' then statement_timestamp() when target_state='pending_review' then null else reviewed_at end,
    reviewed_by=case when target_state='ready' then p_actor when target_state='pending_review' then null else reviewed_by end,
    cancelled_at=case when target_state='cancelled' then statement_timestamp() else null end,
    cancellation_reason=case when target_state='cancelled' then v_cancellation_reason else null end
  where id=i.id returning * into i;
  insert into platform.communication_intent_versions(
    intent_id,review_revision,review_state,source_revision,dependency_fingerprint,
    draft_render_data,changed_by,change_reason
  ) values(
    i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,
    i.draft_render_data,p_actor,p_action
  );
  return jsonb_build_object('intentId',i.id,'reviewState',i.review_state,'reviewRevision',i.review_revision);
end
$function$;
revoke all on function platform_private.transition_communication_intent(uuid,bigint,text,uuid,timestamptz,jsonb)
  from public,anon,authenticated,service_role;

create or replace function platform_private.refresh_communication_intent_states(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
  i platform.communication_intents%rowtype;
  snapshot jsonb;
  v_state text;
  v_reason text;
begin
  for i in
    select * from platform.communication_intents
    where event_id=p_event_id and review_state in('pending_review','postponed','ready')
    order by id for update
  loop
    v_state:=i.review_state;
    v_reason:=null;
    if i.review_state='postponed' and i.scheduled_for<=statement_timestamp() then
      v_state:='pending_review';
      v_reason:='postpone_due';
    end if;
    if v_state in('pending_review','ready') then
      snapshot:=platform_private.communication_source_snapshot(i.source_aggregate_type,i.source_aggregate_id);
      if (snapshot->>'revision')::bigint<>i.source_revision
         or snapshot->>'fingerprint'<>i.dependency_fingerprint then
        v_state:='stale';
        v_reason:='source_stale';
      end if;
    end if;
    if v_reason is not null then
      update platform.communication_intents set review_state=v_state,scheduled_for=null,
        review_revision=review_revision+1,updated_at=statement_timestamp(),updated_by=null,
        reviewed_at=case when v_state='ready' then reviewed_at else null end,
        reviewed_by=case when v_state='ready' then reviewed_by else null end
      where id=i.id returning * into i;
      insert into platform.communication_intent_versions(
        intent_id,review_revision,review_state,source_revision,dependency_fingerprint,
        draft_render_data,changed_by,change_reason
      ) values(
        i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,
        i.draft_render_data,null,v_reason
      );
    end if;
  end loop;
end
$function$;
revoke all on function platform_private.refresh_communication_intent_states(uuid)
  from public,anon,authenticated,service_role;

create or replace function platform_private.list_communication_intents(
  p_device_id uuid,p_event_id uuid,p_state text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  context jsonb;
  result jsonb;
begin
  context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.view');
  perform platform_private.refresh_communication_intent_states((context->>'eventId')::uuid);
  select coalesce(jsonb_agg(jsonb_build_object(
    'intentId',i.id,
    'notificationEventId',i.notification_event_id,
    'recipientName',case
      when i.source_aggregate_type='public_registration_request' then
        (select r.submitted_full_name from reservations.public_registration_requests r where r.id=i.source_aggregate_id::uuid)
      when i.source_aggregate_type in('booking','booking_type','payment_state','accommodation') then
        (select p.full_name from reservations.bookings b join reservations.participants p on p.id=b.participant_id where b.id=i.source_aggregate_id::uuid)
      else null
    end,
    'sourceAggregateType',i.source_aggregate_type,
    'sourceAggregateId',i.source_aggregate_id,
    'sourceRevision',i.source_revision,
    'dependencyFingerprint',i.dependency_fingerprint,
    'destination',i.normalized_destination,
    'channel',i.intended_channel,
    'messagePurpose',i.message_purpose,
    'draft',i.draft_render_data,
    'reviewState',i.review_state,
    'scheduledFor',i.scheduled_for,
    'policyVersion',i.policy_version,
    'reviewRevision',i.review_revision,
    'createdAt',i.created_at,
    'updatedAt',i.updated_at,
    'reviewedAt',i.reviewed_at,
    'cancelledAt',i.cancelled_at,
    'cancellationReason',i.cancellation_reason
  ) order by i.created_at desc,i.id),'[]'::jsonb) into result
  from platform.communication_intents i
  where i.event_id=(context->>'eventId')::uuid
    and (p_state is null or i.review_state=p_state);
  return jsonb_build_object('eventId',(context->>'eventId')::uuid,'intents',result);
end
$function$;
revoke all on function platform_private.list_communication_intents(uuid,uuid,text)
  from public,anon,authenticated,service_role;

do $verify$
declare
  d text:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);
begin
  if position('list_communication_intents' in d)=0
     or position('review_communication_intent' in d)=0 then
    raise exception 'COMMUNICATION_CANONICAL_DEVICE_DISPATCH_MISSING';
  end if;
  if exists(select 1 from platform.communication_event_policies where not review_required or auto_send) then
    raise exception 'COMMUNICATION_REVIEW_POLICY_UNSAFE';
  end if;
end
$verify$;

commit;
