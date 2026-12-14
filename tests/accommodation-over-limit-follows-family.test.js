'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261215020000_accommodation_over_limit_follows_family.sql','utf8');
test('over-limit mark follows the guardian and the family head',()=>{
 assert.match(sql,/p\.guardian_participation_id,p\.family_root_participation_id/);
 assert.match(sql,/OVER_LIMIT_FAMILY_PATCH_ANCHOR_MISMATCH/);
 assert.doesNotMatch(sql,/\b(insert|delete|update|alter table|drop)\b/i);
});
