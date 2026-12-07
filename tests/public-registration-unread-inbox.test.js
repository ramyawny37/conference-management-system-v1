'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const migration=fs.readFileSync('supabase/migrations/20261207075500_public_registration_unread_admin_inbox.sql','utf8');

test('registration unread filter is recipient-read based and authorization preserving',()=>{
  assert.match(migration,/p_state not in\('unread','submitted','under_review','approved','rejected','waitlisted'\)/);
  assert.match(migration,/v_actor:=\(v_context->>'actorUserId'\)::uuid/);
  assert.match(migration,/nr\.user_id=v_actor and nr\.read_at is null/);
  assert.match(migration,/e\.resource_type='public_registration_request'/);
  assert.match(migration,/e\.resource_id=request\.id::text/);
  assert.match(migration,/notification_user_is_authorized\(v_actor,e\.module_key,e\.scope_type,e\.scope_id\)/);
});

test('registration unread filter keeps normal state and all-request filters canonical',()=>{
  assert.match(migration,/p_state is null/);
  assert.match(migration,/p_state<>'unread' and request\.state=p_state/);
});
