begin;

-- The legacy role-management functions have no callers: no edge function, no browser code, no other database function.
-- Access is managed through module levels and permission grants. Roles platform_owner and platform_admin stay as data.
-- Rollback: recreate the functions from the earlier role migrations.
drop function if exists platform.grant_role_permission(text,text,text);
drop function if exists platform.revoke_role_permission(text,text,text);
drop function if exists platform_private.change_role_permission(text,text,text,boolean);
drop function if exists platform.grant_user_role(uuid,text,text,text,uuid);
drop function if exists platform.revoke_user_role(uuid);

commit;
