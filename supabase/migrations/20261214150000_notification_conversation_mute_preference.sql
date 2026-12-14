-- Per-account switch that silences customer-conversation (communication.*) notifications,
-- both push and inbox, without touching registration-request or any other notification.
create table if not exists platform.notification_preferences(
  user_id uuid primary key references platform.profiles(user_id) on delete cascade,
  mute_conversations boolean not null default false,
  updated_at timestamptz not null default statement_timestamp()
);
alter table platform.notification_preferences enable row level security;
alter table platform.notification_preferences force row level security;
revoke all on platform.notification_preferences from public,anon,authenticated,service_role;

create or replace function platform_private.get_my_notification_preferences(p_actor_device_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ctx jsonb; actor uuid; muted boolean;
begin
  ctx:=nullif(pg_catalog.current_setting('platform.phase1c_context',true),'')::jsonb;
  if ctx is null or ctx->>'purpose'<>'PLATFORM_DEVICE_SESSION_DISPATCH' or (ctx->>'device_id')::uuid is distinct from p_actor_device_id then
    raise exception 'APPROVED_DEVICE_SESSION_REQUIRED' using errcode='42501';
  end if;
  actor:=(ctx->>'user_id')::uuid;
  select coalesce((select mute_conversations from platform.notification_preferences where user_id=actor),false) into muted;
  return jsonb_build_object('muteConversations',muted);
end $$;
revoke all on function platform_private.get_my_notification_preferences(uuid) from public,anon,authenticated,service_role;

create or replace function platform_private.set_my_notification_preferences(p_actor_device_id uuid,p_mute_conversations boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ctx jsonb; actor uuid;
begin
  ctx:=nullif(pg_catalog.current_setting('platform.phase1c_context',true),'')::jsonb;
  if ctx is null or ctx->>'purpose'<>'PLATFORM_DEVICE_SESSION_DISPATCH' or (ctx->>'device_id')::uuid is distinct from p_actor_device_id then
    raise exception 'APPROVED_DEVICE_SESSION_REQUIRED' using errcode='42501';
  end if;
  if p_mute_conversations is null then raise exception 'PLATFORM_NOTIFICATION_PREFERENCE_INVALID' using errcode='22023'; end if;
  actor:=(ctx->>'user_id')::uuid;
  insert into platform.notification_preferences(user_id,mute_conversations) values(actor,p_mute_conversations)
  on conflict(user_id) do update set mute_conversations=excluded.mute_conversations,updated_at=statement_timestamp();
  return jsonb_build_object('muteConversations',p_mute_conversations);
end $$;
revoke all on function platform_private.set_my_notification_preferences(uuid,boolean) from public,anon,authenticated,service_role;

do $patch$
declare
  v_dispatch text; v_enqueue text; v_list text;
  d_marker text := 'when ''list_my_notifications'' then -- list_my_notifications';
  e_marker text := 'where platform_private.notification_user_is_authorized(pr.user_id,p_module_key,p_scope_type,p_scope_id)';
  l_marker text := 'and platform_private.notification_user_is_authorized(actor,e.module_key,e.scope_type,e.scope_id)';
begin
  v_dispatch := pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);
  v_enqueue := pg_get_functiondef('platform_private.enqueue_notification_core(text,text,text,text,text,text,text,text,text,text)'::regprocedure);
  v_list := pg_get_functiondef('platform_private.list_my_notifications(uuid,integer)'::regprocedure);
  if position('set_my_notification_preferences' in v_dispatch)>0 and position('mute_conversations' in v_enqueue)>0 and position('mute_conversations' in v_list)>0 then return; end if;
  if position(d_marker in v_dispatch)=0 or position(e_marker in v_enqueue)=0 or position(l_marker in v_list)=0 then
    raise exception 'PLATFORM_NOTIFICATION_PREFERENCE_PRECONDITION_FAILED' using errcode='55000';
  end if;
  if position('set_my_notification_preferences' in v_dispatch)=0 then
    v_dispatch := replace(v_dispatch,d_marker,
      'when ''get_my_notification_preferences'' then -- get_my_notification_preferences'||chr(10)||
      'perform platform_private.require_exact_jsonb_keys(p_args,array[]::text[]);return platform_private.get_my_notification_preferences(v_session.device_id);'||chr(10)||
      'when ''set_my_notification_preferences'' then -- set_my_notification_preferences'||chr(10)||
      'perform platform_private.require_exact_jsonb_keys(p_args,array[''p_mute_conversations'']);return platform_private.set_my_notification_preferences(v_session.device_id,(p_args->>''p_mute_conversations'')::boolean);'||chr(10)||
      d_marker);
    execute v_dispatch;
  end if;
  if position('mute_conversations' in v_enqueue)=0 then
    v_enqueue := replace(v_enqueue,e_marker,e_marker||' and not (p_event_type like ''communication.%'' and coalesce((select np.mute_conversations from platform.notification_preferences np where np.user_id=pr.user_id),false))');
    execute v_enqueue;
  end if;
  if position('mute_conversations' in v_list)=0 then
    v_list := replace(v_list,l_marker,l_marker||' and not (e.event_type like ''communication.%'' and coalesce((select np.mute_conversations from platform.notification_preferences np where np.user_id=actor),false))');
    execute v_list;
  end if;
end
$patch$;
