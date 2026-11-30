const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const migration = fs.readFileSync(
  'supabase/migrations/20261130233000_platform_communication_phase2a_review_workspace.sql',
  'utf8',
);
const renderers = fs.readFileSync(
  'supabase/migrations/20261130234500_platform_communication_phase2a_source_renderers.sql',
  'utf8',
);

test('Phase 2A stays on the canonical device operation and event permission boundary', () => {
  assert.match(migration, /resolve_event_scope\(p_device_id,p_event_id,'reservations\.communication\.view'\)/);
  assert.match(migration, /execute_device_operation\(uuid,uuid,bytea,text,text,jsonb\)/);
  assert.match(migration, /review_communication_intent/);
  assert.doesNotMatch(migration, /create table/i);
});

test('Phase 2A closes edit postpone cancel and server-side regenerate lifecycle gaps', () => {
  assert.match(migration, /p_action='edit'/);
  assert.match(migration, /p_action='postpone'/);
  assert.match(migration, /COMMUNICATION_CANCELLATION_REASON_REQUIRED/);
  assert.match(migration, /render_current_communication_draft/);
  assert.match(migration, /p_action='regenerate'/);
  assert.match(migration, /postpone_due/);
  assert.match(migration, /source_stale/);
  assert.match(migration, /if i\.review_state='cancelled'/);
});

test('ready remains review-only and external transports stay untouched', () => {
  assert.doesNotMatch(migration, /notification_channel_deliveries\s*\(/i);
  assert.doesNotMatch(migration, /meta|webhook|credential/i);
  assert.match(migration, /not review_required or auto_send/);
});

test('review history records every revision and list response contains canonical review fields', () => {
  assert.match(migration, /insert into platform\.communication_intent_versions/g);
  for (const field of ['recipientName','destination','messagePurpose','reviewState','scheduledFor','createdAt','cancellationReason']) {
    assert.match(migration, new RegExp(`'${field}'`));
  }
});

test('server-side regeneration covers registration booking payment and accommodation sources', () => {
  for (const source of ['public_registration_request','booking','booking_type','payment_state','accommodation']) {
    assert.match(renderers, new RegExp(`'${source}'`));
  }
  assert.match(renderers, /reservations\.bookings/);
  assert.match(renderers, /reservations\.public_registration_requests/);
});
