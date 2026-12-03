'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const edge = fs.readFileSync('supabase/functions/platform-notifications/index.ts', 'utf8');
const migration = fs.readFileSync(
  'supabase/migrations/20261203110559_platform_gupshup_invitation_template_parameters.sql',
  'utf8',
);
const locationFix = fs.readFileSync(
  'supabase/migrations/20261203130000_restore_invitation_location_in_approved_template.sql',
  'utf8',
);
const singleLineFix = fs.readFileSync(
  'supabase/migrations/20261203143000_flatten_gupshup_invitation_location_parameter.sql',
  'utf8',
);

test('manual invitation renderer provides the exact approved template body parameters', () => {
  assert.match(migration, /v_invitation_greeting:='بيك في بيتك'/);
  assert.match(migration, /v_invitation_event_name:=e\.name/);
  assert.match(migration, /v_invitation_event_date:=case/);
  assert.match(migration, /'greeting',v_invitation_greeting/);
  assert.match(migration, /'eventName',v_invitation_event_name/);
  assert.match(migration, /'eventDate',v_invitation_event_date/);
  assert.ok(migration.includes("'أهلاً '||v_invitation_greeting"));
  assert.ok(migration.includes("'يسعدنا دعوتك للمشاركة في '||e.name"));
  assert.ok(migration.includes("'موعد الفعالية: '||v_invitation_event_date"));
});

test('manual invitation retains the canonical public registration id and image source', () => {
  assert.match(migration, /v_target:='\.\/public-registration\.html\?event='\\|\\|c\.public_id::text/);
  assert.match(migration, /'targetUrl',v_target/);
  assert.match(migration, /return coalesce\(p_current_draft,'\{\}'::jsonb\)/);
});

test('Gupshup URL parameter can carry an explicit Production marker without changing the approved template URL', () => {
  assert.match(edge, /type GupshupTemplateParam=string\|\{key:string;prefix\?:string;prepend\?:string\}/);
  assert.match(edge, /typeof parameter\.prepend==='string'\)value=parameter\.prepend\+value/);
});


const retryPolicy = fs.readFileSync(
  'supabase/migrations/20261203152000_stop_retrying_permanent_whatsapp_rejections.sql',
  'utf8',
);

test('permanent Meta delivery rejections are not automatically retried', () => {
  assert.ok(retryPolicy.includes("left(coalesce(p_args->>'errorCode',''),6) not in('131049','131050','131026','132018')"));
  assert.ok(retryPolicy.includes("d.status='failed' and d.next_attempt_at is not null and d.next_attempt_at<=statement_timestamp()"));
  assert.ok(retryPolicy.includes("d.status='pending' and d.next_attempt_at is null"));
});

test('approved invitation keeps location in a single-line existing body parameter', () => {
  assert.ok(locationFix.includes('v_invitation_event_details:=v_invitation_event_date'));
  assert.ok(locationFix.includes('e.location'));
  assert.ok(singleLineFix.includes("then ' — '||btrim(e.location)"));
  assert.ok(!singleLineFix.includes("E'\\\\n📍 "));
  assert.ok(singleLineFix.includes("'eventDate',v_invitation_event_details"));
  assert.ok(!singleLineFix.includes("'eventLocation'"));
});

const externalRetryFix = fs.readFileSync(
  'supabase/migrations/20261203170000_fix_whatsapp_external_terminal_rejections.sql',
  'utf8',
);

test('WhatsApp external delivery does not retry permanent Meta rejections', () => {
  assert.ok(externalRetryFix.includes("d.status='failed' and d.next_attempt_at is not null and d.next_attempt_at<=statement_timestamp()"));
  assert.ok(externalRetryFix.includes("left(coalesce(p_args->>'errorCode',''),6) not in('131049','131050','131026','132018')"));
  assert.ok(externalRetryFix.includes("WHATSAPP_EXTERNAL_CLAIM_PREDICATE_NOT_FOUND"));
  assert.ok(externalRetryFix.includes("WHATSAPP_EXTERNAL_RETRY_EXPRESSION_NOT_FOUND"));
});
