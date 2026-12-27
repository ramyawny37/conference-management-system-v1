begin;

-- Conference section locks are reached only through the device-session dispatcher (SECURITY DEFINER, owner postgres)
-- and the public.*_conference_lock wrappers (also SECURITY DEFINER). The browser never calls them directly,
-- so signed-in users no longer need execute rights on them.
-- Rollback: restore execute rights on the four functions for signed-in users.
revoke execute on function public.acquire_conference_section_lock(uuid,text,uuid,uuid,integer) from public, anon, authenticated;
revoke execute on function public.renew_conference_section_lock(uuid,text,uuid,uuid,integer) from public, anon, authenticated;
revoke execute on function public.release_conference_section_lock(uuid,text,uuid,uuid) from public, anon, authenticated;
revoke execute on function public.get_conference_section_lock(uuid,text,uuid) from public, anon, authenticated;

-- The legacy platform-admin check has no caller (database, edge functions, browser, or policies).
drop function if exists public.is_system_admin(uuid);

commit;
