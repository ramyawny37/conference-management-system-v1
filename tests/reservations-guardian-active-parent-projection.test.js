'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261205210000_guardian_projection_active_parent_guard.sql','utf8');

test('late-link family projection requires an active guardian booking in the same event',()=>{
  assert.match(sql,/guardian_booking\.lifecycle_status=''active''/);
  assert.match(sql,/guardian_participant\.person_id=relation\.guardian_person_id/);
  assert.match(sql,/guardian_booking\.event_id=v_event_id/);
  assert.match(sql,/RESERVATIONS_GUARDIAN_ACTIVE_PARENT_PATCH_PRECONDITION_FAILED/);
  assert.match(sql,/RESERVATIONS_GUARDIAN_ACTIVE_PARENT_PATCH_POSTCONDITION_FAILED/);
});

test('audited family RPCs use the exact canonical device argument, not an undeclared variable',()=>{
  assert.match(sql,/v_device_token text := 'v_device_id'/);
  assert.match(sql,/v_device_replacement text := 'p_device_id'/);
  assert.match(sql,/set_conference_participation_guardian/);
  assert.match(sql,/execute v_definition/);
});
