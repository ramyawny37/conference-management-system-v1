-- Reading the central house/floor/room structure is allowed to anyone who may read
-- accommodation of at least one conference (or module-wide). Managing the structure
-- still requires conference.houses.manage. No other permission is widened.
create or replace function platform_private.require_conference_house_directory_context(p_device uuid, p_permission text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare context jsonb; actor uuid;
begin
 if p_permission not in('conference.houses.view','conference.houses.manage') then raise exception 'HOUSE_DIRECTORY_ARGUMENT_INVALID' using errcode='22023'; end if;
 if p_permission='conference.houses.view' then
  begin
   context:=public.require_effective_module_permission(p_device,'conference',p_permission,null,null);
  exception when sqlstate '42501' then
   actor:=public.require_current_approved_device(p_device);
   if not exists(
     select 1 from platform.permission_grants g join platform.permissions pr on pr.id=g.permission_id
     where g.user_id=actor and g.revoked_at is null and pr.code='conference.accommodation.view' and pr.status='active')
    and platform_private.module_level_authorizes(actor,'conference','conference.accommodation.view') is null
   then raise; end if;
   context:=jsonb_build_object('actorUserId',actor,'actorDeviceId',p_device,'moduleKey','conference','permissionKey',p_permission,'resourceType',null,'resourceId',null,'authoritySource','accommodation_view','grantId',null,'roleCode',null);
  end;
 else
  context:=public.require_effective_module_permission(p_device,'conference',p_permission,null,null);
 end if;
 actor:=(context->>'actorUserId')::uuid;
 if platform_private.validated_phase1c_device_authorization(actor,p_device) is null then raise exception 'APPROVED_DEVICE_SESSION_REQUIRED' using errcode='42501'; end if;
 return context;
end $function$;
