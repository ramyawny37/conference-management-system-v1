'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261205203000_reconcile_existing_linked_guardian_children.sql','utf8');

test('backfill repairs only already-linked Conference family relationships and validates guardian state first',()=>{
  assert.match(sql,/reservations\.event_guardian_children relation/);
  assert.match(sql,/event\.conference_id is not null/);
  assert.match(sql,/guardian_booking\.lifecycle_status='active'/);
  assert.match(sql,/guardian_participant\.person_id=relation\.guardian_person_id/);
  assert.match(sql,/RESERVATIONS_GUARDIAN_CHILD_BACKFILL_GUARDIAN_INVALID/);
  assert.match(sql,/RESERVATIONS_GUARDIAN_CHILD_BACKFILL_PAID_PARTICIPATION_MISSING/);
  assert.match(sql,/RESERVATIONS_GUARDIAN_CHILD_BACKFILL_CONFLICT/);
});

test('dependent children receive Participation only; no booking or payment is created',()=>{
  assert.match(sql,/relation\.child_role='child_dependent'/);
  assert.match(sql,/insert into public\.conference_participations/);
  assert.doesNotMatch(sql,/insert into reservations\.bookings/i);
  assert.doesNotMatch(sql,/insert into reservations\.payments/i);
  assert.doesNotMatch(sql,/insert into platform\.people/i);
});

test('paid child links only through a live booking and existing Participation',()=>{
  assert.match(sql,/relation\.child_role='child_paid'/);
  assert.match(sql,/booking\.lifecycle_status in \('active','apologized'\)/);
  assert.match(sql,/v_missing_paid_count>0/);
});

test('already linked child guardian is preserved and deleted paid bookings remain excluded',()=>{
  assert.match(sql,/child\.guardian_participation_id is not null[\s\S]*child\.guardian_participation_id is distinct from guardian\.id/);
  assert.match(sql,/child\.guardian_participation_id is null/);
  assert.doesNotMatch(sql,/lifecycle_status\s*=\s*'deleted'/i);
});
