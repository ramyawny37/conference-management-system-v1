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
 assert.match(script,/function canonicalAccommodationIsChildFamilyAdult\(adultId,child,participations\)/);
 assert.equal((script.match(/familyRootParticipationId/g)||[]).length>0,true);
 assert.doesNotMatch(script,/sameFamilyAdult/);
 assert.match(script,/bedType==='shared'&&canonicalAccommodationIsChildFamilyAdult\(guardian\.participationId,existingChild,editor\.participations\)/);
});
test('a child with a bed can be placed away from the guardian: picker lists every unaccommodated child',()=>{
 assert.match(script,/item\.guardianParticipationId&&!accommodatedIds\[String\(item\.participationId\)\]/);
 assert.doesNotMatch(script,/roomGuardianIds/);
 assert.match(script,/return form\.elements\.bed\.value==='shared'\?canonicalAccommodationIsChildFamilyAdult\(key,child,editor\.participations\):String\(child\.guardianParticipationId\)===key/);
});
test('a child without a bed is grouped under another family adult in the room when the guardian is elsewhere',()=>{
 assert.match(script,/function canonicalAccommodationRoomFamilyAdultId\(childOccupancy,guardianId,adultsByParticipation\)/);
 assert.match(script,/occupancy\.bedType==='shared'\)guardianId=canonicalAccommodationRoomFamilyAdultId\(occupancy,guardianId,byParticipation\)\|\|guardianId/);
});
