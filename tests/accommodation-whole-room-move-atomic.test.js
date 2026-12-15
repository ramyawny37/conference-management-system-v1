'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const script=fs.readFileSync('script.js','utf8');
test('moving a whole room is one atomic request, not one request per person',()=>{
 const start=script.indexOf('function moveCanonicalAccommodationWholeRoom('),body=script.slice(start,script.indexOf('\nfunction ',start+10));
 assert.match(body,/saveConferenceFamilyAccommodationDraft\(current\.id,\{operationId:crypto\.randomUUID\(\),roomDraft:null,guardian:null,children:\[\],stays:moves\}\)/);
 assert.match(body,/operation:'move',sourceRoomId:String\(room\.roomId\),targetRoomId:String\(target\.roomId\)/);
 assert.doesNotMatch(body,/Promise\.resolve\(true\)/);
 assert.doesNotMatch(body,/moveConferenceAccommodation\(/);
});
