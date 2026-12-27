const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const sql=fs.readFileSync('supabase/migrations/20261227120000_platform_permission_surface_hardening.sql','utf8');
test('permission surface hardening is atomic and only narrows access',()=>{
  assert.match(sql,/^\s*begin;/);assert.match(sql,/commit;\s*$/);
  assert.match(sql,/revoke execute on function platform_private\.route_permission_administration\(uuid,text,jsonb\) from public, anon, authenticated/);
  assert.match(sql,/revoke execute on function platform\.grant_user_role\(uuid,text,text,text,uuid\) from public, anon, authenticated/);
  assert.doesNotMatch(sql,/\bgrant\s+execute|\bgrant\s+select|drop\s+(table|function)/i);
});
test('devices policy compares the authorization with the device row, not with itself',()=>{
  assert.match(sql,/device_authorization\.device_id = devices\.id/);
  assert.doesNotMatch(sql,/device_id = device_authorization\.id/);
});
test('backup table protection is conditional so clean databases still migrate',()=>{
  assert.match(sql,/if to_regclass\('platform\.notification_recipients_backup_20261216'\) is not null/);
});
