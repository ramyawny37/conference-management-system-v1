'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const database=read('supabase/migrations/20261211150000_staff_family_registration.sql');
const dispatch=read('supabase/migrations/20261211150100_staff_family_registration_dispatch.sql');
const edge=read('supabase/functions/platform-device-operation/index.ts');

test('staff families are requests with a staff source and no public channel',()=>{
  assert.match(database,/add column if not exists source text not null default 'public'/);
  assert.match(database,/check \(source in \('public','staff'\)\)/);
  assert.match(database,/source = 'public' and channel_id is not null and tracking_secret_digest is not null/);
  assert.match(database,/source = 'staff' and channel_id is null and tracking_secret_digest is null/);
  assert.match(database,/public_registration_requests_staff_operation_key[\s\S]*where source = 'staff'/);
});

test('public-channel side effects are skipped for staff requests and the inbox lists public ones only',()=>{
  assert.match(database,/stage_public_registration_request_notification\(\)[\s\S]*if new\.source = \\'staff\\' then return new;/);
  assert.match(database,/stage_public_registration_decision_notification\(uuid,uuid,text\)/);
  assert.match(database,/stage_public_registration_member_decision_notification\(uuid,uuid,uuid,text\)/);
  assert.match(database,/request\.source=''public''/);
});

test('the staff family operation approves through the existing family decision, atomically and idempotently',()=>{
  assert.match(database,/create or replace function reservations_private\.create_staff_family_registration/);
  assert.match(database,/resolve_event_scope\(p_device_id, v_event_id, 'reservations\.booking\.create'\)/);
  assert.match(database,/reservations_private\.decide_public_registration_family_request\(/);
  assert.match(database,/identityResolutionRequired', true/);
  assert.match(database,/RESERVATIONS_OPERATION_IDEMPOTENCY_CONFLICT/);
  assert.match(database,/revoke all on function reservations_private\.create_staff_family_registration\(uuid, jsonb\)\s+from public, anon, authenticated/);
  const resolutionIndex=database.indexOf("'identityResolutionRequired', true");
  const insertIndex=database.indexOf('insert into reservations.public_registration_requests(');
  assert.ok(resolutionIndex>0&&insertIndex>resolutionIndex,'nothing is written before every member has an identity decision');
});

test('the operation is dispatched exactly and allowed by the Edge function',()=>{
  assert.match(dispatch,/when \\'create_staff_family_registration\\' then/);
  assert.match(dispatch,/array\[\\'p_operation_id\\',\\'p_event_id\\',\\'p_members\\'\]/);
  assert.match(dispatch,/reservations_private\.create_staff_family_registration\(v_session\.device_id,p_args\)/);
  assert.match(edge,/'create_staff_family_registration'/);
});
