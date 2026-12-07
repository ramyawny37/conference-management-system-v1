const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const migration=fs.readFileSync('supabase/migrations/20261207163621_reservations_operations_arrival_room_key_contract.sql','utf8');

test('Reservations arrival is derived from canonical occupancy arrival state',()=>{
  assert.match(migration,/'arrivedAt'',o\.arrived_at,''arrived'',o\.arrived_at is not null/);
  assert.doesNotMatch(migration,/add column|create table/i);
});

test('Reservations room key remains canonical room-level custody with the real holder identity',()=>{
  assert.match(migration,/'keyHolderOccupancyId'',ra\.key_holder_occupancy_id/);
  assert.match(migration,/'keyHolderParticipationId'',khcp\.id/);
  assert.match(migration,/'keyHolderPersonId'',khcp\.person_id/);
  assert.match(migration,/'keyDelivered'',ra\.key_holder_occupancy_id is not null/);
  assert.doesNotMatch(migration,/create\s+(?:or replace\s+)?function\s+reservations\.read/i);
});

test('existing guardian eligibility projection is preserved',()=>{
  assert.doesNotMatch(migration,/guardian_participation_id\s*=\s*null|keyHolderEligible.*replace/i);
});
