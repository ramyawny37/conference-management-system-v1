begin;

create or replace function platform_private.list_communication_intents(p_device_id uuid,p_event_id uuid,p_state text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare context jsonb;result jsonb;
begin
 context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.view');
 select coalesce(jsonb_agg(jsonb_build_object('intentId',i.id,'notificationEventId',i.notification_event_id,'sourceAggregateType',i.source_aggregate_type,'sourceAggregateId',i.source_aggregate_id,'sourceRevision',i.source_revision,'dependencyFingerprint',i.dependency_fingerprint,'destination',i.normalized_destination,'channel',i.intended_channel,'messagePurpose',i.message_purpose,'draft',i.draft_render_data,'reviewState',i.review_state,'scheduledFor',i.scheduled_for,'policyVersion',i.policy_version,'reviewRevision',i.review_revision,'createdAt',i.created_at,'updatedAt',i.updated_at) order by i.created_at,i.id),'[]'::jsonb) into result
 from platform.communication_intents i where i.event_id=(context->>'eventId')::uuid and(p_state is null or i.review_state=p_state);
 return jsonb_build_object('eventId',(context->>'eventId')::uuid,'intents',result);
end $function$;
revoke all on function platform_private.list_communication_intents(uuid,uuid,text) from public,anon,authenticated,service_role;

create or replace function platform_private.review_communication_intent(p_device_id uuid,p_intent_id uuid,p_expected_revision bigint,p_action text,p_scheduled_for timestamptz default null,p_draft jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare event_value uuid;context jsonb;permission_value text;
begin
 select event_id into event_value from platform.communication_intents where id=p_intent_id;
 if event_value is null then raise exception 'COMMUNICATION_INTENT_NOT_FOUND' using errcode='P0002';end if;
 permission_value:=case when p_action='approve' then 'reservations.communication.send' else 'reservations.communication.manage' end;
 context:=reservations_private.resolve_event_scope(p_device_id,event_value,permission_value);
 return platform_private.transition_communication_intent(p_intent_id,p_expected_revision,p_action,(context->>'actorUserId')::uuid,p_scheduled_for,p_draft);
end $function$;
revoke all on function platform_private.review_communication_intent(uuid,uuid,bigint,text,timestamptz,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.configure_communication_event_policy(p_device_id uuid,p_event_id uuid,p_expected_version integer,p_enabled boolean,p_message_policy jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare context jsonb;actor uuid;result platform.communication_event_policies%rowtype;
begin
 if jsonb_typeof(p_message_policy)<>'object' then raise exception 'COMMUNICATION_POLICY_INVALID' using errcode='22023';end if;
 context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.configure');actor:=(context->>'actorUserId')::uuid;
 insert into platform.communication_event_policies(event_id,enabled,review_required,auto_send,policy_version,message_policy,created_by,updated_by)
 values((context->>'eventId')::uuid,p_enabled,true,false,1,p_message_policy,actor,actor)
 on conflict(event_id) do update set enabled=excluded.enabled,review_required=true,auto_send=false,policy_version=platform.communication_event_policies.policy_version+1,message_policy=excluded.message_policy,updated_at=statement_timestamp(),updated_by=actor
 where platform.communication_event_policies.policy_version=p_expected_version returning * into result;
 if result.event_id is null then raise exception 'COMMUNICATION_POLICY_REVISION_CONFLICT' using errcode='40001';end if;
 return jsonb_build_object('eventId',result.event_id,'enabled',result.enabled,'reviewRequired',result.review_required,'autoSend',result.auto_send,'policyVersion',result.policy_version,'messagePolicy',result.message_policy);
end $function$;
revoke all on function platform_private.configure_communication_event_policy(uuid,uuid,integer,boolean,jsonb) from public,anon,authenticated,service_role;

do $route$
declare o oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;d text;n text;
anchor text:=E'    when \'decide_public_registration_added_member\' then';
injection text:=E'    when \'list_communication_intents\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_event_id\'],array[\'p_state\']);\n      return platform_private.list_communication_intents(v_session.device_id,(p_args->>\'p_event_id\')::uuid,p_args->>\'p_state\');\n    when \'review_communication_intent\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_intent_id\',\'p_expected_revision\',\'p_action\'],array[\'p_scheduled_for\',\'p_draft\']);\n      return platform_private.review_communication_intent(v_session.device_id,(p_args->>\'p_intent_id\')::uuid,(p_args->>\'p_expected_revision\')::bigint,p_args->>\'p_action\',nullif(p_args->>\'p_scheduled_for\',\'\')::timestamptz,p_args->\'p_draft\');\n    when \'configure_communication_event_policy\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_event_id\',\'p_expected_version\',\'p_enabled\',\'p_message_policy\']);\n      return platform_private.configure_communication_event_policy(v_session.device_id,(p_args->>\'p_event_id\')::uuid,(p_args->>\'p_expected_version\')::integer,(p_args->>\'p_enabled\')::boolean,p_args->\'p_message_policy\');\n    when \'decide_public_registration_added_member\' then';
begin
 select pg_get_functiondef(o) into d;
 if position('list_communication_intents' in d)>0 then return;end if;
 if position(anchor in d)=0 then raise exception 'COMMUNICATION_DEVICE_DISPATCH_ANCHOR_MISMATCH';end if;
 n:=replace(d,anchor,injection);execute n;
end $route$;

do $verify$ declare d text:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);begin
 if position('list_communication_intents' in d)=0 or position('review_communication_intent' in d)=0 or position('configure_communication_event_policy' in d)=0 then raise exception 'COMMUNICATION_DEVICE_DISPATCH_MISSING';end if;
end $verify$;

commit;
