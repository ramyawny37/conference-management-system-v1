begin;

-- Restore the canonical, permission-checked device-operation route for manual
-- WhatsApp retries. This is intentionally idempotent: Development already
-- contains the route; Production receives the same exact dispatcher branch.
do $migration$
declare
  v_signature regprocedure := to_regprocedure('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)');
  v_definition text;
  v_anchor text := $anchor$    when 'list_communication_intents' then
      perform platform_private.require_exact_jsonb_keys(p_args,array['p_event_id'],array['p_state']);
      return platform_private.list_communication_intents(v_session.device_id,(p_args->>'p_event_id')::uuid,p_args->>'p_state');
$anchor$;
  v_branch text := $branch$    when 'retry_communication_delivery' then
      perform platform_private.require_exact_jsonb_keys(p_args,array['p_delivery_id','p_expected_cycle','p_operation_id']);
      return platform_private.retry_communication_delivery(v_session.device_id,(p_args->>'p_delivery_id')::uuid,(p_args->>'p_expected_cycle')::integer,(p_args->>'p_operation_id')::uuid);
$branch$;
begin
  if v_signature is null then
    raise exception 'WHATSAPP_RETRY_DISPATCHER_FUNCTION_MISSING';
  end if;
  if to_regprocedure('platform_private.retry_communication_delivery(uuid,uuid,integer,uuid)') is null then
    raise exception 'WHATSAPP_RETRY_HANDLER_MISSING';
  end if;

  v_definition := pg_get_functiondef(v_signature);
  if position(v_branch in v_definition)=0 then
    if position(v_anchor in v_definition)=0 then
      raise exception 'WHATSAPP_RETRY_DISPATCHER_ANCHOR_MISMATCH';
    end if;
    v_definition := replace(v_definition,v_anchor,v_branch||v_anchor);
    execute v_definition;
  end if;

  if position(v_branch in pg_get_functiondef(v_signature))=0 then
    raise exception 'WHATSAPP_RETRY_DISPATCHER_ROUTE_NOT_INSTALLED';
  end if;
end
$migration$;

commit;
