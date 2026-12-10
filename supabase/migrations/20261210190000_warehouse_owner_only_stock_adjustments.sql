-- Full operation access never covers stock adjustment or its approval; those stay with the platform owner,
-- like the irreversible conference actions. Booking deletion and payment voiding remain part of full operation.
create or replace function platform_private.module_operate_excludes(p_permission_key text)
returns boolean language sql immutable set search_path='' as $$
 select p_permission_key like '%.module.manage'
  or p_permission_key in('conference.members.manage','conference.lifecycle.delete','conference.lifecycle.archive','conference.data.restore',
                         'warehouse.stock.adjust','warehouse.stock.approve');
$$;

-- Owner-only actions are never offered in the permission catalog, so no screen can hand them to anyone else.
do $patch$
declare v_def text; v_anchor text:=$m$p.code not like p_module_key||'.module.%'$m$;
begin
 v_def:=pg_get_functiondef('public.list_module_permission_catalog_for_administration(uuid,text)'::regprocedure);
 if position(v_anchor in v_def)=0 then raise exception 'PERMISSION_CATALOG_FUNCTION_DRIFT'; end if;
 execute replace(v_def,v_anchor,v_anchor||' and not platform_private.module_operate_excludes(p.code)');
end $patch$;
