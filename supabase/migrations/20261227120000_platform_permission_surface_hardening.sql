begin;

-- Permission-administration surface hardening (no behaviour change for working paths).
-- Rollback: restore execute rights on the two functions, disable RLS on the backup table, restore the old devices policy.

-- 1. The permission-administration router is reached only through platform.execute_device_operation (SECURITY DEFINER).
revoke execute on function platform_private.route_permission_administration(uuid,text,jsonb) from public, anon, authenticated;

-- 2. The retired role-grant function has no callers; keep it, but not callable by signed-in users.
revoke execute on function platform.grant_user_role(uuid,text,text,text,uuid) from public, anon, authenticated;

-- 3. A signed-in user may read their own device row; the old policy compared a column with itself and never matched.
alter policy devices_select_self_or_platform_viewer on platform.devices
  using (
    exists(select 1 from platform.user_device_authorizations device_authorization
           where device_authorization.device_id = devices.id and device_authorization.user_id = auth.uid())
    or platform.has_permission('platform.devices.view','platform',null)
  );

-- 4. Same protection as every other platform table (only exists where the Production backup was taken).
do $mig$
begin
  if to_regclass('platform.notification_recipients_backup_20261216') is not null then
    execute 'alter table platform.notification_recipients_backup_20261216 enable row level security';
  end if;
end $mig$;

commit;
