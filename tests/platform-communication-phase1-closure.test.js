'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const migration = fs.readFileSync(
  'supabase/migrations/20261130223000_platform_communication_phase1_closure.sql',
  'utf8'
);

test('registration decisions stage operation-owned communication through the durable outbox', () => {
  assert.match(migration, /add column if not exists operation_identity text/);
  assert.match(migration, /communication_source_revision bigint/);
  assert.match(migration, /communication_dependency_fingerprint text/);
  assert.match(migration, /stage_public_registration_decision_notification\(\s*p_request_id uuid,\s*p_operation_id uuid,\s*p_state text/s);
  assert.match(migration, /'public-registration-decision:'\|\|r\.id::text\|\|':'\|\|p_operation_id::text/);
  assert.match(migration, /stage_public_registration_member_decision_notification\(r\.id,m\.member_key,p_operation_id/);
  assert.match(migration, /stage_public_registration_decision_notification\(r\.id,p_operation_id/);
  assert.match(migration, /on conflict\(dedupe_key\) do nothing/);
});

test('async dispatch creates review intents and Web Push but no external transport delivery', () => {
  assert.match(migration, /dispatch_public_registration_decision_notification/);
  assert.match(migration, /create_staged_communication_intent/);
  assert.match(migration, /communication_dependency_fingerprint/);
  assert.match(migration, /destination_kind='applicant_push_subscription'/);
  assert.match(migration, /select v_event_id,d\.id,'web_push'/);
  assert.doesNotMatch(migration, /notification_channel_deliveries[^;]+(?:'whatsapp'|'sms')/s);
  assert.doesNotMatch(migration, /https?:\/\/|graph\.facebook|meta[_-]/i);
});

test('legacy state trigger and zero-argument trigger function are removed', () => {
  assert.match(migration, /drop trigger if exists public_registration_decision_notification/);
  assert.match(migration, /drop function if exists platform_private\.stage_public_registration_decision_notification\(\)/);
  assert.doesNotMatch(migration, /create trigger public_registration_decision_notification/);
});

