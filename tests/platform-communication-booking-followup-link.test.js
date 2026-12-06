const fs=require('fs'),assert=require('assert');
const migration=fs.readFileSync('supabase/migrations/20261206065907_communication_booking_followup_request_link.sql','utf8');
const page=fs.readFileSync('public-registration.js','utf8');

assert.match(migration,/render_current_communication_draft\(text,text,text,jsonb\)/);
assert.match(migration,/public_registration_requests request/);
assert.match(migration,/request\.booking_id=b\.id/);
assert.match(migration,/public_registration_request_members request_member/);
assert.match(migration,/request_member\.booking_id=b\.id/);
assert.match(migration,/request\.state='approved'/);
assert.match(migration,/requestReference=/);
assert.match(migration,/COMMUNICATION_PUBLIC_FOLLOWUP_AMBIGUOUS/);
assert.match(migration,/COMMUNICATION_BOOKING_FOLLOWUP_RENDERER_SOURCE_DRIFT/);
assert.match(migration,/COMMUNICATION_BOOKING_FOLLOWUP_RENDERER_POSTCONDITION_FAILED/);
assert.match(migration,/Legacy\/manual bookings without a public-registration request/);
assert.doesNotMatch(migration,/GUPSHUP_TEMPLATE_MAP|invitation\.manual|event_invitation/);
assert.doesNotMatch(migration,/trackingSecret|tracking_secret_digest/);

assert.match(page,/requestReference=params\.get\('requestReference'\)\|\|''/);
assert.match(page,/if\(requestReference\)\{var trackingPanel=document\.getElementById\('requestTrackingPanel'\)/);
assert.match(page,/if\(trackingPanel\)trackingPanel\.open=true/);
assert.match(page,/if\(recoveryPanel\)recoveryPanel\.open=true/);
assert.match(page,/أدخل بيانات مقدم الطلب الأساسية لتأكيد هويتك/);
assert.match(page,/var matched=history\.find\(function\(x\)\{return x\.reference===requestReference;\}\)/);
const startSource=page.slice(page.indexOf('async function start(){'),page.indexOf('void start();'));
assert.ok(startSource.indexOf('if(requestReference){var matched=history.find')<startSource.indexOf('var active=activeTracking()'));
assert.match(startSource,/if\(active&&!requestReference\)/);
assert.match(page,/async function recover\(\)[\s\S]*call\('recover',\{publicId:publicId,fullName:fullName,phone:phone,dateOfBirth:dob\}\)/);
console.log('booking/payment/accommodation follow-up URL contract: PASS');
