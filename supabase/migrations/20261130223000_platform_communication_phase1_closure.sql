begin;

alter table platform.notification_outbox
  add column if not exists operation_identity text,
  add column if not exists communication_source_revision bigint,
  add column if not exists communication_dependency_fingerprint text,
  add column if not exists communication_purpose text;

alter table platform.notification_outbox
  drop constraint if exists notification_outbox_operation_identity_check;
alter table platform.notification_outbox
  add constraint notification_outbox_operation_identity_check check(
    (operation_identity is null and communication_source_revision is null
      and communication_dependency_fingerprint is null and communication_purpose is null)
    or (char_length(operation_identity) between 1 and 240
      and communication_source_revision>=1
      and communication_dependency_fingerprint~'^[0-9a-f]{64}$'
      and communication_purpose~'^[a-z][a-z0-9_.-]{2,80}$')
  );

create or replace function platform_private.stage_public_registration_decision_notification(
  p_request_id uuid,
  p_operation_id uuid,
  p_state text
) returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
  r reservations.public_registration_requests%rowtype;
  v_public_id uuid;
  v_title text;
  v_body text;
  v_target text;
  v_dedupe text;
  v_snapshot jsonb;
begin
  if p_request_id is null or p_operation_id is null or p_state not in('approved','rejected','waitlisted') then
    raise exception 'PUBLIC_REGISTRATION_DECISION_NOTIFICATION_INVALID' using errcode='22023';
  end if;

  select * into r
  from reservations.public_registration_requests
  where id=p_request_id;
  if not found or r.state is distinct from p_state or r.decision_operation_id is distinct from p_operation_id then
    raise exception 'PUBLIC_REGISTRATION_DECISION_NOTIFICATION_SCOPE_INVALID' using errcode='40001';
  end if;

  select c.public_id into v_public_id
  from reservations.public_registration_channels c
  where c.id=r.channel_id and c.event_id=r.event_id;
  if v_public_id is null then
    raise exception 'PUBLIC_REGISTRATION_DECISION_NOTIFICATION_SCOPE_INVALID' using errcode='40001';
  end if;

  v_title:=case p_state when 'approved' then 'تم اعتماد طلب التسجيل' when 'rejected' then 'تم رفض طلب التسجيل' else 'تم وضع طلب التسجيل في قائمة الانتظار' end;
  v_body:=case p_state when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.' when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.' else 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.' end;
  v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference;
  v_dedupe:='public-registration-decision:'||r.id::text||':'||p_operation_id::text;
  v_snapshot:=platform_private.communication_source_snapshot('public_registration_request',r.id::text);

  insert into platform.notification_outbox(
    event_type,module_key,resource_type,resource_id,scope_type,scope_id,
    title,body,target_url,dedupe_key,operation_identity,communication_source_revision,
    communication_dependency_fingerprint,communication_purpose
  ) values(
    'public_registration.decision','reservations','public_registration_request',r.id::text,
    'event',r.event_id::text,v_title,v_body,v_target,v_dedupe,p_operation_id::text,
    (v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint','registration.'||p_state
  ) on conflict(dedupe_key) do nothing;
end
$function$;
revoke all on function platform_private.stage_public_registration_decision_notification(uuid,uuid,text) from public,anon,authenticated,service_role;

create or replace function platform_private.stage_public_registration_member_decision_notification(
  p_request_id uuid,
  p_member_key uuid,
  p_operation_id uuid,
  p_state text
) returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
  r reservations.public_registration_requests%rowtype;
  m reservations.public_registration_request_members%rowtype;
  v_public_id uuid;
  v_title text;
  v_body text;
  v_target text;
  v_dedupe text;
  v_snapshot jsonb;
begin
  if p_request_id is null or p_member_key is null or p_operation_id is null
     or p_state not in('approved','rejected','waitlisted') then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_DECISION_INVALID' using errcode='22023';
  end if;

  select * into r from reservations.public_registration_requests where id=p_request_id;
  select * into m from reservations.public_registration_request_members
  where request_id=p_request_id and member_key=p_member_key;
  if not found or m.review_state is distinct from p_state or m.decision_operation_id is distinct from p_operation_id then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_DECISION_NOTIFICATION_SCOPE_INVALID' using errcode='40001';
  end if;

  select c.public_id into v_public_id
  from reservations.public_registration_channels c
  where c.id=r.channel_id and c.event_id=r.event_id;
  if r.id is null or v_public_id is null then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_DECISION_NOTIFICATION_SCOPE_INVALID' using errcode='40001';
  end if;

  v_title:=case p_state when'approved'then'تم اعتماد فرد من طلبك' when'rejected'then'تم رفض فرد من طلبك' else'تم وضع فرد في قائمة الانتظار'end;
  v_body:=case p_state when'approved'then'تم اعتماد '||m.full_name||' ضمن طلب التسجيل.' when'rejected'then'تم رفض '||m.full_name||' ضمن طلب التسجيل.' else'تم وضع '||m.full_name||' في قائمة الانتظار.'end;
  v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||r.request_reference;
  v_dedupe:='public-registration-member-decision:'||r.id::text||':'||m.member_key::text||':'||p_operation_id::text;
  v_snapshot:=platform_private.communication_source_snapshot('public_registration_request',r.id::text);

  insert into platform.notification_outbox(
    event_type,module_key,resource_type,resource_id,scope_type,scope_id,
    title,body,target_url,dedupe_key,operation_identity,communication_source_revision,
    communication_dependency_fingerprint,communication_purpose
  ) values(
    'public_registration.decision','reservations','public_registration_request',r.id::text,
    'event',r.event_id::text,v_title,v_body,v_target,v_dedupe,p_operation_id::text,
    (v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint','registration.member.'||p_state
  ) on conflict(dedupe_key) do nothing;
end
$function$;
revoke all on function platform_private.stage_public_registration_member_decision_notification(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;

create or replace function platform_private.create_staged_communication_intent(
  p_notification_event_id uuid,p_event_id uuid,p_source_type text,p_source_id text,
  p_source_revision bigint,p_dependency_fingerprint text,p_operation_identity text,
  p_destination_id uuid,p_normalized_destination text,p_channel text,p_purpose text,p_draft jsonb
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_intent_id uuid;
  v_policy_version integer;
begin
  if p_channel not in('whatsapp','sms','email') or jsonb_typeof(p_draft)<>'object'
     or p_source_revision<1 or p_dependency_fingerprint!~'^[0-9a-f]{64}$' then
    raise exception 'COMMUNICATION_INTENT_INVALID' using errcode='22023';
  end if;
  select coalesce(policy_version,1) into v_policy_version
  from platform.communication_event_policies where event_id=p_event_id;
  v_policy_version:=coalesce(v_policy_version,1);
  insert into platform.communication_intents(
    event_id,notification_event_id,destination_id,source_aggregate_type,source_aggregate_id,
    source_revision,dependency_fingerprint,operation_identity,normalized_destination,
    intended_channel,message_purpose,draft_render_data,policy_version
  ) values(
    p_event_id,p_notification_event_id,p_destination_id,p_source_type,p_source_id,
    p_source_revision,p_dependency_fingerprint,p_operation_identity,lower(btrim(p_normalized_destination)),
    p_channel,p_purpose,p_draft,v_policy_version
  ) on conflict(notification_event_id,normalized_destination,intended_channel,policy_version)
    do nothing returning id into v_intent_id;
  if v_intent_id is null then
    select id into v_intent_id from platform.communication_intents
    where notification_event_id=p_notification_event_id
      and normalized_destination=lower(btrim(p_normalized_destination))
      and intended_channel=p_channel and policy_version=v_policy_version;
  end if;
  insert into platform.communication_intent_versions(
    intent_id,review_revision,review_state,source_revision,dependency_fingerprint,draft_render_data,change_reason
  ) select i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,
      i.draft_render_data,'created'
    from platform.communication_intents i where i.id=v_intent_id
  on conflict do nothing;
  return v_intent_id;
end
$function$;
revoke all on function platform_private.create_staged_communication_intent(uuid,uuid,text,text,bigint,text,text,uuid,text,text,text,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.dispatch_public_registration_decision_notification(p_outbox_id uuid)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
  o platform.notification_outbox%rowtype;
  r reservations.public_registration_requests%rowtype;
  v_event_id uuid;
  v_destination_id uuid;
begin
  select * into o from platform.notification_outbox where id=p_outbox_id;
  if not found or o.event_type<>'public_registration.decision'
     or nullif(btrim(o.operation_identity),'') is null
     or o.communication_source_revision is null
     or o.communication_dependency_fingerprint is null
     or o.communication_purpose is null then
    raise exception 'PUBLIC_REGISTRATION_DECISION_OUTBOX_INVALID' using errcode='22023';
  end if;

  select * into r from reservations.public_registration_requests where id=o.resource_id::uuid;
  if not found or r.event_id::text is distinct from o.scope_id then
    raise exception 'PUBLIC_REGISTRATION_DECISION_OUTBOX_SCOPE_INVALID' using errcode='40001';
  end if;
  insert into platform.notification_events(
    event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key
  ) values(
    o.event_type,o.module_key,o.resource_type,o.resource_id,o.scope_type,o.scope_id,
    o.title,o.body,o.target_url,o.dedupe_key
  ) on conflict(dedupe_key) do nothing returning id into v_event_id;
  if v_event_id is null then
    select id into v_event_id from platform.notification_events where dedupe_key=o.dedupe_key;
  end if;

  if nullif(btrim(r.submitted_phone),'') is not null then
    insert into platform.notification_destinations(notification_event_id,destination_kind,destination)
    values(v_event_id,'phone',r.submitted_phone) on conflict do nothing;
    select id into v_destination_id from platform.notification_destinations
    where notification_event_id=v_event_id and destination_kind='phone' and destination=r.submitted_phone;
    perform platform_private.create_staged_communication_intent(
      v_event_id,r.event_id,'public_registration_request',r.id::text,
      o.communication_source_revision,o.communication_dependency_fingerprint,o.operation_identity,
      v_destination_id,r.submitted_phone,'whatsapp',o.communication_purpose,
      jsonb_build_object('title',o.title,'body',o.body,'targetUrl',o.target_url)
    );
  end if;

  insert into platform.notification_destinations(notification_event_id,destination_kind,applicant_push_subscription_id)
  select v_event_id,'applicant_push_subscription',s.id
  from platform.notification_applicant_push_subscriptions s
  where s.request_id=r.id and s.active
  on conflict do nothing;

  insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel)
  select v_event_id,d.id,'web_push'
  from platform.notification_destinations d
  where d.notification_event_id=v_event_id and d.destination_kind='applicant_push_subscription'
  on conflict do nothing;
end
$function$;
revoke all on function platform_private.dispatch_public_registration_decision_notification(uuid) from public,anon,authenticated,service_role;

create or replace function platform.dispatch_notification_outbox(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_row platform.notification_outbox%rowtype;
  v_dispatched integer := 0;
  v_failed integer := 0;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'PLATFORM_NOTIFICATION_BACKEND_REQUIRED' using errcode='42501';
  end if;

  for v_row in
    select o.* from platform.notification_outbox o
    where o.dispatched_at is null
      and (o.last_dispatch_attempt_at is null or o.last_dispatch_attempt_at <= statement_timestamp()
        - make_interval(secs => least(1800, 30 * (2 ^ least(o.dispatch_attempt_count, 6)))))
    order by o.created_at,o.id for update skip locked
    limit least(greatest(coalesce(p_limit,100),1),100)
  loop
    begin
      if v_row.event_type='public_registration.decision' then
        perform platform_private.dispatch_public_registration_decision_notification(v_row.id);
      else
        perform platform_private.enqueue_notification_core(
          v_row.event_type,v_row.module_key,v_row.resource_type,v_row.resource_id,
          v_row.scope_type,v_row.scope_id,v_row.title,v_row.body,v_row.target_url,v_row.dedupe_key
        );
      end if;
      update platform.notification_outbox
      set dispatched_at=statement_timestamp(),dispatch_attempt_count=dispatch_attempt_count+1,
          last_dispatch_attempt_at=statement_timestamp(),last_dispatch_error=null
      where id=v_row.id;
      v_dispatched:=v_dispatched+1;
    exception when others then
      update platform.notification_outbox
      set dispatch_attempt_count=dispatch_attempt_count+1,last_dispatch_attempt_at=statement_timestamp(),
          last_dispatch_error=left(sqlstate||':'||sqlerrm,1000)
      where id=v_row.id;
      v_failed:=v_failed+1;
    end;
  end loop;
  return jsonb_build_object('dispatched',v_dispatched,'failed',v_failed);
end
$function$;
revoke all on function platform.dispatch_notification_outbox(integer) from public,anon,authenticated;
grant execute on function platform.dispatch_notification_outbox(integer) to service_role;

do $patch_request$
declare
  d text;
  n text;
begin
  d:=pg_get_functiondef('reservations_private.decide_public_registration_request(uuid,uuid,uuid,bigint,text,uuid,text)'::regprocedure);
  if position('stage_public_registration_decision_notification(r.id,p_operation_id' in d)>0 then
    raise exception 'PUBLIC_REGISTRATION_DECISION_OPERATION_EMISSION_ALREADY_PRESENT';
  end if;
  if regexp_count(d,'return v_result;')<>2
     or position('return replay_request.decision_result;' in d)=0 then
    raise exception 'PUBLIC_REGISTRATION_DECISION_OPERATION_EMISSION_ANCHOR_MISMATCH';
  end if;
  n:=replace(d,'return replay_request.decision_result;',
    'perform platform_private.stage_public_registration_decision_notification(replay_request.id,p_operation_id,replay_request.state);'||E'\n    return replay_request.decision_result;');
  n:=replace(n,'return v_result;',
    'perform platform_private.stage_public_registration_decision_notification(r.id,p_operation_id,(select state from reservations.public_registration_requests where id=r.id));'||E'\n    return v_result;');
  execute n;
end
$patch_request$;

do $patch_member_replay$
declare
  d text;
  n text;
  anchor text:='return jsonb_build_object(''memberKey'',m.member_key,''reviewState'',m.review_state,''resolvedPersonId'',m.resolved_person_id,''bookingId'',m.booking_id,''requestId'',r.id,''members'',reservations_private.public_registration_members_json(r.id));';
begin
  d:=pg_get_functiondef('reservations_private.decide_public_registration_added_member(uuid,uuid,uuid,uuid,text,uuid,text)'::regprocedure);
  if position(anchor in d)=0 then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_REPLAY_EMISSION_ANCHOR_MISMATCH';
  end if;
  n:=replace(d,anchor,
    'perform platform_private.stage_public_registration_member_decision_notification(r.id,m.member_key,p_operation_id,m.review_state);'||E'\n    '||anchor);
  execute n;
end
$patch_member_replay$;

drop trigger if exists public_registration_decision_notification on reservations.public_registration_requests;
drop function if exists platform_private.stage_public_registration_decision_notification();

do $guards$
begin
  if exists(
    select 1 from pg_trigger
    where tgrelid='reservations.public_registration_requests'::regclass
      and tgname='public_registration_decision_notification' and not tgisinternal
  ) or to_regprocedure('platform_private.stage_public_registration_decision_notification()') is not null then
    raise exception 'PUBLIC_REGISTRATION_DECISION_TRIGGER_RETIREMENT_FAILED';
  end if;
  if position('stage_public_registration_decision_notification' in pg_get_functiondef(
    'reservations_private.decide_public_registration_request(uuid,uuid,uuid,bigint,text,uuid,text)'::regprocedure
  ))=0 then
    raise exception 'PUBLIC_REGISTRATION_DECISION_CANONICAL_EMISSION_MISSING';
  end if;
  if position('stage_public_registration_member_decision_notification' in pg_get_functiondef(
    'reservations_private.decide_public_registration_added_member(uuid,uuid,uuid,uuid,text,uuid,text)'::regprocedure
  ))=0 then
    raise exception 'PUBLIC_REGISTRATION_MEMBER_DECISION_CANONICAL_EMISSION_MISSING';
  end if;
end
$guards$;

commit;
