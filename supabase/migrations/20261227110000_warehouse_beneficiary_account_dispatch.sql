begin;

-- Opens the four beneficiary-account operations through the device-session dispatcher.
-- The dispatcher is rewritten in place by inserting the new branches before the existing beneficiary-balance branch.
-- Rollback: re-run the previous definition of platform.execute_device_operation (it only lacks these four branches).
do $mig$
declare def text; marker text:='  when ''get_beneficiary_balance'' then'; add_branches text;
begin
  select pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure) into def;
  if position('when ''record_beneficiary_payment''' in def)>0 then return; end if;
  if position(marker in def)=0 then raise exception 'dispatcher marker not found'; end if;
  add_branches:=
    '  when ''record_beneficiary_payment'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_operation_id'',''p_payload'']); v_result:=warehouse.record_beneficiary_payment(v_session.device_id,(p_args->>''p_operation_id'')::uuid,p_args->''p_payload'');'||chr(10)||
    '  when ''cancel_beneficiary_payment'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_operation_id'',''p_payment_id'',''p_reason'']); v_result:=warehouse.cancel_beneficiary_payment(v_session.device_id,(p_args->>''p_operation_id'')::uuid,(p_args->>''p_payment_id'')::uuid,p_args->>''p_reason'');'||chr(10)||
    '  when ''get_beneficiary_statement'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_party_id'']); v_result:=warehouse.get_beneficiary_statement(v_session.device_id,(p_args->>''p_party_id'')::uuid);'||chr(10)||
    '  when ''list_beneficiary_balances'' then perform platform_private.require_exact_jsonb_keys(p_args,array[]::text[]); v_result:=warehouse.list_beneficiary_balances(v_session.device_id);'||chr(10);
  execute replace(def,marker,add_branches||marker);
end $mig$;

commit;
