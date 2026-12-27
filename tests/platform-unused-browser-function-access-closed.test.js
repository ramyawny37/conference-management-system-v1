const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const sql=fs.readFileSync('supabase/migrations/20261227160000_close_unused_browser_function_access.sql','utf8');
test('conference section lock functions are closed to signed-in users and the unused admin check is dropped',()=>{
  for(const name of ['acquire','renew','release','get'])assert.match(sql,new RegExp('revoke execute on function public\\.'+name+'_conference_section_lock\\([^)]*\\) from public, anon, authenticated'));
  assert.match(sql,/drop function if exists public\.is_system_admin\(uuid\)/);
  assert.doesNotMatch(sql,/grant execute/i);
});
