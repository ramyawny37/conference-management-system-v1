const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const edge=fs.readFileSync('supabase/functions/platform-device-operation/index.ts','utf8');
const deviceOps=fs.readFileSync('supabase/migrations/20261130213000_platform_communication_review_device_operations.sql','utf8');
const workspace=fs.readFileSync('supabase/migrations/20261130233000_platform_communication_phase2a_review_workspace.sql','utf8');
const manualInvitation=fs.readFileSync('supabase/migrations/20261201014500_platform_communication_manual_invitation_staging.sql','utf8');

const operations=[
  'stage_public_registration_invitation',
  'list_communication_intents',
  'review_communication_intent',
  'configure_communication_event_policy'
];

test('Phase 2A communication operations stay aligned across Edge allowlist and canonical DB dispatcher',()=>{
  for(const operation of operations){
    assert.match(edge,new RegExp(`['"]${operation}['"]`),`Edge allowlist missing ${operation}`);
    assert.ok(deviceOps.includes(operation)||workspace.includes(operation)||manualInvitation.includes(operation),`DB dispatcher contract missing ${operation}`);
  }
  assert.doesNotMatch(edge,/reservations\.add\([^)]*communication_.*\*/);
});
