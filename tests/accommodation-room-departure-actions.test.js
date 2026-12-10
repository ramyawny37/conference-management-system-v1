'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

const script=fs.readFileSync('script.js','utf8');
function topFunction(name){
  const start=script.indexOf('function '+name+'('),end=script.indexOf('\nfunction ',start+10);
  assert.ok(start>=0&&end>start,name);return script.slice(start,end);
}

function setup(stay){
  const dom=new JSDOM('<div id="roomModal"><div data-canonical-stay="s1"><span class="canonical-room-stay-chip"></span><button class="canonical-room-action-depart"></button><input id="canonicalRoomStayLeave_s1" value=""></div></div>');
  const toasts=[];
  const context={document:dom.window.document,ge:id=>dom.window.document.getElementById(id),String,Number,
    canonicalAccommodationRoomEditorDraft:{operationalDay:5,stays:{s1:stay}},getCurrentConference:()=>({}),getConferenceOperationalDay:()=>5,
    showToast:message=>toasts.push(message)};
  vm.runInNewContext(topFunction('departCanonicalAccommodationFromRoomEditor'),context);
  return {dom,context,toasts};
}

test('departure stages the operational day as the stay leave day and can be undone',()=>{
  const {dom,context}=setup({occupancyId:'s1',arrivalDay:2,leaveDay:null});
  const input=dom.window.document.getElementById('canonicalRoomStayLeave_s1'),row=dom.window.document.querySelector('[data-canonical-stay]');
  assert.equal(context.departCanonicalAccommodationFromRoomEditor('s1'),true);
  assert.equal(input.value,'5');
  assert.ok(row.classList.contains('is-departing'));
  assert.match(row.querySelector('.canonical-room-stay-chip').textContent,/2 → 5/);
  assert.equal(context.departCanonicalAccommodationFromRoomEditor('s1'),true);
  assert.equal(input.value,'');
  assert.ok(!row.classList.contains('is-departing'));
});

test('departure is refused on or before the arrival day',()=>{
  const {dom,context,toasts}=setup({occupancyId:'s1',arrivalDay:5,leaveDay:null});
  assert.equal(context.departCanonicalAccommodationFromRoomEditor('s1'),false);
  assert.equal(dom.window.document.getElementById('canonicalRoomStayLeave_s1').value,'');
  assert.equal(toasts.length,1);
});

test('departure undo restores the original planned leave day',()=>{
  const {dom,context}=setup({occupancyId:'s1',arrivalDay:1,leaveDay:9});
  const input=dom.window.document.getElementById('canonicalRoomStayLeave_s1');
  context.departCanonicalAccommodationFromRoomEditor('s1');
  assert.equal(input.value,'5');
  context.departCanonicalAccommodationFromRoomEditor('s1');
  assert.equal(input.value,'9');
});

test('departed guests are counted from stay phase and the card quick actions are real operations',()=>{
  assert.doesNotMatch(script,/قيد الربط/);
  assert.match(script,/\['departed','غادروا'\]/);
  assert.match(script,/filter==='departed'&&!getCanonicalAccommodationDepartedOnDay/);
  assert.match(script,/function addCanonicalAccommodationRoomExtraBed\(/);
  assert.match(script,/extraBedCapacity:Number\(room\.extraBedCapacity\|\|0\)\+delta/);
  assert.match(script,/remove-extra-bed/);
  assert.match(script,/function clearCanonicalAccommodationRoom\(/);
  assert.match(script,/function moveCanonicalAccommodationWholeRoom\(/);
  const save=script.slice(script.indexOf('function saveCanonicalAccommodationRoomData('),script.indexOf('\nfunction renderCanonicalAccommodation('));
  assert.doesNotMatch(save,/guardianLeave/,'child leave days are synchronized centrally by the database, never sent from the client');
});

test('an untouched empty replacement search never invalidates the room save',()=>{
  const save=script.slice(script.indexOf('function saveCanonicalAccommodationRoomData('),script.indexOf('\nfunction renderCanonicalAccommodation('));
  assert.match(save,/replacementInput&&String\(replacementInput\.value\|\|''\)\.trim\(\)&&replacementInput\.value!==original\.personName/);
});
