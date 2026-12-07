begin;

create or replace function platform_private.list_my_notifications(p_actor_device_id uuid, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare ctx jsonb; actor uuid; result jsonb;
begin
  ctx:=nullif(pg_catalog.current_setting('platform.phase1c_context',true),'')::jsonb;
  if ctx is null or ctx->>'purpose'<>'PLATFORM_DEVICE_SESSION_DISPATCH' or (ctx->>'device_id')::uuid is distinct from p_actor_device_id then
    raise exception 'APPROVED_DEVICE_SESSION_REQUIRED' using errcode='42501';
  end if;
  actor:=(ctx->>'user_id')::uuid;
  if p_limit not between 1 and 100 then raise exception 'PLATFORM_NOTIFICATION_LIMIT_INVALID' using errcode='22023'; end if;
  select coalesce(jsonb_agg(x.payload order by x.created_at desc),'[]'::jsonb) into result
  from (
    select r.created_at,jsonb_build_object(
      'id',e.id,'eventType',e.event_type,'moduleKey',e.module_key,'resourceType',e.resource_type,'resourceId',e.resource_id,
      'scopeType',e.scope_type,'scopeId',e.scope_id,'title',e.title,'body',e.body,'targetUrl',e.target_url,'createdAt',e.created_at,'readAt',r.read_at
    ) payload
    from platform.notification_recipients r
    join platform.notification_events e on e.id=r.notification_event_id
    where r.user_id=actor
      and r.read_at is null
      and platform_private.notification_user_is_authorized(actor,e.module_key,e.scope_type,e.scope_id)
    order by r.created_at desc
    limit p_limit
  ) x;
  return jsonb_build_object('items',result,'unreadCount',jsonb_array_length(result));
end
$$;
revoke all on function platform_private.list_my_notifications(uuid,integer) from public,anon,authenticated,service_role;

create or replace function platform_private.mark_my_notification_resource_read(
  p_actor_device_id uuid,p_module_key text,p_resource_type text,p_resource_id text
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare ctx jsonb; actor uuid; changed integer;
begin
  ctx:=nullif(pg_catalog.current_setting('platform.phase1c_context',true),'')::jsonb;
  if ctx is null or ctx->>'purpose'<>'PLATFORM_DEVICE_SESSION_DISPATCH' or (ctx->>'device_id')::uuid is distinct from p_actor_device_id then
    raise exception 'APPROVED_DEVICE_SESSION_REQUIRED' using errcode='42501';
  end if;
  actor:=(ctx->>'user_id')::uuid;
  if coalesce(p_module_key,'') !~ '^[a-z0-9_.-]{1,80}$'
     or coalesce(p_resource_type,'') !~ '^[a-z0-9_.-]{1,80}$'
     or nullif(btrim(p_resource_id),'') is null
     or char_length(p_resource_id)>240 then
    raise exception 'PLATFORM_NOTIFICATION_RESOURCE_INVALID' using errcode='22023';
  end if;
  update platform.notification_recipients r
  set read_at=statement_timestamp()
  from platform.notification_events e
  where r.notification_event_id=e.id
    and r.user_id=actor
    and r.read_at is null
    and e.module_key=p_module_key
    and e.resource_type=p_resource_type
    and e.resource_id=p_resource_id
    and platform_private.notification_user_is_authorized(actor,e.module_key,e.scope_type,e.scope_id);
  get diagnostics changed=row_count;
  return jsonb_build_object('moduleKey',p_module_key,'resourceType',p_resource_type,'resourceId',p_resource_id,'read',true,'changedCount',changed);
end
$$;
revoke all on function platform_private.mark_my_notification_resource_read(uuid,text,text,text) from public,anon,authenticated,service_role;

do $patch$
declare source_sql text; updated_sql text; needle text;
begin
  source_sql:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);
  if position('mark_my_notification_resource_read' in source_sql)>0 then return; end if;
  needle:='when ''mark_my_notification_read'' then';
  if position(needle in source_sql)=0 then raise exception 'PLATFORM_NOTIFICATION_RESOURCE_READ_DISPATCHER_DRIFT'; end if;
  updated_sql:=replace(source_sql,needle,
    'when ''mark_my_notification_resource_read'' then -- mark_my_notification_resource_read
perform platform_private.require_exact_jsonb_keys(p_args,array[''p_module_key'',''p_resource_type'',''p_resource_id'']);
return platform_private.mark_my_notification_resource_read(v_session.device_id,p_args->>''p_module_key'',p_args->>''p_resource_type'',p_args->>''p_resource_id'');
'||needle);
  execute updated_sql;
end
$patch$;

commit;
