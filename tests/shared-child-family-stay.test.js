'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261215010000_shared_child_family_stay.sql','utf8');
const script=fs.readFileSync('script.js','utf8');
test('shared child may stay with any adult of the family, not only the guardian',()=>{
 assert.match(sql,/child_family_adult_ids/);
 assert.match(sql,/shared_child_reference_stay/);
 assert.match(sql,/shared_child_stays_with_other_family/);
 assert.match(sql,/revoke all on function platform_private\.child_family_adult_ids/);
 assert.match(sql,/SHARED_CHILD_FAMILY_STAY_PATCH_NOT_APPLIED/);
});
test('room child dialog accepts any family adult for a child without a bed',()=>{
 assert.match(script,/function sameFamilyAdult\(adultId,child\)/);
 assert.match(script,/bedType==='shared'&&sameFamilyAdult\(guardian\.participationId,existingChild\)/);
});
