begin;
-- Routes added: 'update_staff_family_dependent', 'remove_staff_family_dependent'.
do $route$
declare
  o oid := 'platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;
  d text;
  anchor text;
  inserted text;
begin
  select pg_get_functiondef(o) into d;
  if position('update_staff_family_dependent' in d) > 0 then return; end if;
  anchor := E'    when \'decide_public_registration_added_member\' then\n';
  inserted := E'    when \'update_staff_family_dependent\' then\n'
    || E'      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_request_id\',\'p_member_key\',\'p_patch\']);\n'
    || E'      return reservations_private.update_staff_family_dependent(v_session.device_id,p_args);\n'
    || E'    when \'remove_staff_family_dependent\' then\n'
    || E'      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_request_id\',\'p_member_key\']);\n'
    || E'      return reservations_private.remove_staff_family_dependent(v_session.device_id,p_args);\n'
    || anchor;
  if position(anchor in d) = 0 then
    raise exception 'STAFF_FAMILY_DEPENDENT_DISPATCH_ANCHOR_MISMATCH';
  end if;
  execute replace(d, anchor, inserted);
end $route$;
commit;
