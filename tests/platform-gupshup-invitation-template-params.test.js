'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const migration = fs.readFileSync(
  'supabase/migrations/20261203110559_platform_gupshup_invitation_template_parameters.sql',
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
  assert.ok(migration.includes("'يسعدنا دعوتك للمشاركة في '||v_invitation_event_name"));
  assert.ok(migration.includes("'موعد الفعالية: '||v_invitation_event_date"));
});

test('manual invitation retains the canonical public registration id and image source', () => {
  assert.match(migration, /v_target:='\.\/public-registration\.html\?event='\\|\\|c\.public_id::text/);
  assert.match(migration, /'targetUrl',v_target/);
  assert.match(migration, /return coalesce\(p_current_draft,'\{\}'::jsonb\)/);
});
