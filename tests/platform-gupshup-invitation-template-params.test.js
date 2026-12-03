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


test('approved invitation keeps location in a single-line existing body parameter', () => {
  assert.match(locationFix, /v_invitation_event_details:=v_invitation_event_date/);
  assert.match(locationFix, /e\\.location/);
  assert.match(singleLineFix, /then ' — '\\|\\|btrim\\(e\\.location\\)/);
  assert.doesNotMatch(singleLineFix, /v_invitation_event_details:=[^;]*E'\\\\n/);
  assert.match(singleLineFix, /'eventDate',v_invitation_event_details/);
  assert.doesNotMatch(singleLineFix, /'eventLocation'/);
});
