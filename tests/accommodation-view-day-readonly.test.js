const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const script=fs.readFileSync(__dirname+'/../script.js','utf8');
test('viewing another operational day is read-only and cannot open the room editor',()=>{
  assert.match(script,/function shiftAccommodationViewDay\(/);
  assert.match(script,/function isAccommodationViewOnly\(/);
  const render=script.slice(script.indexOf('function renderCanonicalAccommodation('));
  assert.match(render,/canManage=currentConferenceSectionCapability\('accommodationManage'\)&&!viewOnly/);
  const open=script.slice(script.indexOf('function openCanonicalAccommodationRoomDetails('),script.indexOf('function openCanonicalAccommodationRoomDetails(')+400);
  assert.match(open,/isAccommodationViewOnly\(current\)/);
});
