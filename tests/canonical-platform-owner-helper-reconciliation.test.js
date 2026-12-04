const fs=require('node:fs');const assert=require('node:assert/strict');
const sql=fs.readFileSync('supabase/migrations/20261204225500_canonical_platform_owner_helper_reconciliation.sql','utf8');
assert.match(sql,/create or replace function platform_private\.is_canonical_platform_owner/);
assert.match(sql,/role\.domain='platform' and role\.code='platform_owner'/);
assert.match(sql,/profile\.account_status='approved'/);
assert.match(sql,/assignment\.revoked_at is null/);
assert.match(sql,/revoke all on function platform_private\.is_canonical_platform_owner/);
console.log('canonical platform owner helper reconciliation contract: ok');
