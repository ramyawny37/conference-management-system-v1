begin;

-- One account-approval rule: the public function keeps its name and signature (callers and the contract list it)
-- and now delegates to platform_private.is_account_approved instead of repeating the profile query.
-- Rollback: restore the previous body that queried the profiles table directly.
create or replace function public.is_account_approved(user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select user_id is not null and platform_private.is_account_approved(user_id);
$function$;

commit;
