'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const script=fs.readFileSync('script.js','utf8');
const style=fs.readFileSync('style.css','utf8');

test('a guardian chosen in a room slot counts for a companion child before the family is saved',()=>{
  const body=script.slice(script.indexOf('function addCanonicalAccommodationChildFromRoom('),script.indexOf("var old=ge('canonicalRoomChildDialog')"));
  assert.match(body,/Object\.keys\(editor\.slots\|\|\{\}\)\.forEach/);
  assert.match(body,/slot&&slot\.selectedParticipationId/);
  assert.match(body,/guardians\.push\(\{participationId:participationId/);
  assert.match(body,/canonicalRoomSlotArrival_/);
});

test('person filter groups every list under a foldable section and searches long lists',()=>{
  const body=script.slice(script.indexOf('function populateCanonicalAccommodationRoomCandidateFilters('),script.indexOf('function renderCanonicalAccommodationAssignmentCandidates('));
  ['النوع','الفئة','نوع الاشتراك','فترة الإقامة','المحافظة','القرية / المدينة','الكنيسة'].forEach(title=>assert.ok(body.includes("begin('"+title+"'"),title));
  assert.match(body,/<details class="canonical-room-filter-section">/);
  assert.match(body,/filterCanonicalAccommodationRoomFilterOptions\(this\)/);
  assert.match(script,/function updateCanonicalAccommodationRoomFilterSectionCounts\(/);
  assert.match(style,/\.canonical-room-filter-section>summary/);
  assert.match(style,/\.canonical-room-filter-option\[hidden\]/);
});

test('room leases are released after the result is returned and the next operation waits for that release',()=>{
  const integration=fs.readFileSync('js/platform-integration.js','utf8');
  assert.match(integration,/function deferLeaseReleases\(/);
  assert.match(integration,/function awaitLeaseRelease\(/);
  assert.match(integration,/Promise\.all\(affectedRooms\.map\(awaitLeaseRelease\)\)/);
  assert.match(integration,/markTiming\('leaseReleaseDeferred'\)/);
  assert.match(integration,/return awaitLeaseRelease\(roomId\)\.then\(function\(\)\{return getResourceLease\(/);
  assert.doesNotMatch(integration,/markTiming\('leaseReleaseStarted'\);return newlyAcquired\.reduce/);
});
