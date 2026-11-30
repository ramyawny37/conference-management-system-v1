'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261130070000_reservations_cancel_booking_conference_id_ambiguity.sql','utf8');

test('conference apology uses an unambiguous scoped conference variable',()=>{
  assert.match(sql,/v_conference_id uuid/);
  assert.match(sql,/event\.conference_id into v_conference_id/);
  assert.match(sql,/participation\.conference_id=v_conference_id/);
  assert.match(sql,/changed\.conference_id=v_conference_id/);
  assert.match(sql,/RESERVATIONS_CANCEL_BOOKING_CONFERENCE_SCOPE_CONTRACT_DRIFT/);
  assert.match(sql,/RESERVATIONS_CANCEL_BOOKING_CONFERENCE_SCOPE_RECONCILIATION_FAILED/);
});

test('reconciliation removes the ambiguous conference variable references',()=>{
  assert.match(sql,/replace\(v_definition/);
  assert.match(sql,/position\(' participation\.conference_id=conference_id'|position\('participation\.conference_id=conference_id'/);
});
