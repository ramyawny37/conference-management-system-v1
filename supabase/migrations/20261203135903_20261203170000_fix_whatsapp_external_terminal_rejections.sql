begin;

-- WhatsApp retries are bounded to five total attempts for provider-rejected
-- submissions. Meta 131049 is retryable: a later attempt can be delivered.
-- Deterministic recipient/template failures remain terminal. Successful and
-- uncertain submissions are never placed back in the automatic claim set.
-- Scope every replacement to the WhatsApp branches so Web Push is untouched.
do $migration$
declare
  v_definition text;
  v_claim_start integer;
  v_mark_external_start integer;
  v_claim_section text;
  v_external_section text;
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

  v_claim_start := position($marker$elsif p_operation='claim_external' then$marker$ in v_definition);
  v_mark_external_start := position($marker$elsif p_operation='mark_external' then$marker$ in v_definition);
  if v_claim_start=0 or v_mark_external_start=0 or v_mark_external_start<=v_claim_start then
    raise exception 'WHATSAPP_EXTERNAL_OPERATION_BOUNDARIES_NOT_FOUND';
  end if;

  v_claim_section := substring(v_definition from v_claim_start for v_mark_external_start-v_claim_start);
  if position(v_old_claim in v_claim_section)>0 then
    v_claim_section := replace(v_claim_section,v_old_claim,v_new_claim);
  elsif position(v_new_claim in v_claim_section)=0 then
    raise exception 'WHATSAPP_EXTERNAL_CLAIM_PREDICATE_NOT_FOUND';
  end if;
  v_definition := substring(v_definition from 1 for v_claim_start-1)
    ||v_claim_section
    ||substring(v_definition from v_mark_external_start);

  v_mark_external_start := position($marker$elsif p_operation='mark_external' then$marker$ in v_definition);
  v_external_section := substring(v_definition from v_mark_external_start);
  if position(v_old_retry_terminal in v_external_section)>0 then
    v_external_section := replace(v_external_section,v_old_retry_terminal,v_new_retry);
  elsif position(v_old_retry_base in v_external_section)>0 then
    v_external_section := replace(v_external_section,v_old_retry_base,v_new_retry);
  elsif position(v_new_retry in v_external_section)=0 then
    raise exception 'WHATSAPP_EXTERNAL_RETRY_EXPRESSION_NOT_FOUND';
  end if;
  v_definition := substring(v_definition from 1 for v_mark_external_start-1)||v_external_section;

  execute v_definition;
end
$migration$;

commit;
