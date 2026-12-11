-- reservations_private.has_event_permission decided event visibility for booking creation
-- (booking_creation_context) from explicit grant rows only, while the real authorization
-- (public.require_effective_module_permission, used by resolve_event_scope) also honours
-- module-level grants through module_level_authorizes. An account holding only
-- reservations.module.operate therefore passed every server check but saw an empty event list in
-- "new booking". The helper now accepts the same module-level authority. No table or grant changes.
begin;

create or replace function pg_temp.patch_function(p_function regprocedure, p_anchor text, p_replacement text)
returns void language plpgsql as $patch$
declare v_definition text;
begin
  select pg_get_functiondef(p_function) into v_definition;
  if position(p_replacement in v_definition) > 0 then return; end if;
  if position(p_anchor in v_definition) = 0 then
    raise exception 'EVENT_PERMISSION_MODULE_LEVEL_PATCH_ANCHOR_MISMATCH: %', p_function::text;
  end if;
  execute replace(v_definition, p_anchor, p_replacement);
end
$patch$;

select pg_temp.patch_function(
  'reservations_private.has_event_permission(uuid,text,uuid)'::regprocedure,
  $a$select platform_private.is_canonical_platform_owner(p_actor) or exists($a$,
  $a$select platform_private.is_canonical_platform_owner(p_actor)
    or platform_private.module_level_authorizes(p_actor,'reservations',p_permission) is not null
    or exists($a$
);

commit;
