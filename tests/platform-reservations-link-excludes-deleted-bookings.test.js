const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261205190000_reservations_link_excludes_deleted_bookings.sql'),'utf8');

test('standalone event linking excludes deleted bookings from Conference projection',()=>{
  assert.match(migration,/link_standalone_event_to_conference\(uuid,jsonb\)/);
  assert.match(migration,/b\.lifecycle_status in \(''active'',''apologized''\)/);
  assert.doesNotMatch(migration,/lifecycle_status\s*=\s*'deleted'/i);
  assert.match(migration,/RESERVATIONS_LINK_DELETED_BOOKING_FILTER_PRECONDITION_FAILED/);
  assert.match(migration,/RESERVATIONS_LINK_DELETED_BOOKING_FILTER_VERIFICATION_FAILED/);
});

test('link repair preserves the single canonical booking projection and stable operation identity',()=>{
  assert.match(migration,/link_booking_to_canonical_participation/);
  assert.match(migration,/uuid_generate_v5\(v_operation_id,v_booking_id::text\)/);
  assert.doesNotMatch(migration,/insert into public\.conference_participations/i);
  assert.doesNotMatch(migration,/insert into platform\.people/i);
  assert.doesNotMatch(migration,/delete from /i);
});

test('apologized bookings retain their existing display projection while deleted bookings are excluded',()=>{
  assert.match(migration,/lifecycle_status in \(''active'',''apologized''\)/);
  assert.match(migration,/Apologized bookings[\s\S]*display-only lifecycle/);
});
