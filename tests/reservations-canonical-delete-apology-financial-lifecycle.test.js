'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261129120500_reservations_canonical_delete_apology_financial_lifecycle.sql','utf8');

test('delete uses one canonical scoped writer and retires the manual conference blocker',()=>{
  assert.match(sql,/create or replace function reservations_private\.delete_booking_scoped/);
  assert.match(sql,/return reservations_private\.delete_booking_scoped\(p_device_id,p_args\)/);
  assert.match(sql,/public\.delete_conference_participation/);
  assert.match(sql,/RESERVATIONS_DELETE_LIFECYCLE_CONTRACT_DRIFT/);
});
test('zero-cash delete and apology do not create financial settlements',()=>{
  assert.match(sql,/v_booking\.lifecycle_status='active' and v_collected>0/);
  assert.match(sql,/if collected>0 then/);
  assert.match(sql,/settlement_id:=null/);
});
test('conference family deletion preserves event isolation and paid-child settlement safety',()=>{
  assert.match(sql,/RESERVATIONS_CONFERENCE_PARTICIPATION_SHARED_ACTIVE_EVENT/);
  assert.match(sql,/RESERVATIONS_CHILD_BOOKING_SETTLEMENT_REQUIRED/);
  assert.match(sql,/child_booking\.event_id=v_booking\.event_id/);
  assert.match(sql,/child_participant\.person_id=any\(v_family_person_ids\)/);
});
test('history and central people are never deletion targets',()=>{
  assert.doesNotMatch(sql,/delete from reservations\.payments/i);
  assert.doesNotMatch(sql,/delete from platform\.people/i);
  assert.doesNotMatch(sql,/delete from reservations\.attendance_records/i);
  assert.doesNotMatch(sql,/delete from reservations\.operational_reviews/i);
});
test('private writer stays fail-closed',()=>{
  assert.match(sql,/security definer/);
  assert.match(sql,/set search_path=''/);
  assert.match(sql,/revoke all on function reservations_private\.delete_booking_scoped/);
  assert.match(sql,/grant execute on function reservations_private\.delete_booking_scoped\(uuid,jsonb\) to service_role/);
});
const ambiguityRepair=fs.readFileSync('supabase/migrations/20261130090000_reservations_cancel_booking_revision_ambiguity_reconciliation.sql','utf8');
test('cancel booking revision writer is explicitly qualified against PL/pgSQL ambiguity',()=>{
  assert.match(ambiguityRepair,/update reservations\.bookings as target_booking/);
  assert.match(ambiguityRepair,/revision=target_booking\.revision\+1/);
  assert.match(ambiguityRepair,/returning target_booking\.revision into booking\.revision/);
  assert.match(ambiguityRepair,/RESERVATIONS_CANCEL_BOOKING_AMBIGUITY_RECONCILIATION_FAILED/);
  assert.doesNotMatch(ambiguityRepair,/drop function|disable trigger|grant all/i);
});

const personAmbiguityRepair=fs.readFileSync('supabase/migrations/20261130090500_reservations_cancel_booking_person_id_ambiguity_reconciliation.sql','utf8');
test('cancel booking uses a distinct local person identity variable',()=>{
  assert.match(personAmbiguityRepair,/v_person_id uuid/);
  assert.match(personAmbiguityRepair,/participation\.person_id=v_person_id/);
  assert.match(personAmbiguityRepair,/booking\.scope_partition_id,booking\.id,v_person_id,collected/);
  assert.match(personAmbiguityRepair,/RESERVATIONS_CANCEL_BOOKING_PERSON_ID_RECONCILIATION_FAILED/);
  assert.doesNotMatch(personAmbiguityRepair,/drop function|disable trigger|grant all/i);
});

const canonicalCancel=fs.readFileSync('supabase/migrations/20261130071000_reservations_cancel_booking_canonical_definition.sql','utf8');
test('cancel booking canonical definition qualifies each booking update by its own alias',()=>{
  assert.match(canonicalCancel,/revision=target_booking\.revision\+1/);
  assert.match(canonicalCancel,/revision=child_booking\.revision\+1/);
  assert.match(canonicalCancel,/participation\.person_id=v_person_id/);
  assert.match(canonicalCancel,/returning target_booking\.revision into booking\.revision/);
  const bodyStart=canonicalCancel.indexOf('AS $function
  assert.ok(functionBody);
  assert.doesNotMatch(functionBody,/revision=revision\+1/);
  const childUpdate=functionBody.match(/update reservations\.bookings child_booking set[\s\S]*?where child_booking\.id<>booking\.id/i)?.[0] ?? '';
  assert.match(childUpdate,/revision=child_booking\.revision\+1/);
  assert.doesNotMatch(childUpdate,/target_booking\.revision/);
  assert.match(canonicalCancel,/RESERVATIONS_CANCEL_BOOKING_CANONICAL_DEFINITION_FAILED/);
});
);
  const bodyEnd=canonicalCancel.indexOf('end $function
  assert.ok(functionBody);
  assert.doesNotMatch(functionBody,/revision=revision\+1/);
  const childUpdate=functionBody.match(/update reservations\.bookings child_booking set[\s\S]*?where child_booking\.id<>booking\.id/i)?.[0] ?? '';
  assert.match(childUpdate,/revision=child_booking\.revision\+1/);
  assert.doesNotMatch(childUpdate,/target_booking\.revision/);
  assert.match(canonicalCancel,/RESERVATIONS_CANCEL_BOOKING_CANONICAL_DEFINITION_FAILED/);
});
,bodyStart);
  const functionBody=bodyStart>=0 && bodyEnd>bodyStart ? canonicalCancel.slice(bodyStart,bodyEnd+'end $function
  assert.ok(functionBody);
  assert.doesNotMatch(functionBody,/revision=revision\+1/);
  const childUpdate=functionBody.match(/update reservations\.bookings child_booking set[\s\S]*?where child_booking\.id<>booking\.id/i)?.[0] ?? '';
  assert.match(childUpdate,/revision=child_booking\.revision\+1/);
  assert.doesNotMatch(childUpdate,/target_booking\.revision/);
  assert.match(canonicalCancel,/RESERVATIONS_CANCEL_BOOKING_CANONICAL_DEFINITION_FAILED/);
});
.length) : '';
  assert.ok(functionBody);
  assert.doesNotMatch(functionBody,/revision=revision\+1/);
  const childUpdate=functionBody.match(/update reservations\.bookings child_booking set[\s\S]*?where child_booking\.id<>booking\.id/i)?.[0] ?? '';
  assert.match(childUpdate,/revision=child_booking\.revision\+1/);
  assert.doesNotMatch(childUpdate,/target_booking\.revision/);
  assert.match(canonicalCancel,/RESERVATIONS_CANCEL_BOOKING_CANONICAL_DEFINITION_FAILED/);
});
