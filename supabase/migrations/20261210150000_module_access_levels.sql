-- Module access levels: one authority model, evaluated in one place.
--   <module>.module.access   entry to the module only (needed for any access, grants no data)
--   <module>.module.read     read everything in the module, every resource, existing and future
--   <module>.module.operate  operate everything in the module, every resource, existing and future
--   <module>.module.manage   permission administration; platform owner only
-- Read and operate imply entry. Operate never covers administration or irreversible lifecycle actions.
-- This replaces the interim coverage rule added by 20261210140000.

insert into platform.permissions(code,domain,description,is_system,status,allowed_scope_mode,allowed_resource_type,sensitive_mutation)
select m.module||'.module.'||l.level,m.module,m.label||' '||l.description,true,'active','module',null,true
from (values('conference','Conference'),('warehouse','Warehouse'),('reservations','Reservations')) m(module,label)
cross join (values('read','module read access to every resource'),('operate','module operation access to every resource')) l(level,description)
on conflict (code) do nothing;

create or replace function platform_private.module_operate_excludes(p_permission_key text)
returns boolean language sql immutable set search_path='' as $$
 select p_permission_key like '%.module.manage'
  or p_permission_key in('conference.members.manage','conference.lifecycle.delete','conference.lifecycle.archive','conference.data.restore');
$$;

create or replace function platform_private.module_level_authorizes(p_user_id uuid,p_module_key text,p_permission_key text)
returns uuid language sql stable security definer set search_path='' as $$
 select g.id
 from platform.permission_grants g join platform.permissions mp on mp.id=g.permission_id
 where g.user_id=p_user_id and g.scope_type='module' and g.resource_type is null and g.resource_id is null
  and g.revoked_at is null and mp.status='active' and mp.domain=p_module_key
  and p_permission_key like p_module_key||'.%'
  and (
   (mp.code=p_module_key||'.module.manage' and p_permission_key=p_module_key||'.module.access')
   or (mp.code=p_module_key||'.module.read' and (p_permission_key=p_module_key||'.module.access' or right(p_permission_key,5)='.view'))
   or (mp.code=p_module_key||'.module.operate' and not platform_private.module_operate_excludes(p_permission_key))
  )
 order by (mp.code=p_module_key||'.module.operate') desc,(mp.code=p_module_key||'.module.read') desc
 limit 1;
$$;
revoke all on function platform_private.module_level_authorizes(uuid,text,text) from public,anon,authenticated;
revoke all on function platform_private.module_operate_excludes(text) from public,anon,authenticated;

create or replace function public.require_effective_module_permission(p_actor_device_id uuid,p_module_key text,p_permission_key text,p_resource_type text default null,p_resource_id text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare v_actor uuid;v_permission platform.permissions%rowtype;v_grant platform.permission_grants%rowtype;v_assignment platform.user_roles%rowtype;v_role_code text;v_requested_scope text;
begin
 v_actor:=public.require_current_approved_device(p_actor_device_id);
 if p_module_key not in('conference','warehouse','reservations') or p_permission_key is null
  or split_part(p_permission_key,'.',1)<>p_module_key or ((p_resource_type is null)<>(p_resource_id is null))
 then raise exception 'INVALID_MODULE_PERMISSION_REQUEST' using errcode='22023'; end if;
 select * into v_permission from platform.permissions where code=p_permission_key and domain=p_module_key and status='active';
 if not found then raise exception 'ACTIVE_MODULE_PERMISSION_REQUIRED' using errcode='42501'; end if;
 v_requested_scope:=case when p_resource_type is null then 'module' else 'resource' end;
 if v_requested_scope='module' and v_permission.allowed_scope_mode not in('module','both') then raise exception 'MODULE_PERMISSION_SCOPE_NOT_ALLOWED' using errcode='42501'; end if;
 if v_requested_scope='resource' and (v_permission.allowed_scope_mode not in('resource','both') or v_permission.allowed_resource_type<>p_resource_type or p_resource_id is null or length(p_resource_id) not between 1 and 255 or p_resource_id<>btrim(p_resource_id)) then raise exception 'MODULE_PERMISSION_RESOURCE_TYPE_INVALID' using errcode='42501'; end if;
 if platform_private.is_canonical_platform_owner(v_actor) then return jsonb_build_object('actorUserId',v_actor,'actorDeviceId',p_actor_device_id,'moduleKey',p_module_key,'permissionKey',p_permission_key,'resourceType',p_resource_type,'resourceId',p_resource_id,'authoritySource','platform_owner','grantId',null,'roleCode','platform_owner'); end if;
 if v_requested_scope='resource' then select g.* into v_grant from platform.permission_grants g where g.user_id=v_actor and g.permission_id=v_permission.id and g.scope_type='resource' and g.resource_type=p_resource_type and g.resource_id=p_resource_id and g.revoked_at is null limit 1; end if;
 if v_grant.id is null and v_permission.allowed_scope_mode in('module','both') then select g.* into v_grant from platform.permission_grants g where g.user_id=v_actor and g.permission_id=v_permission.id and g.scope_type='module' and g.resource_type is null and g.resource_id is null and g.revoked_at is null limit 1; end if;
 if v_grant.id is null then select g.* into v_grant from platform.permission_grants g where g.id=platform_private.module_level_authorizes(v_actor,p_module_key,p_permission_key); end if;
 if v_grant.id is not null then return jsonb_build_object('actorUserId',v_actor,'actorDeviceId',p_actor_device_id,'moduleKey',p_module_key,'permissionKey',p_permission_key,'resourceType',p_resource_type,'resourceId',p_resource_id,'authoritySource',case when v_grant.scope_type='module' then 'module_grant' else 'resource_grant' end,'grantId',v_grant.id,'roleCode',null); end if;
 select a.* into v_assignment from platform.user_roles a join platform.roles r on r.id=a.role_id join platform.role_permissions rp on rp.role_id=r.id join platform.permissions p on p.id=rp.permission_id where a.user_id=v_actor and a.revoked_at is null and (a.expires_at is null or a.expires_at>statement_timestamp()) and p.status='active' and p.code=p_permission_key and ((v_requested_scope='resource' and a.scope_type=p_resource_type and a.scope_id::text=p_resource_id) or (v_requested_scope='module' and a.scope_type='platform' and a.scope_id is null)) order by a.granted_at limit 1;
 if v_assignment.id is null then raise exception 'MODULE_PERMISSION_REQUIRED' using errcode='42501'; end if;
 select code into v_role_code from platform.roles where id=v_assignment.role_id;
 return jsonb_build_object('actorUserId',v_actor,'actorDeviceId',p_actor_device_id,'moduleKey',p_module_key,'permissionKey',p_permission_key,'resourceType',p_resource_type,'resourceId',p_resource_id,'authoritySource','role','grantId',v_assignment.id,'roleCode',v_role_code);
end $function$;

create or replace function platform_private.user_has_module_permission_for(p_user_id uuid,p_permission_key text,p_resource_type text default null,p_resource_id text default null)
returns boolean language sql stable security definer set search_path='' as $function$
 select platform_private.is_account_approved(p_user_id) and (
  platform_private.is_canonical_platform_owner(p_user_id)
  or exists(
   select 1 from platform.permission_grants g join platform.permissions p on p.id=g.permission_id
   where g.user_id=p_user_id and g.revoked_at is null and p.status='active' and p.code=p_permission_key
    and ((p_resource_type is null and g.scope_type='module')
      or (g.scope_type='module' and p.allowed_scope_mode in('module','both'))
      or (g.scope_type='resource' and g.resource_type=p_resource_type and g.resource_id=p_resource_id))
  )
  or platform_private.module_level_authorizes(p_user_id,split_part(p_permission_key,'.',1),p_permission_key) is not null
  or exists(
   select 1 from platform.user_roles a
   join platform.roles r on r.id=a.role_id
   join platform.role_permissions rp on rp.role_id=r.id
   join platform.permissions p on p.id=rp.permission_id
   where a.user_id=p_user_id and a.revoked_at is null
    and (a.expires_at is null or a.expires_at>statement_timestamp())
    and p.status='active' and p.code=p_permission_key
    and ((a.scope_type='platform' and a.scope_id is null and p_resource_type is null)
      or (a.scope_type='conference' and p_resource_type='conference' and a.scope_id::text=p_resource_id))
  )
 );
$function$;

create or replace function public.list_module_permission_catalog_for_administration(p_actor_device_id uuid,p_module_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare a uuid;allowed boolean;
begin
 a:=public.require_current_approved_device(p_actor_device_id);
 if p_module_key not in('conference','warehouse','reservations') then raise exception 'ACTIVE_MODULE_REQUIRED' using errcode='42501'; end if;
 allowed:=platform_private.is_canonical_platform_owner(a) or platform_private.user_has_module_permission_for(a,p_module_key||'.module.manage',null,null);
 if not allowed and p_module_key='conference' then allowed:=exists(select 1 from public.conferences c where c.deleted_at is null and platform_private.user_has_module_permission_for(a,'conference.members.manage','conference',c.id::text)); end if;
 if not allowed then raise exception 'MODULE_PERMISSION_REQUIRED' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('permissionKey',p.code,'displayName',p.code,'description',p.description,'allowedScopeMode',p.allowed_scope_mode,'allowedResourceType',p.allowed_resource_type,'sensitiveMutation',p.sensitive_mutation,'catalogVersion',1) order by p.code) from platform.permissions p where p.domain=p_module_key and p.status='active' and p.code not like p_module_key||'.module.%'),'[]'::jsonb);
end $function$;

insert into platform.role_permissions(role_id,permission_id)
select r.id,p.id from platform.roles r join platform.permissions p on p.code='conference.people.manage'
where r.code='accommodation_manager' and r.domain='conference'
on conflict do nothing;
