'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const script=fs.readFileSync('script.js','utf8');
test('place filter merges spelling variants and never hides housed people',()=>{
 assert.match(script,/function canonicalAccommodationPlaceKey\(value\)/);
 assert.match(script,/filters\.cities\.indexOf\(canonicalAccommodationPlaceKey\(person\.cityOrVillage\)\)<0/);
 assert.match(script,/showAllForPlace=\(advanced\.cities\|\|\[\]\)\.length>0/);
 assert.match(script,/return showAllForPlace\|\|!!pool\.unhoused/);
 assert.match(script,/' · غرفة '\+esc\(housedRooms/);
});
test('place key treats alef, ta marbuta, spaces and ال as the same village',()=>{
 const m=script.match(/function canonicalAccommodationPlaceKey\(value\)\{[\s\S]*?\n\}/)[0];
 const key=new Function(m+';return canonicalAccommodationPlaceKey;')();
 const k=new Set(['أبو حنس','ابو حنس','ابوحنس','الأبو حنس'].map(key));
 assert.equal(k.size,1);
});
