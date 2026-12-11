begin;
do $route$
declare
  o oid := 'platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;
  d text;
  anchor text;
  inserted text;
begin
  select pg_get_functiondef(o) into d;
  if position('create_staff_family_registration' in d) > 0 then return; end if;
  anchor := E'    when \'decide_public_registration_added_member\' then\n';
  inserted := E'    when \'create_staff_family_registration\' then\n'
    || E'      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_event_id\',\'p_members\']);\n'
    || E'      return reservations_private.create_staff_family_registration(v_session.device_id,p_args);\n'
    || anchor;
  if position(anchor in d) = 0 then
    raise exception 'STAFF_FAMILY_REGISTRATION_DISPATCH_ANCHOR_MISMATCH';
  end if;
  execute replace(d, anchor, inserted);
end $route$;
commit;
