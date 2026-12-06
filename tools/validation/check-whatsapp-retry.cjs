'use strict';

const { spawnSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const db = `whatsapp_retry_${Date.now()}_${process.pid}`;
const env = { ...process.env, PGHOST: 'localhost', PGDATABASE: db };
if (process.env.PGHOST && !['localhost', '127.0.0.1'].includes(process.env.PGHOST)) throw Error('LOCAL_DATABASE_ONLY');
for (const key of ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE', 'PGOPTIONS']) if (process.env[key]) throw Error('DATABASE_OVERRIDE_FORBIDDEN');
function run(command, args, input) {
  const r = spawnSync(command, args, { env, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status) throw Error(`${command}: ${r.error || r.stderr}`);
  return r.stdout;
}
function sql(input) { return run('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], input); }
function concurrent(input) {
  return new Promise((resolve, reject) => {
    const child = spawn('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], { env });
    let stdout = '', stderr = '';
    child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
    child.on('error', reject); child.on('close', code => resolve({ code, stdout, stderr })); child.stdin.end(input);
  });
}
async function main() {
  run('createdb', [db]);
  try {
    // Vault is a hosted extension unrelated to these functions; all application
    // objects, grants, RLS and triggers are restored from the canonical schema.
    sql(fs.readFileSync('tests/fixtures/supabase-managed-foundation.sql', 'utf8').replace('CREATE EXTENSION IF NOT EXISTS "supabase_vault";', ''));
    sql(fs.readFileSync('tools/production-release/canonical-clean-bootstrap.sql', 'utf8'));
    if (sql("select exists(select 1 from information_schema.columns where table_schema='platform' and table_name='notification_channel_deliveries' and column_name='retry_cycle');").trim() === 'f') {
      sql(fs.readFileSync('supabase/migrations/20261203154030_canonical_whatsapp_attempt_history_retry.sql', 'utf8'));
    }
    // Replay the current manual-retry eligibility contract after the attempt-history foundation.
    sql(fs.readFileSync('supabase/migrations/20261203161700_whatsapp_manual_retry_fail_closed.sql', 'utf8'));
    sql(fs.readFileSync('supabase/migrations/20261203165200_whatsapp_manual_retry_dispatcher_route.sql', 'utf8'));
    sql(fs.readFileSync('supabase/migrations/20261204111500_gupshup_4003_manual_retry_after_review.sql', 'utf8'));
    sql(fs.readFileSync('supabase/migrations/20261206195000_whatsapp_130472_manual_retry_after_contact.sql', 'utf8'));
    const fixture = fs.readFileSync('tests/fixtures/whatsapp-attempt-history-retry.sql', 'utf8');
    sql(fixture);
    const setup = fixture.slice(0, fixture.indexOf('do $$declare claimed'));
    sql(setup + fs.readFileSync('tests/fixtures/whatsapp-permanent-rejection.sql', 'utf8') + '\nrollback;');
    const realSecuritySetup = setup.replace(/create or replace function reservations_private\.resolve_event_scope[\s\S]*?end\$\$;/, '');
    assert.ok(!realSecuritySetup.includes('TEST_PERMISSION_DENIED'));
    sql(realSecuritySetup + fs.readFileSync('tests/fixtures/whatsapp-retry-device-security.sql', 'utf8') + '\nrollback;');
    sql(fixture.slice(0, fixture.indexOf('do $$declare claimed')) + '\ncommit;');
    const id = 'a0000000-0000-4000-8000-000000000005';
    sql(`update platform.notification_channel_deliveries set status='failed',attempt_count=5,last_error_code='131000',next_attempt_at=null,lease_token=null,lease_expires_at=null where id='${id}';`);
    const request = (op) => `begin;select set_config('test.retry_authorized','yes',true);select platform_private.retry_communication_delivery('a0000000-0000-4000-8000-000000000001','${id}',1,'${op}');commit;`;
    const results = await Promise.all([
      concurrent(request('a0000000-0000-4000-8000-000000000010')),
      concurrent(request('a0000000-0000-4000-8000-000000000011')),
    ]);
    assert.equal(results.filter(r => r.code === 0).length, 1, JSON.stringify(results));
    assert.equal(results.filter(r => /COMMUNICATION_DELIVERY_RETRY_INELIGIBLE/.test(r.stderr)).length, 1);
    assert.equal(sql(`select retry_cycle||':'||attempt_count from platform.notification_channel_deliveries where id='${id}';`).trim(), '2:0');
    const claim = `select set_config('request.jwt.claims','{"role":"service_role"}',false);select platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}');`;
    const claims = await Promise.all([concurrent(claim), concurrent(claim)]);
    assert.ok(claims.every(r => r.code === 0), JSON.stringify(claims));
    assert.equal(claims.filter(r => r.stdout.includes('deliveryId')).length, 1, 'one lease across concurrent claimers');
    console.log('PASS: canonical schema replay, retry lifecycle, history, grants, concurrent manual requests and concurrent worker claims');
  } finally {
    run('dropdb', [db]); // Only the uniquely named database created above.
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
