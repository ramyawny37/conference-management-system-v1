begin;
-- Routes added: 'set_event_intake_limit', 'set_booking_intake_class', 'set_public_registration_intake_class'.
-- Also widens the exact-key checks of 'create_booking', 'create_staff_family_registration' and
-- 'add_staff_family_member' with the optional 'p_intake_class'.
do $route$
declare
  o oid := 'platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;
  d text;
  anchor text;
  inserted text;
begin
  select pg_get_functiondef(o) into d;
  if position('set_booking_intake_class' in d) > 0 then return; end if;

  -- Optional class on the three booking-producing operations (each anchor must match once).
  if (length(d) - length(replace(d, $a$array['p_operation_id','p_event_id','p_members']);$a$, ''))) <> length($a$array['p_operation_id','p_event_id','p_members']);$a$) then
    raise exception 'INTAKE_CLASS_DISPATCH_ANCHOR_MISMATCH: create_staff_family_registration';
  end if;
  d := replace(d, $a$array['p_operation_id','p_event_id','p_members']);$a$, $a$array['p_operation_id','p_event_id','p_members'],array['p_intake_class']);$a$);

  if (length(d) - length(replace(d, $a$array['p_operation_id','p_booking_id','p_member','p_resolution']);$a$, ''))) <> length($a$array['p_operation_id','p_booking_id','p_member','p_resolution']);$a$) then
    raise exception 'INTAKE_CLASS_DISPATCH_ANCHOR_MISMATCH: add_staff_family_member';
  end if;
  d := replace(d, $a$array['p_operation_id','p_booking_id','p_member','p_resolution']);$a$, $a$array['p_operation_id','p_booking_id','p_member','p_resolution'],array['p_intake_class']);$a$);

  if (length(d) - length(replace(d, $a$'p_identity_resolution_token','p_identity_resolution_decision']);$a$, ''))) <> length($a$'p_identity_resolution_token','p_identity_resolution_decision']);$a$) then
    raise exception 'INTAKE_CLASS_DISPATCH_ANCHOR_MISMATCH: create_booking';
  end if;
  d := replace(d, $a$'p_identity_resolution_token','p_identity_resolution_decision']);$a$, $a$'p_identity_resolution_token','p_identity_resolution_decision','p_intake_class']);$a$);

  anchor := E'    when \'decide_public_registration_added_member\' then\n';
  if position(anchor in d) = 0 then
    raise exception 'INTAKE_CLASS_DISPATCH_ANCHOR_MISMATCH: route';
  end if;
  inserted := E'    when \'set_event_intake_limit\' then\n'
    || E'      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_event_id\',\'p_intake_limit\']);\n'
    || E'      return reservations_private.set_event_intake_limit(v_session.device_id,p_args);\n'
    || E'    when \'set_booking_intake_class\' then\n'
    || E'      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_booking_id\',\'p_intake_class\']);\n'
    || E'      return reservations_private.set_booking_intake_class(v_session.device_id,p_args);\n'
    || E'    when \'set_public_registration_intake_class\' then\n'
    || E'      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_request_id\',\'p_intake_class\']);\n'
    || E'      return reservations_private.set_public_registration_intake_class(v_session.device_id,p_args);\n'
    || anchor;
  execute replace(d, anchor, inserted);
end $route$;
commit;
