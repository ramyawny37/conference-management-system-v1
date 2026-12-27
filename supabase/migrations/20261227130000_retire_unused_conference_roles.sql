begin;

-- Retire the six legacy Conference roles. They have no assignments, no scope link, and no function refers to them;
-- access is granted through module levels and permission grants. The two platform roles are kept.
-- Rollback: re-insert the roles and their role_permissions rows from the earlier role migrations.
do $retire$
begin
  if exists (select 1 from platform.user_roles ur join platform.roles r on r.id=ur.role_id
             where r.code in ('conference_manager','conference_viewer','accommodation_manager','people_manager','restaurant_manager','transport_manager')) then
    raise exception 'LEGACY_CONFERENCE_ROLE_STILL_ASSIGNED';
  end if;
  delete from platform.roles
   where code in ('conference_manager','conference_viewer','accommodation_manager','people_manager','restaurant_manager','transport_manager');
end
$retire$;

commit;
