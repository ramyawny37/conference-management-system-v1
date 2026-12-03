begin;

-- WhatsApp retries are bounded to five total attempts for provider-rejected
-- submissions. Meta 131049 is retryable: a later attempt can be delivered.
-- Deterministic recipient/template failures remain terminal. Successful and
-- uncertain submissions are never placed back in the automatic claim set.
do $migration$
declare
  v_definition text;
  v_old_claim text := $old$and d.status in('pending','failed') and d.attempt_count<5
      and(d.next_attempt_at is null or d.next_attempt_at<=statement_timestamp())$old$;
  v_new_claim text := $new$and d.attempt_count<5
      and((d.status='pending' and d.next_attempt_at is null)
        or(d.status='failed' and d.next_attempt_at is not null and d.next_attempt_at<=statement_timestamp()))$new$;
  v_old_retry_base text := $old$next_attempt_at=case when status_value='failed' then statement_timestamp()+make_interval(secs=>least(1800,30*(2^least(attempt_count,6)))) else null end,$old$;
  v_old_retry_terminal text := $old$next_attempt_at=case when status_value='failed' and left(coalesce(p_args->>'errorCode',''),6) not in('131049','131050','131026','132018') then statement_timestamp()+make_interval(secs=>least(1800,30*(2^least(attempt_count,6)))) else null end,$old$;
  v_new_retry text := $new$next_attempt_at=case when status_value='failed' and left(coalesce(p_args->>'errorCode',''),6) not in('131050','131026','132018') then statement_timestamp()+make_interval(secs=>least(1800,30*(2^least(attempt_count,6)))) else null end,$new$;
begin
  v_definition := pg_get_functiondef('platform.notification_gateway(text,jsonb)'::regprocedure);

  if position(v_old_claim in v_definition)>0 then
    v_definition := replace(v_definition,v_old_claim,v_new_claim);
  elsif position(v_new_claim in v_definition)=0 then
    raise exception 'WHATSAPP_EXTERNAL_CLAIM_PREDICATE_NOT_FOUND';
  end if;

  if position(v_old_retry_terminal in v_definition)>0 then
    v_definition := replace(v_definition,v_old_retry_terminal,v_new_retry);
  elsif position(v_old_retry_base in v_definition)>0 then
    v_definition := replace(v_definition,v_old_retry_base,v_new_retry);
  elsif position(v_new_retry in v_definition)=0 then
    raise exception 'WHATSAPP_EXTERNAL_RETRY_EXPRESSION_NOT_FOUND';
  end if;

  execute v_definition;
end
$migration$;

commit;
