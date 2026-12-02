begin;

alter table platform.communication_event_policies drop constraint if exists communication_event_policies_check;
alter table platform.communication_event_policies drop constraint if exists communication_event_policies_mode_check;
alter table platform.communication_event_policies add constraint communication_event_policies_mode_check check (not (review_required and auto_send));

create or replace function platform_private.communication_policy_mode(p_event_id uuid,p_purpose text)
returns text language plpgsql stable security definer set search_path='' as $function$
declare v_enabled boolean;v_policy jsonb;v_mode text;
begin
 select enabled,message_policy into v_enabled,v_policy from platform.communication_event_policies where event_id=p_event_id;
 if not found then return 'ask';end if;
 if not v_enabled then return 'off';end if;
 v_mode:=coalesce(v_policy->p_purpose->>'mode','ask');
 if v_mode not in('ask','auto','off') then raise exception 'COMMUNICATION_POLICY_INVALID' using errcode='22023';end if;
 return v_mode;
end $function$;
revoke all on function platform_private.communication_policy_mode(uuid,text) from public,anon,authenticated,service_role;

create or replace function platform_private.get_communication_event_policy(p_device_id uuid,p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare context jsonb;p platform.communication_event_policies%rowtype;
begin
 context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.view');
 select * into p from platform.communication_event_policies where event_id=(context->>'eventId')::uuid;
 if not found then return jsonb_build_object('eventId',(context->>'eventId')::uuid,'enabled',true,'policyVersion',0,'messagePolicy','{}'::jsonb);end if;
 return jsonb_build_object('eventId',p.event_id,'enabled',p.enabled,'policyVersion',p.policy_version,'messagePolicy',p.message_policy);
end $function$;
revoke all on function platform_private.get_communication_event_policy(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function platform_private.configure_communication_event_policy(p_device_id uuid,p_event_id uuid,p_expected_version integer,p_enabled boolean,p_message_policy jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare context jsonb;actor uuid;result platform.communication_event_policies%rowtype;kv record;
begin
 if jsonb_typeof(p_message_policy)<>'object' then raise exception 'COMMUNICATION_POLICY_INVALID' using errcode='22023';end if;
 for kv in select key,value from jsonb_each(p_message_policy) loop
  if kv.key not in('registration.approved','registration.rejected','registration.waitlisted','booking.updated','booking.apologized','payment.updated','accommodation.updated','invitation.manual')
     or jsonb_typeof(kv.value)<>'object' or coalesce(kv.value->>'mode','') not in('ask','auto','off')
  then raise exception 'COMMUNICATION_POLICY_INVALID' using errcode='22023';end if;
 end loop;
 context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.configure');actor:=(context->>'actorUserId')::uuid;
 insert into platform.communication_event_policies(event_id,enabled,review_required,auto_send,policy_version,message_policy,created_by,updated_by)
 values((context->>'eventId')::uuid,p_enabled,true,false,1,p_message_policy,actor,actor)
 on conflict(event_id) do update set enabled=excluded.enabled,review_required=true,auto_send=false,
 policy_version=platform.communication_event_policies.policy_version+1,message_policy=excluded.message_policy,updated_at=statement_timestamp(),updated_by=actor
 where platform.communication_event_policies.policy_version=p_expected_version returning * into result;
 if result.event_id is null then raise exception 'COMMUNICATION_POLICY_REVISION_CONFLICT' using errcode='40001';end if;
 return jsonb_build_object('eventId',result.event_id,'enabled',result.enabled,'policyVersion',result.policy_version,'messagePolicy',result.message_policy);
end $function$;
revoke all on function platform_private.configure_communication_event_policy(uuid,uuid,integer,boolean,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.create_staged_communication_intent(
 p_notification_event_id uuid,p_event_id uuid,p_source_type text,p_source_id text,p_source_revision bigint,p_dependency_fingerprint text,
 p_operation_identity text,p_destination_id uuid,p_normalized_destination text,p_channel text,p_purpose text,p_draft jsonb)
returns uuid language plpgsql security definer set search_path='' as $function$
declare v_intent_id uuid;v_policy_version integer;v_mode text;
begin
 if p_channel not in('whatsapp','sms','email') or jsonb_typeof(p_draft)<>'object' or p_source_revision<1 or p_dependency_fingerprint!~'^[0-9a-f]{64}$'
 then raise exception 'COMMUNICATION_INTENT_INVALID' using errcode='22023';end if;
 v_mode:=platform_private.communication_policy_mode(p_event_id,p_purpose);
 if v_mode='off' then return null;end if;
 select coalesce(policy_version,1) into v_policy_version from platform.communication_event_policies where event_id=p_event_id;v_policy_version:=coalesce(v_policy_version,1);
 insert into platform.communication_intents(event_id,notification_event_id,destination_id,source_aggregate_type,source_aggregate_id,source_revision,dependency_fingerprint,operation_identity,normalized_destination,intended_channel,message_purpose,draft_render_data,policy_version)
 values(p_event_id,p_notification_event_id,p_destination_id,p_source_type,p_source_id,p_source_revision,p_dependency_fingerprint,p_operation_identity,lower(btrim(p_normalized_destination)),p_channel,p_purpose,p_draft,v_policy_version)
 on conflict(notification_event_id,normalized_destination,intended_channel,policy_version) do nothing returning id into v_intent_id;
 if v_intent_id is null then select id into v_intent_id from platform.communication_intents where notification_event_id=p_notification_event_id and normalized_destination=lower(btrim(p_normalized_destination)) and intended_channel=p_channel and policy_version=v_policy_version;end if;
 insert into platform.communication_intent_versions(intent_id,review_revision,review_state,source_revision,dependency_fingerprint,draft_render_data,change_reason)
 select i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,i.draft_render_data,'created' from platform.communication_intents i where i.id=v_intent_id on conflict do nothing;
 if v_mode='auto' then
  update platform.communication_intents set review_state='ready',review_revision=review_revision+1,reviewed_at=statement_timestamp(),updated_at=statement_timestamp() where id=v_intent_id and review_state='pending_review';
  insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel) values(p_notification_event_id,p_destination_id,p_channel) on conflict do nothing;
  insert into platform.communication_intent_versions(intent_id,review_revision,review_state,source_revision,dependency_fingerprint,draft_render_data,change_reason)
  select i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,i.draft_render_data,'policy_auto_send' from platform.communication_intents i where i.id=v_intent_id on conflict do nothing;
  return null;
 end if;
 return v_intent_id;
end $function$;
revoke all on function platform_private.create_staged_communication_intent(uuid,uuid,text,text,bigint,text,text,uuid,text,text,text,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.transition_communication_intent(p_intent_id uuid,p_expected_revision bigint,p_action text,p_actor uuid,p_scheduled_for timestamptz default null,p_draft jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare i platform.communication_intents%rowtype;snapshot jsonb;target_state text;next_draft jsonb;v_cancellation_reason text;v_queued boolean:=false;
begin
 select * into i from platform.communication_intents where id=p_intent_id for update;
 if not found then raise exception 'COMMUNICATION_INTENT_NOT_FOUND' using errcode='P0002';end if;
 if i.review_revision<>p_expected_revision then raise exception 'COMMUNICATION_INTENT_REVISION_CONFLICT' using errcode='40001';end if;
 if i.review_state in('cancelled','ready') then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;
 snapshot:=platform_private.communication_source_snapshot(i.source_aggregate_type,i.source_aggregate_id);
 if p_action in('approve','send_now') then
  if (p_action='approve' and i.review_state<>'pending_review') or (p_action='send_now' and i.review_state not in('pending_review','postponed')) then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;
  if (snapshot->>'revision')::bigint<>i.source_revision or snapshot->>'fingerprint'<>i.dependency_fingerprint then target_state:='stale';else target_state:='ready';end if;
 elsif p_action='edit' then
  if i.review_state<>'pending_review' or jsonb_typeof(p_draft)<>'object' or nullif(btrim(p_draft->>'body'),'') is null then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='pending_review';
 elsif p_action='postpone' then
  if i.review_state<>'pending_review' or p_scheduled_for is null or p_scheduled_for<=statement_timestamp() then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='postponed';
 elsif p_action='resume' then
  if i.review_state<>'postponed' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='pending_review';
 elsif p_action='cancel' then
  if i.review_state not in('pending_review','postponed','stale') then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;
  v_cancellation_reason:=nullif(btrim(p_draft->>'cancellationReason'),'');
  if v_cancellation_reason is null or char_length(v_cancellation_reason)>240 then raise exception 'COMMUNICATION_CANCELLATION_REASON_REQUIRED' using errcode='22023';end if;target_state:='cancelled';
 elsif p_action='regenerate' then
  if i.review_state<>'stale' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='pending_review';
 else raise exception 'COMMUNICATION_REVIEW_ACTION_INVALID' using errcode='22023';end if;
 next_draft:=case when p_action='edit' then p_draft when p_action='regenerate' then platform_private.render_current_communication_draft(i.source_aggregate_type,i.source_aggregate_id,i.message_purpose,i.draft_render_data) else i.draft_render_data end;
 update platform.communication_intents set review_state=target_state,scheduled_for=case when target_state='postponed' then p_scheduled_for else null end,
 source_revision=case when p_action='regenerate' then (snapshot->>'revision')::bigint else source_revision end,dependency_fingerprint=case when p_action='regenerate' then snapshot->>'fingerprint' else dependency_fingerprint end,
 draft_render_data=next_draft,review_revision=review_revision+1,updated_at=statement_timestamp(),updated_by=p_actor,
 reviewed_at=case when target_state='ready' then statement_timestamp() when target_state='pending_review' then null else reviewed_at end,
 reviewed_by=case when target_state='ready' then p_actor when target_state='pending_review' then null else reviewed_by end,
 cancelled_at=case when target_state='cancelled' then statement_timestamp() else null end,cancellation_reason=case when target_state='cancelled' then v_cancellation_reason else null end
 where id=i.id returning * into i;
 if target_state='ready' then
  insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel) values(i.notification_event_id,i.destination_id,i.intended_channel) on conflict do nothing;
  select exists(select 1 from platform.notification_channel_deliveries d where d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel and d.status in('pending','failed','sent')) into v_queued;
  if not v_queued then raise exception 'COMMUNICATION_DELIVERY_ENQUEUE_FAILED' using errcode='40001';end if;
 end if;
 insert into platform.communication_intent_versions(intent_id,review_revision,review_state,source_revision,dependency_fingerprint,draft_render_data,changed_by,change_reason)
 values(i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,i.draft_render_data,p_actor,p_action);
 return jsonb_build_object('intentId',i.id,'reviewState',i.review_state,'reviewRevision',i.review_revision,'queuedDelivery',v_queued);
end $function$;

create or replace function platform_private.review_communication_intent(p_device_id uuid,p_intent_id uuid,p_expected_revision bigint,p_action text,p_scheduled_for timestamptz default null,p_draft jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare event_value uuid;context jsonb;permission_value text;
begin
 select event_id into event_value from platform.communication_intents where id=p_intent_id;
 if event_value is null then raise exception 'COMMUNICATION_INTENT_NOT_FOUND' using errcode='P0002';end if;
 permission_value:=case when p_action in('approve','send_now') then 'reservations.communication.send' else 'reservations.communication.manage' end;
 context:=reservations_private.resolve_event_scope(p_device_id,event_value,permission_value);
 return platform_private.transition_communication_intent(p_intent_id,p_expected_revision,p_action,(context->>'actorUserId')::uuid,p_scheduled_for,p_draft);
end $function$;

do $route$
declare o oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;d text;n text;
anchor text:=E'    when \'list_communication_intents\' then';
injection text:=E'    when \'get_communication_event_policy\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_event_id\']);\n      return platform_private.get_communication_event_policy(v_session.device_id,(p_args->>\'p_event_id\')::uuid);\n    when \'list_communication_intents\' then';
begin
 select pg_get_functiondef(o) into d;
 if position('get_communication_event_policy' in d)=0 then
  if position(anchor in d)=0 then raise exception 'COMMUNICATION_POLICY_DISPATCH_ANCHOR_MISMATCH';end if;
  n:=replace(d,anchor,injection);execute n;
 end if;
end $route$;

do $verify$
declare d text:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);
begin
 if position('get_communication_event_policy' in d)=0 then raise exception 'COMMUNICATION_POLICY_READ_ROUTE_MISSING';end if;
 if position('send_now' in pg_get_functiondef('platform_private.transition_communication_intent(uuid,bigint,text,uuid,timestamptz,jsonb)'::regprocedure))=0 then raise exception 'COMMUNICATION_SEND_NOW_MISSING';end if;
end $verify$;

commit;
