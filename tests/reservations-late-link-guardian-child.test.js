'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');

const migration=fs.readFileSync('supabase/migrations/20261205200000_reservations_late_link_guardian_children.sql','utf8');

test('late standalone-event linking projects event-scoped family relationships after booking linking',()=>{
  assert.match(migration,/reservations_private\.link_standalone_event_to_conference\(uuid,jsonb\)/);
  assert.match(migration,/from reservations\.event_guardian_children relation/);
  assert.match(migration,/relation\.scope_partition_id=v_new_partition/);
  assert.match(migration,/relation\.child_role=''child_dependent''/);
  assert.match(migration,/child_booking\.lifecycle_status in \(''active'',''apologized''\)/);
  assert.match(migration,/RESERVATIONS_LATE_LINK_GUARDIAN_CHILD_PRECONDITION_FAILED/);
  assert.match(migration,/RESERVATIONS_LATE_LINK_GUARDIAN_CHILD_POSTCONDITION_FAILED/);
});

test('dependent children receive a canonical Conference participation without a booking or financial row',()=>{
  assert.match(migration,/create_conference_participation/);
  assert.match(migration,/guardian-child-participation:/);
  assert.doesNotMatch(migration,/insert into reservations\.bookings/i);
  assert.doesNotMatch(migration,/insert into reservations\.payments/i);
  assert.doesNotMatch(migration,/insert into platform\.people/i);
});

test('paid child participation is linked to the exact guardian through the audited canonical operation',()=>{
  assert.match(migration,/set_conference_participation_guardian/);
  assert.match(migration,/guardian-child-link:/);
  assert.match(migration,/v_child_participation\.guardian_participation_id is distinct from v_guardian_participation\.id/);
  assert.match(migration,/RESERVATIONS_LINK_CHILD_GUARDIAN_CONFLICT/);
});

test('deleted paid child bookings remain excluded and unexpected guardian state fails closed',()=>{
  assert.match(migration,/child_booking\.lifecycle_status in \(''active'',''apologized''\)/);
  assert.match(migration,/RESERVATIONS_LINK_GUARDIAN_PARTICIPATION_REQUIRED/);
  assert.match(migration,/RESERVATIONS_LINK_CHILD_PARTICIPATION_REQUIRED/);
});
