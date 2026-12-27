const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const sql=fs.readFileSync('supabase/migrations/20261227130000_retire_unused_conference_roles.sql','utf8');
const ui=fs.readFileSync('js/sync/module-permission-administration-ui.js','utf8');
test('legacy conference roles are removed only when unassigned and platform roles are kept',()=>{
  for(const code of ['conference_manager','conference_viewer','accommodation_manager','people_manager','restaurant_manager','transport_manager'])assert.match(sql,new RegExp("'"+code+"'"));
  assert.match(sql,/LEGACY_CONFERENCE_ROLE_STILL_ASSIGNED/);
  assert.doesNotMatch(sql,/platform_owner|platform_admin/);
});
test('permission administration UI no longer names retired roles',()=>{
  assert.doesNotMatch(ui,/conference_manager|people_manager|accommodation_manager|restaurant_manager|transport_manager|conference_viewer/);
});
