begin;

-- Opens the two notes-report operations through the device-session dispatcher.
-- Rollback: re-run the previous definition of platform.execute_device_operation (it only lacks these two branches).
do $mig$
declare def text; marker text:='    when ''link_standalone_event_to_conference'' then'; add_branches text;
begin
  select pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure) into def;
  if position('when ''set_note_read''' in def)>0 then return; end if;
  if position(marker in def)=0 then raise exception 'dispatcher marker not found'; end if;
  add_branches:=
    '    when ''list_note_reads'' then'||chr(10)||
    '      perform platform_private.require_exact_jsonb_keys(p_args,array[''p_event_id'']);'||chr(10)||
    '      return reservations_private.list_note_reads(v_session.device_id,p_args);'||chr(10)||
    '    when ''set_note_read'' then'||chr(10)||
    '      perform platform_private.require_exact_jsonb_keys(p_args,array[''p_event_id'',''p_note_key'',''p_read'']);'||chr(10)||
    '      return reservations_private.set_note_read(v_session.device_id,p_args);'||chr(10);
  execute replace(def,marker,add_branches||marker);
end $mig$;

commit;
