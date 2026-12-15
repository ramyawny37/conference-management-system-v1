'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const script=fs.readFileSync('script.js','utf8');
test('room add picker suggests people who fit the room and can stage a whole family',()=>{
 assert.match(script,/function canonicalAccommodationRoomSuggestionContext\(\)/);
 assert.match(script,/function canonicalAccommodationRoomSuggestion\(item,context\)/);
 assert.match(script,/\['suggested','مقترح'\],\['place','نفس القرية'\]/);
 assert.match(script,/scored\.sort\(function\(a,b\)\{return b\.score-a\.score\|\|a\.index-b\.index;\}\)/);
 assert.match(script,/function addCanonicalAccommodationFamilyToRoom\(participationId\)/);
 assert.match(script,/members\.slice\(0,free\)/);
});
test('suggestion scoring ranks family above place and church above age',()=>{
 const fn=name=>script.match(new RegExp('function '+name+'\\([\\s\\S]*?\\n\\}'))[0];
 const key=value=>String(value||'').trim();
 const ctx=new Function('canonicalAccommodationFamilyGroupKey','canonicalAccommodationPlaceKey','canonicalAccommodationAgeGroup',fn('canonicalAccommodationRoomSuggestion')+';return canonicalAccommodationRoomSuggestion;')(i=>String(i.familyRootParticipationId||i.participationId),key,()=>'adult');
 const context={families:{F:true},places:{p:true},churches:{c:true},ageGroups:{adult:true}};
 assert.equal(ctx({familyRootParticipationId:'F',person:{}},context).score,110);
 assert.equal(ctx({participationId:'x',person:{cityOrVillage:'p',church:'c'}},context).score,70);
 assert.equal(ctx({participationId:'y',person:{}},context).score,10);
});
test('an empty room still gets help: whole families first, then people grouped by village',()=>{
 assert.match(script,/\['families','أسر كاملة'\]/);
 assert.match(script,/filter==='families'\)return !item\.guardianParticipationId/);
 assert.match(script,/grouped\.sort\(function\(a,b\)\{return \(b\.mates-a\.mates\)\|\|a\.place\.localeCompare/);
});
