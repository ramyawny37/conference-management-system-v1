const fs=require('node:fs');const assert=require('node:assert/strict');
const sql=fs.readFileSync('supabase/migrations/20261204223000_communication_current_workspace_dedupe.sql','utf8');
assert.match(sql,/dependency_fingerprint=v_snapshot->>\\'fingerprint\\'/);
assert.match(sql,/review_state<>\\'cancelled\\'/);
assert.match(sql,/d\.status not in\(\\'cancelled\\',\\'expired\\'\)/);
assert.match(sql,/row_number\(\) over/);
assert.match(sql,/p_state='history'/);
assert.match(sql,/logical_rank=1/);
assert.doesNotMatch(sql,/delete from platform\.communication_intents/i);
assert.doesNotMatch(sql,/insert into platform\.notification_channel_deliveries/i);
console.log('communication current workspace dedupe contract: ok');

const canonical=fs.readFileSync('supabase/migrations/20261204224500_communication_accommodation_prepare_canonical_definition.sql','utf8');
assert.match(canonical,/create or replace function platform_private\.prepare_accommodation_communications/);
assert.match(canonical,/dependency_fingerprint=v_snapshot->>'fingerprint'/);
assert.match(canonical,/d\.status not in\('cancelled','expired'\)/);
assert.doesNotMatch(canonical,/pg_get_functiondef\('platform_private\.prepare_accommodation_communications/);
console.log('accommodation prepare canonical full-definition contract: ok');
