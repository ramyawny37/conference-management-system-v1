do $migration$
declare
  v_protect text;
  v_mutate text;
  v_protect_marker constant text := E'  if old.booking_id<>new.booking_id\n     or old.amount<>new.amount';
  v_update_marker constant text := '  update reservations.payments set amount=(p_args->>''p_amount'')::numeric';
begin
  v_protect := pg_get_functiondef('reservations_private.protect_payment_history()'::regprocedure);
  if position('payment_edit_guard' in v_protect)=0 then
    if position(v_protect_marker in v_protect)=0 then raise exception 'PAYMENT_GUARD_MARKER_MISSING'; end if;
    v_protect := replace(v_protect, v_protect_marker,
      E'  if current_setting(''reservations.payment_edit_guard'',true)=new.id::text\n     and old.status=''active'' and new.status=''active''\n     and old.booking_id=new.booking_id\n     and old.created_at=new.created_at and old.created_by=new.created_by\n     and old.created_by_device_id=new.created_by_device_id\n     and old.scope_partition_id=new.scope_partition_id then\n    return new;\n  end if;\n' || v_protect_marker);
    execute v_protect;
  end if;

  v_mutate := pg_get_functiondef('reservations_private.mutate_scoped(uuid,text,jsonb)'::regprocedure);
  if position('payment_edit_guard' in v_mutate)=0 then
    if position(v_update_marker in v_mutate)=0 then raise exception 'PAYMENT_UPDATE_MARKER_MISSING'; end if;
    v_mutate := replace(v_mutate, v_update_marker,
      E'  perform set_config(''reservations.payment_edit_guard'',v_payment.id::text,true);\n' || v_update_marker);
    execute v_mutate;
  end if;
end
$migration$;
