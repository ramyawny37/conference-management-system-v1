begin;

-- Opens search_people and quick_create_beneficiary through the device-session dispatcher (same technique as the supplier account).
-- Rollback: re-run the previous definition of platform.execute_device_operation (it only lacks these two branches).
do $mig$
declare def text; marker text:='  when ''get_beneficiary_balance'' then'; add_branches text;
begin
  select pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure) into def;
  if position('when ''quick_create_beneficiary''' in def)>0 then return; end if;
  if position(marker in def)=0 then raise exception 'dispatcher marker not found'; end if;
  add_branches:=
    '  when ''search_people'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_query'']); v_result:=warehouse.search_people(v_session.device_id,p_args->>''p_query'',20);'||chr(10)||
    '  when ''quick_create_beneficiary'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_operation_id'',''p_payload'']); v_result:=warehouse.quick_create_beneficiary(v_session.device_id,(p_args->>''p_operation_id'')::uuid,p_args->''p_payload'');'||chr(10);
  execute replace(def,marker,add_branches||marker);
end $mig$;

commit;
