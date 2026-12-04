const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const sql=fs.readFileSync('supabase/migrations/20261202163801_platform_communication_per_purpose_policy.sql','utf8');
const edge=fs.readFileSync('supabase/functions/platform-device-operation/index.ts','utf8');
test('communication policy supports canonical per-purpose modes',()=>{for(const mode of ["'ask'","'auto'","'off'"])assert.match(sql,new RegExp(mode));for(const purpose of ['registration.approved','booking.updated','payment.updated','accommodation.updated'])assert.match(sql,new RegExp(purpose.replace('.','\\.')));assert.match(sql,/communication_policy_mode/);});
test('postponed lifecycle supports direct send now and still enqueues canonically',()=>{assert.match(sql,/p_action in\('approve','send_now'\)/);assert.match(sql,/notification_channel_deliveries/);assert.match(sql,/COMMUNICATION_DELIVERY_ENQUEUE_FAILED/);});
test('policy stays on protected device dispatch',()=>{assert.match(sql,/get_communication_event_policy/);assert.match(sql,/resolve_event_scope/);assert.match(sql,/reservations\.communication\.configure/);});

test('policy read operation is exposed by the canonical protected Edge allowlist',()=>{assert.match(edge,/\['stage_public_registration_invitation','prepare_accommodation_communications','list_communication_intents','review_communication_intent','retry_communication_delivery','get_communication_event_policy','configure_communication_event_policy'\]/);});
