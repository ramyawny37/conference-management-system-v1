-- A module-level grant is now authoritative for every resource of that module:
--   <module>.module.manage  covers every permission of the module on any resource (existing and future),
--   <module>.module.access  covers every read-only (".view") permission of the module on any resource.
-- Resource-scoped grants and roles keep working exactly as before. Platform owners are unchanged.
do $patch$
declare d text;
  anchor text:='if v_grant.id is not null then return jsonb_build_object(''actorUserId'',v_actor,''actorDeviceId'',p_actor_device_id,''moduleKey'',p_module_key,''permissionKey'',p_permission_key,''resourceType'',p_resource_type';
begin
  d:=pg_get_functiondef('public.require_effective_module_permission(uuid,text,text,text,text)'::regprocedure);
  if position(anchor in d)=0 then raise exception 'MODULE_GRANT_COVERAGE_PATCH_ANCHOR_MISSING'; end if;
  if position('module_grant_covers_resources' in d)>0 then return; end if;
  d:=replace(d,anchor,'/* module_grant_covers_resources */ if v_grant.id is null and v_requested_scope=''resource'' then select g.* into v_grant from platform.permission_grants g join platform.permissions mp on mp.id=g.permission_id where g.user_id=v_actor and g.scope_type=''module'' and g.resource_type is null and g.resource_id is null and g.revoked_at is null and mp.status=''active'' and (mp.code=p_module_key||''.module.manage'' or (mp.code=p_module_key||''.module.access'' and right(p_permission_key,5)=''.view'')) order by (mp.code=p_module_key||''.module.manage'') desc limit 1; end if;
 '||anchor);
  execute d;
end $patch$;
