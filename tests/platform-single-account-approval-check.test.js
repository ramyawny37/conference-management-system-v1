const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const sql=fs.readFileSync('supabase/migrations/20261227140000_single_account_approval_check.sql','utf8');
test('public account approval delegates to the private rule and keeps its signature',()=>{
  assert.match(sql,/create or replace function public\.is_account_approved\(user_id uuid default auth\.uid\(\)\)/);
  assert.match(sql,/platform_private\.is_account_approved\(user_id\)/);
  assert.doesNotMatch(sql,/select 1 from platform\.profiles/);
  assert.match(sql,/security definer/);
  assert.match(sql,/set search_path to ''/);
});
