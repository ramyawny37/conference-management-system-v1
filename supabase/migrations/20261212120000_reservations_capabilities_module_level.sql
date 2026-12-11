-- The Reservations screens decide page access from get_effective_capabilities, which listed only
-- explicitly granted permission rows. Real authorization (user_has_module_permission_for) also
-- honours module-level grants (module.operate / module.read) through module_level_authorizes, so
-- an account holding only "operate" passed every server check but the screens showed no access.
-- The list now also includes every active Reservations permission that module_level_authorizes
-- grants to the actor, so the screens agree with the server. No table or grant changes.
begin;

create or replace function pg_temp.patch_function(p_function regprocedure, p_anchor text, p_replacement text)
returns void language plpgsql as $patch$
declare v_definition text;
begin
  select pg_get_functiondef(p_function) into v_definition;
  if position(p_replacement in v_definition) > 0 then return; end if;
  if position(p_anchor in v_definition) = 0 then
    raise exception 'CAPABILITIES_MODULE_LEVEL_PATCH_ANCHOR_MISMATCH: %', p_function::text;
  end if;
  execute replace(v_definition, p_anchor, p_replacement);
end
$patch$;

select pg_temp.patch_function(
  'reservations_private.effective_capabilities(uuid,jsonb)'::regprocedure,
  $a$      union select permission.code from platform.permission_grants grant_row$a$,
  $a$      union select permission.code from platform.permissions permission
      where permission.domain='reservations' and permission.status='active'
        and platform_private.module_level_authorizes(v_actor,'reservations',permission.code) is not null
      union select permission.code from platform.permission_grants grant_row$a$
);

commit;
