-- Correct a recorded payment (amount, date, method, reference, notes) without voiding it.
-- Requires the void permission, a reason when the amount changes, an active booking and an
-- active payment. The previous values are kept in the audit trail.
do $migration$
declare
  v_dispatch text;
  v_mutate text;
  v_dispatch_marker text := 'when ''void_payment'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_operation_id'',''p_payment_id'',''p_void_reason'']);';
  v_mutate_marker text := ' if p_operation=''void_payment'' then';
  v_branch text;
begin
  v_dispatch := pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);
  v_mutate := pg_get_functiondef('reservations_private.mutate_scoped(uuid,text,jsonb)'::regprocedure);
  if position('''update_payment''' in v_dispatch) > 0 and position('''update_payment''' in v_mutate) > 0 then
    return;
  end if;
  if position(v_dispatch_marker in v_dispatch) = 0 or position(v_mutate_marker in v_mutate) = 0 then
    raise exception 'RESERVATIONS_UPDATE_PAYMENT_PRECONDITION_FAILED' using errcode='55000';
  end if;
  v_branch := $branch$
 if p_operation='update_payment' then
  perform platform_private.require_exact_jsonb_keys(p_args,array['p_operation_id','p_payment_id','p_amount','p_payment_date','p_payment_method','p_payment_method_other','p_reference','p_notes','p_change_reason']);
  v_context:=reservations_private.resolve_payment_scope(p_device_id,(p_args->>'p_payment_id')::uuid,'reservations.payment.void'); v_actor:=(v_context->>'actorUserId')::uuid;
  v_replay:=reservations_private.begin_operation(v_operation_id,v_context,p_operation,p_args); if v_replay is not null then return v_replay; end if;
  select * into v_booking from reservations.bookings where id=(v_context->>'bookingId')::uuid and scope_partition_id=(v_context->>'scopePartitionId')::uuid for update; if not found then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode='P0002'; end if;
  if v_booking.lifecycle_status<>'active' then raise exception 'RESERVATIONS_BOOKING_APOLOGIZED_IMMUTABLE' using errcode='55000'; end if;
  select * into v_payment from reservations.payments where id=(v_context->>'paymentId')::uuid and booking_id=(v_context->>'bookingId')::uuid and scope_partition_id=(v_context->>'scopePartitionId')::uuid for update; if not found then raise exception 'RESERVATIONS_PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_payment.status<>'active' then raise exception 'RESERVATIONS_PAYMENT_UPDATE_INVALID' using errcode='22023'; end if;
  if (p_args->>'p_amount')::numeric is distinct from v_payment.amount and nullif(btrim(p_args->>'p_change_reason'),'') is null then raise exception 'RESERVATIONS_PAYMENT_CHANGE_REASON_REQUIRED' using errcode='22023'; end if;
  update reservations.payments set amount=(p_args->>'p_amount')::numeric,payment_date=(p_args->>'p_payment_date')::date,payment_method=p_args->>'p_payment_method',payment_method_other=nullif(btrim(p_args->>'p_payment_method_other'),''),reference=nullif(p_args->>'p_reference',''),notes=nullif(p_args->>'p_notes','') where id=v_payment.id and booking_id=v_payment.booking_id and scope_partition_id=v_payment.scope_partition_id;
  v_result:=jsonb_build_object('paymentId',v_payment.id,'status','active');
  perform reservations_private.audit(v_context,'payment.updated','payment',v_payment.id,v_operation_id,to_jsonb(v_payment),v_result||jsonb_build_object('new',jsonb_build_object('amount',(p_args->>'p_amount')::numeric,'paymentDate',p_args->>'p_payment_date','paymentMethod',p_args->>'p_payment_method','paymentMethodOther',nullif(btrim(p_args->>'p_payment_method_other'),''),'reference',nullif(p_args->>'p_reference',''),'notes',nullif(p_args->>'p_notes',''),'reason',nullif(btrim(p_args->>'p_change_reason'),''))));
  return reservations_private.complete_operation(v_operation_id,v_context,p_operation,p_args,v_result);
 end if;
$branch$;
  v_dispatch := replace(v_dispatch, v_dispatch_marker, v_dispatch_marker || chr(10) || '    when ''update_payment'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_operation_id'',''p_payment_id'',''p_amount'',''p_payment_date'',''p_payment_method'',''p_payment_method_other'',''p_reference'',''p_notes'',''p_change_reason'']);');
  v_mutate := replace(v_mutate, v_mutate_marker, v_branch || v_mutate_marker);
  execute v_dispatch;
  execute v_mutate;
end
$migration$;
