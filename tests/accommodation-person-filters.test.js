'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const script=fs.readFileSync('script.js','utf8');
const sql=fs.readFileSync('supabase/migrations/20261214180000_conference_participation_person_profile_fields.sql','utf8');
test('room person picker filters by age group and service sector',()=>{
 assert.match(script,/roomFilterServiceSector/);
 assert.match(script,/roomFilterAge/);
 assert.match(script,/canonicalAccommodationAgeGroup\(person\)/);
});
test('participation read exposes the person profile fields the filters need',()=>{
 assert.match(sql,/''serviceSector'',person\.service_sector/);
 assert.match(sql,/''governorate'',person\.governorate/);
 assert.match(fs.readFileSync('js/platform-integration.js','utf8'),/serviceSector:person\.serviceSector==null/);
});
test('room child picker offers only unaccommodated children of the guardians in the room',()=>{
 assert.match(script,/Object\.keys\(roomGuardianIds\)\.some\(function\(adultId\)\{return sameFamilyAdult\(adultId,item\);\}\)&&!accommodatedIds\[String\(item\.participationId\)\]/);
});
