begin;
create or replace function platform_private.is_canonical_platform_owner(p_user_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from platform.profiles profile
    join platform.user_roles assignment on assignment.user_id=profile.user_id
    join platform.roles role on role.id=assignment.role_id
    where profile.user_id=p_user_id and profile.account_status='approved'
      and assignment.scope_type='platform' and assignment.scope_id is null
      and assignment.revoked_at is null
      and (assignment.expires_at is null or assignment.expires_at>pg_catalog.statement_timestamp())
      and role.domain='platform' and role.code='platform_owner'
  );
$$;
revoke all on function platform_private.is_canonical_platform_owner(uuid)
  from public,anon,authenticated,service_role;
commit;
