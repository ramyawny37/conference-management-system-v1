'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const migration=fs.readFileSync('supabase/migrations/20261207121500_public_registration_decision_consumes_unread.sql','utf8');

test('registration decision consumes only its submitted inbox notification',()=>{
  assert.match(migration,/after update of state on reservations\.public_registration_requests/);
  assert.match(migration,/new\.state not in \('approved','rejected','waitlisted'\)/);
  assert.match(migration,/recipient\.user_id=new\.decided_by/);
  assert.match(migration,/recipient\.read_at is null/);
  assert.match(migration,/event\.event_type='reservations\.public_registration\.submitted'/);
  assert.match(migration,/event\.resource_type='public_registration_request'/);
  assert.match(migration,/event\.resource_id=new\.id::text/);
  assert.match(migration,/notification_user_is_authorized/);
});

test('historical reconciliation is bounded to decided requests and their deciding recipient',()=>{
  assert.match(migration,/request\.decided_by is not null/);
  assert.match(migration,/recipient\.user_id=request\.decided_by/);
  assert.match(migration,/request\.state in \('approved','rejected','waitlisted'\)/);
  assert.match(migration,/event\.resource_id=request\.id::text/);
  assert.doesNotMatch(migration,/request\.state='submitted'/);
});
