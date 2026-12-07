begin;
alter table public.system_access_admin_operations
  drop constraint if exists system_access_admin_operations_intent_check;
alter table public.system_access_admin_operations
  add constraint system_access_admin_operations_intent_check check (
    (action in ('approve','block','unblock') and requested_value is null)
    or (action='set_conference_creation_permission' and requested_value is not null)
  );
commit;
