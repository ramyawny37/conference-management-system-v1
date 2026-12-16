const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
const sql=fs.readFileSync('supabase/migrations/20261216010000_registration_notifications_read_for_all_after_decision.sql','utf8');
test('a decided registration request is marked read for every staff recipient, not only the decider',()=>{
  assert.match(sql,/reservations\.public_registration\.submitted/);
  assert.match(sql,/reservations\.public_registration\.member_added/);
  assert.doesNotMatch(sql,/recipient\.user_id\s*=\s*new\.decided_by/);
  assert.match(sql,/event\.resource_id=new\.id::text/);
});
