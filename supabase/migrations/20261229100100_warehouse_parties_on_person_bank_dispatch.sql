begin;

-- Opens the Person-bank party operations through the device-session dispatcher and retires create_party/update_party.
-- Rollback: re-run the previous definition of platform.execute_device_operation.
do $mig$
declare def text; marker text:='  when ''get_beneficiary_balance'' then'; branches text;
begin
  select pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure) into def;
  if position('when ''save_party''' in def)>0 then return; end if;
  if position(marker in def)=0 then raise exception 'dispatcher marker not found'; end if;
  def:=regexp_replace(def,'^  when ''create_party'' then [^\n]*\n','','m');
  def:=regexp_replace(def,'^  when ''update_party'' then [^\n]*\n','','m');
  if position('when ''create_party''' in def)>0 or position('when ''update_party''' in def)>0 then raise exception 'legacy party branches not removed'; end if;
  branches:=
    '  when ''save_party'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_operation_id'',''p_party_id'',''p_expected_revision'',''p_payload'']); v_result:=warehouse.save_party(v_session.device_id,(p_args->>''p_operation_id'')::uuid,(p_args->>''p_party_id'')::uuid,(p_args->>''p_expected_revision'')::bigint,p_args->''p_payload'');'||chr(10)||
    '  when ''search_people'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_query'']); v_result:=warehouse.search_people(v_session.device_id,p_args->>''p_query'',20);'||chr(10)||
    '  when ''quick_create_beneficiary'' then perform platform_private.require_exact_jsonb_keys(p_args,array[''p_operation_id'',''p_payload'']); v_result:=warehouse.quick_create_beneficiary(v_session.device_id,(p_args->>''p_operation_id'')::uuid,p_args->''p_payload'');'||chr(10);
  execute replace(def,marker,branches||marker);
end $mig$;

commit;
