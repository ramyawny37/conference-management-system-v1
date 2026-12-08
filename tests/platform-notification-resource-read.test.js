'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const migration=fs.readFileSync('supabase/migrations/20261207013000_notification_resource_read_inbox.sql','utf8');
const pwa=fs.readFileSync('pwa.js','utf8');
const edge=fs.readFileSync('supabase/functions/platform-device-operation/index.ts','utf8');

test('notification inbox lists only unread recipients from the canonical store',()=>{
  assert.match(migration,/r\.read_at is null/);
  assert.match(migration,/jsonb_array_length\(result\)/);
});

test('resource read is device-session scoped and authorization preserving',()=>{
  assert.match(migration,/mark_my_notification_resource_read/);
  assert.match(migration,/APPROVED_DEVICE_SESSION_REQUIRED/);
  assert.match(migration,/notification_user_is_authorized\(actor,e\.module_key,e\.scope_type,e\.scope_id\)/);
  assert.match(migration,/r\.user_id=actor/);
  assert.match(migration,/e\.module_key=p_module_key/);
  assert.match(migration,/e\.resource_type=p_resource_type/);
  assert.match(migration,/e\.resource_id=p_resource_id/);
  assert.match(migration,/revoke all on function platform_private\.mark_my_notification_resource_read\(uuid,text,text,text\) from public,anon,authenticated,service_role/);
});

test('platform consumes a resource-open event through the protected dispatcher',()=>{
  assert.match(pwa,/mark_my_notification_resource_read/);
  assert.match(pwa,/platform-resource-opened/);
  assert.match(pwa,/markResourceRead:markPlatformNotificationResourceRead/);
});

test('resource reads publish the canonical read event so request inbox and bell refresh together',()=>{
  assert.match(pwa,/markPlatformNotificationResourceRead\(detail\.moduleKey,detail\.resourceType,detail\.resourceId\)\.then\(function\(result\)/);
  assert.match(pwa,/new CustomEvent\('platform-notification-read'/);
  assert.match(pwa,/changedCount:Number\(result&&result\.changedCount\|\|0\)/);
});


test('resource read operation is admitted by the canonical platform edge gateway',()=>{
  assert.match(edge,/platform\.add\('mark_my_notification_resource_read'\)/);
});
