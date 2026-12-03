const fs=require('fs'),assert=require('assert');
const migration=fs.readFileSync('supabase/migrations/20261203135903_20261203170000_fix_whatsapp_external_terminal_rejections.sql','utf8');
const gateway=fs.readFileSync('supabase/migrations/20261201102000_platform_notification_external_delivery_gateway.sql','utf8');
const retryEligibility=fs.readFileSync('supabase/migrations/20261203161700_whatsapp_manual_retry_fail_closed.sql','utf8');
const attemptFixture=fs.readFileSync('tests/fixtures/whatsapp-attempt-history-retry.sql','utf8');
const retryRunner=fs.readFileSync('tools/validation/check-whatsapp-retry.cjs','utf8');
assert.ok(retryEligibility.includes('platform_private.whatsapp_retry_delay(d.last_error_code,d.attempt_count) is not null'));
assert.ok(retryRunner.includes('20261203161700_whatsapp_manual_retry_fail_closed.sql'));
assert.match(retryRunner,/last_error_code='131000'/);
assert.match(attemptFixture,/permanent template rejection cannot be retried manually/);
assert.match(attemptFixture,/permanent recipient rejection cannot be retried manually/);
assert.match(attemptFixture,/unknown provider rejection fails closed for manual retry/);
assert.match(attemptFixture,/known transient provider rejection remains manually retryable after review/);


assert.match(migration,/d\.attempt_count<5/);
assert.match(migration,/d\.status='pending' and d\.next_attempt_at is null/);
assert.match(migration,/d\.status='failed' and d\.next_attempt_at is not null and d\.next_attempt_at<=statement_timestamp\(\)/);
assert.match(migration,/v_old_retry_terminal/);
assert.match(migration,/v_old_retry_base/);
assert.match(migration,/v_claim_section/);
assert.match(migration,/v_external_section/);
assert.ok(migration.includes("position($marker$elsif p_operation='mark_external' then$marker$ in v_definition)"));
assert.doesNotMatch(migration,/replace\(v_definition,v_old_retry_terminal/);
assert.match(migration,/v_new_retry text := \$new\$next_attempt_at=case when status_value='failed' and left\(coalesce\(p_args->>'errorCode',''\),6\) not in\('131050','131026','132018'\)/);
assert.doesNotMatch(migration,/v_new_retry text := \$new\$next_attempt_at=case when status_value='failed' and left\(coalesce\(p_args->>'errorCode',''\),6\) not in\('131049','131050','131026','132018'\)/);
assert.match(migration,/elsif position\(v_new_retry in v_external_section\)=0 then/);

const claim=gateway.slice(gateway.indexOf("elsif p_operation='claim_external'"),gateway.indexOf("elsif p_operation='mark_external'"));
assert.match(claim,/d\.status in\('pending','failed'\)/);
assert.match(claim,/d\.attempt_count<5/);
const mark=gateway.slice(gateway.indexOf("elsif p_operation='mark_external'"),gateway.indexOf("elsif p_operation='record_provider_receipt'"));
assert.match(mark,/attempt_count=attempt_count\+1/);
assert.match(mark,/next_attempt_at=case when status_value='failed'/);
console.log('WhatsApp bounded retry policy contract: PASS');
