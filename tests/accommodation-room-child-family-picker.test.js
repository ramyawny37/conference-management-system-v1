const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const script=fs.readFileSync('script.js','utf8');
test('room picker has an under-5 children filter',()=>{
  assert.match(script,/\['under5','أقل من 5 سنين'\]/);
  assert.match(script,/filter==='under5'\)\{var years=canonicalAccommodationPersonAgeYears\(person\);return !!item\.guardianParticipationId&&years!==null&&years<5;/);
});
test('adding a child from the room picker opens the family chooser instead of a bare slot',()=>{
  assert.match(script,/isChild\?'openCanonicalAccommodationRoomChildFamilyDialog':'addCanonicalAccommodationGuestToRoom'/);
});
test('family chooser lists the family adults, keeps the guardian required, and continues to the shared-bed child dialog',()=>{
  const start=script.indexOf('function openCanonicalAccommodationRoomChildFamilyDialog('),body=script.slice(start,script.indexOf('\nfunction stageCanonicalAccommodationRoomGuardian(',start));
  assert.match(body,/familyRootParticipationId/);
  assert.match(body,/isGuardian&&free\?' checked disabled'/);
  assert.match(body,/addCanonicalAccommodationGuestToRoom\(toStage\[index\]\)/);
  assert.match(body,/addCanonicalAccommodationChildFromRoom\(String\(draft\.roomId\),guardianId,null,String\(childParticipationId\)\)/);
  assert.match(script,/function addCanonicalAccommodationChildFromRoom\(roomId,guardianParticipationId,guardianDraftId,wantedChildId\)/);
});

test('family chooser checkboxes are not stretched by the generic dialog input rule',()=>{
  const css=fs.readFileSync('style.css','utf8');
  assert.match(css,/\.canonical-room-child-form \.canonical-child-family-row input\[type="checkbox"\]\{[^}]*width:20px;[^}]*min-height:0/);
});
