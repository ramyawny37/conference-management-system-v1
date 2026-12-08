'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const script=fs.readFileSync('script.js','utf8');
const style=fs.readFileSync('style.css','utf8');
const index=fs.readFileSync('index.html','utf8');

for(const name of ['openRoomEditor','renderRoomEditorFromDraft','applyEditorFormToDraftRoom','openMoveGuestDialog','openMoveRoomDialog','saveRoomData']){
  assert.doesNotMatch(script,new RegExp('function\\s+'+name+'\\s*\\('),name+' must remain retired');
}
assert.match(script,/function openCanonicalAccommodationRoomDetails\(/);
assert.match(script,/function saveCanonicalAccommodationRoomData\(/);
assert.match(script,/canonical-room-candidate-filters/);
assert.match(script,/canonical-room-slot-candidates/);
assert.match(style,/@media\(max-width:600px\)/);
assert.match(style,/#roomModal\.canonical-room-readonly \.canonical-room-slot-candidates/);
assert.match(style,/@media\(max-width:600px\)\{[\s\S]*?#roomModal\.canonical-room-readonly \.canonical-room-slot-candidates\{grid-column:1\/-1;position:relative;top:auto;inset-inline:auto/);
assert.match(style,/@media\(max-width:600px\)\{[\s\S]*?#roomModal\.canonical-room-readonly \.canonical-room-slot-option small\{font-size:11px;line-height:1\.45;white-space:normal/);
assert.match(script,/function closeRM\(\)[\s\S]*requestAnimationFrame\(function\(\)[\s\S]*window\.scrollTo\(\{top:0,left:0,behavior:'instant'\}\)/);
const occupantOwners=style.match(/#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)\{/g)||[];
assert.equal(occupantOwners.length,3,'one base owner plus bounded tablet and mobile overrides');
assert.match(style,/@media\(max-width:820px\)\{[\s\S]*?#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)\{grid-template-columns:minmax\(220px,.9fr\) minmax\(350px,1.35fr\)/);
assert.match(style,/@media\(max-width:600px\)\{[\s\S]*?#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)\{grid-template-columns:minmax\(0,1fr\);grid-template-areas:"identity" "stay" "replace" "status"/);
assert.doesNotMatch(style,/guest-person-picker-popover|partialTransferModal/);
assert.doesNotMatch(index,/partialTransferModal|onclick="addCI\(\)"/);
assert.match(index,/width=device-width,initial-scale=1\.0/);
assert.doesNotMatch(index,/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i);
console.log('canonical room mobile input UX and concise family-context boundary tests passed');

assert.match(script,/function canonicalAccommodationFamilyGroupKey\(item\)/);
assert.match(script,/function canonicalAccommodationFamilyMatchesBookingType\(item,bookingType,participations\)/);
assert.match(script,/familySearch=familyMembers\.map/);
assert.match(script,/familyLabel=canonicalAccommodationParticipationFamilyContext\(item,draft\.participations\)\.label/);
assert.doesNotMatch(script,/familyLabel=[^;]*'فرد مستقل'/);
assert.doesNotMatch(script,/familyLabel=[^;]*'نوع الاشتراك: '/);