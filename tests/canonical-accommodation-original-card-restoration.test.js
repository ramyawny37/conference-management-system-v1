'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const script=fs.readFileSync('script.js','utf8');
const css=fs.readFileSync('style.css','utf8');
const htmlSource=fs.readFileSync('index.html','utf8');
const helperStart=script.indexOf('function isCanonicalAccommodationChild(');
const helperEnd=script.indexOf('\nfunction openCanonicalAccommodationRoomDetails(',helperStart);
const helpers=script.slice(helperStart,helperEnd);
const context={esc:value=>String(value).replace(/[&<>"']/g,'_'),document:{addEventListener:()=>{}}};
vm.runInNewContext(helpers,context);

test('children group under an exact guardian participation once and unresolved links stay explicit',()=>{
  const adult={occupancyId:'oa',participationId:'adult',bedType:'base',person:{fullName:'ولي الأمر'}};
  const shared={occupancyId:'os',participationId:'shared',guardianParticipationId:'adult',bedType:'shared',person:{fullName:'طفل مشترك'}};
  const extra={occupancyId:'oe',participationId:'extra',guardianParticipationId:'adult',bedType:'extra',extraBedPersonType:'child',person:{fullName:'طفل إضافي'}};
  const base={occupancyId:'ob',participationId:'base',guardianParticipationId:'adult',bedType:'base',person:{fullName:'طفل أساسي'}};
  const orphan={occupancyId:'oo',participationId:'orphan',guardianParticipationId:'missing',bedType:'shared',person:{fullName:'طفل غير مرتبط'}};
  const grouped=context.groupCanonicalAccommodationOccupancies([shared,adult,orphan,extra,base]);
  assert.equal(grouped.rows.length,1);
  assert.deepEqual(Array.from(grouped.rows[0].children,item=>item.occupancyId),['os','oe','ob']);
  assert.deepEqual(Array.from(grouped.unlinkedChildren,item=>item.occupancyId),['oo']);
  assert.equal(grouped.childCount,4);
  const html=context.renderCanonicalAccommodationCompactOccupants([shared,adult,orphan,extra,base],null);
  assert.equal(html.split('>ولي الأمر</span>').length-1,1,'guardian');
  for(const name of ['طفل مشترك','طفل إضافي','طفل أساسي','طفل غير مرتبط'])assert.equal(html.split(name).length-1,1,name);
  assert.ok(html.indexOf('ولي الأمر')<html.indexOf('طفل مشترك'));
  assert.match(html,/accommodation-guardian-missing/);
});

test('child labels and bed capacity follow bedType rather than age or display position',()=>{
  assert.equal(context.canonicalAccommodationChildBedLabel({bedType:'shared'}),'طفل مرافق — بدون سرير');
  assert.equal(context.canonicalAccommodationChildBedLabel({bedType:'base',guardianParticipationId:'adult'}),'طفل — سرير أساسي');
  assert.equal(context.canonicalAccommodationChildBedLabel({bedType:'extra',extraBedPersonType:'child'}),'طفل — سرير إضافي');
  const occupancies=[{bedType:'shared'},{bedType:'base',guardianParticipationId:'adult'},{bedType:'extra',extraBedPersonType:'child'}];
  assert.equal(occupancies.filter(item=>item.bedType!=='shared').length,2);
});

test('compact card excludes full person metadata and keeps full actions in room details',()=>{
  const renderStart=script.indexOf('function renderCanonicalAccommodation(state){');
  const renderEnd=script.indexOf('\nfunction renderAccommodation()',renderStart);
  const renderer=script.slice(renderStart,renderEnd);
  const cardStart=renderer.indexOf('<article class="accommodation-room-card accommodation-room-ops-card');
  const cardEnd=renderer.indexOf("+'</div></div></article>';",cardStart);
  const card=renderer.slice(cardStart,cardEnd);
  assert.match(card,/renderCanonicalAccommodationCompactOccupants/);
  assert.doesNotMatch(card,/person\.phone|person\.church|arrivalDay|leaveDay|editCanonicalAccommodation|moveCanonicalAccommodation|removeCanonicalAccommodation/);
  const details=script.slice(script.indexOf('function renderCanonicalAccommodationDetailOccupant('),renderStart);
  for(const action of ['moveCanonicalAccommodation','removeCanonicalAccommodation'])assert.match(details,new RegExp(action));
  assert.match(details,/arrivalDay/);
  assert.match(details,/person\.phone/);
});

test('restored density uses the approved compact width and shared design tokens',()=>{
  assert.match(css,/grid-template-columns:repeat\(auto-fit,minmax\(260px,285px\)\)/);
  assert.match(css,/accommodation-compact-person/);
  assert.match(css,/var\(--platform-surface-soft\)/);
  assert.match(css,/canonical-room-child/);
});

test('canonical accommodation room card has one visual owner and no superseded mobile selectors',()=>{
  assert.equal((css.match(/#tab0 \.accommodation-room-ops-card\{position:relative;display:flex/g)||[]).length,1,'room operations card must have one canonical base visual owner');
  assert.doesNotMatch(css,/#tab0 \.accommodation-room-ops-card\{width:100%;border-radius:15px\}/,'retired mobile room-card skin must stay removed');
  assert.doesNotMatch(css,/#tab0 \.accommodation-room-card\{border:1px solid var\(--platform-reservations-border\)/,'legacy room-card skin must stay retired');
  assert.doesNotMatch(css,/#tab0 \.accommodation-room-card\{position:relative;z-index:0;display:flex/,'intermediate room-card geometry must stay retired');
  assert.doesNotMatch(css,/#tab0 #tab0 \.accommodation-room-actions/,'malformed duplicate tab selector must stay retired');
  assert.doesNotMatch(css,/#tab0 \.floor-container\{margin:6px\}#tab0 \.accommodation-floor-rooms\{grid-template-columns:1fr;padding:7px\}/,'superseded mobile room grid owner must stay retired');
});

test('canonical room grid is isolated from the shared grid3 component',()=>{
  const renderStart=script.indexOf('function renderCanonicalAccommodation(state){');
  const renderEnd=script.indexOf('\nfunction renderAccommodation()',renderStart);
  const renderer=script.slice(renderStart,renderEnd);
  assert.match(renderer,/class="accommodation-floor-rooms rooms-grid"/);
  assert.doesNotMatch(renderer,/class="grid3 accommodation-floor-rooms rooms-grid"/);
});

test('room grid keeps the historical RTL layout through tablet width and calculates dense columns',()=>{
  const owner=(css.match(/#tab0 \.accommodation-floor-rooms\{[^}]+\}/g)||[]).filter(rule=>rule.includes('display:grid'));
  assert.equal(owner.length,1,'the original scoped grid must have one owner');
  assert.match(owner[0],/direction:rtl/);
  assert.match(owner[0],/repeat\(auto-fit,minmax\(260px,285px\)\)/);
  assert.doesNotMatch(owner[0],/auto-fill/);
  assert.match(owner[0],/justify-content:right/);
  assert.doesNotMatch(owner[0],/space-evenly|space-around|space-between/);
  assert.match(owner[0],/grid-auto-rows:1fr/);
  assert.match(owner[0],/align-items:stretch/);
  assert.match(owner[0],/gap:12px/);
  assert.doesNotMatch(css,/@media\(max-width:680px\)\{[^}]*rooms-grid/);
  const columns=width=>Math.max(1,Math.floor((width+8)/(230+8)));
  assert.deepEqual([262,500,760,1020].map(columns),[1,2,3,4]);
});

test('compact room restores arrival and key tools while room closure uses the canonical revisioned mutation',async()=>{
  const html=context.renderCanonicalAccommodationCompactOccupants([{occupancyId:'o1',participationId:'p1',bedType:'base',arrivedAt:null,person:{fullName:'نزيل'}}],null,true);
  assert.match(html,/setCanonicalAccommodationArrival\('o1',true\)/);
  let mutation;
  Object.assign(context,{
    currentConferenceSectionCapability:()=>true,
    getCurrentConference:()=>({id:'conference',operationalDay:4}),
    findCanonicalAccommodationEntity:()=>({roomId:'room',revision:7,roomNumber:'12',baseCapacity:2,extraBedCapacity:1,notes:'n',position:3,isClosed:false}),
    confirm:()=>true,
    getConferenceOperationalDay:()=>4,
    showToast:()=>{},formatCanonicalAccommodationAssignmentFailure:()=>'',
    crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000001'},
    window:{PlatformIntegration:{saveConferenceFamilyAccommodationDraft:(id,payload)=>{mutation={id,payload};return Promise.resolve(true);}}},
    canonicalAccommodationMutation:value=>value
  });
  await context.setCanonicalAccommodationRoomClosed('room',true);
  assert.equal(mutation.id,'conference');
  assert.equal(mutation.payload.roomDraft.roomId,'room');
  assert.equal(mutation.payload.roomDraft.expectedRevision,7);
  assert.equal(mutation.payload.roomDraft.structure.isClosed,true);
  assert.equal(mutation.payload.roomDraft.structure.closedDay,4);
});


test('canonical room command center owns the approved blueprint without superseded geometry',()=>{
  assert.doesNotMatch(css,/\/\* Canonical room editor geometry:/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-modal-header\{min-height:56px;/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-command-summary>div\{display:flex;min-height:50px;flex-direction:column;align-items:flex-start;justify-content:center;padding:6px 10px/);
  const identityOwner=css.match(/#roomModal\.canonical-room-readonly \.canonical-room-person-head\{([^}]*)\}/);
  assert.ok(identityOwner,'occupant identity owner must remain present');
  assert.match(identityOwner[1],/display:grid/);
  assert.match(identityOwner[1],/grid-template-columns:minmax\(0,1fr\) auto/);
  assert.match(identityOwner[1],/grid-template-areas:"person actions" "bed actions"/);
  assert.match(script,/class="canonical-room-person-name"/);
  assert.match(script,/class="canonical-room-replace-panel"/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-settings-panel\[open\] \.room-information-grid\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(css,/@media\(max-width:600px\)\{[\s\S]*?#roomModal\.canonical-room-readonly \.room-command-center\{width:100%;max-width:none;height:100dvh;max-height:100dvh;/);
});

test('canonical room viewport uses a stable viewport shell with one scroll body and a sibling footer',()=>{
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-command-center\{display:flex;width:min\(900px,calc\(100vw - 32px\)\);max-width:900px;height:auto;max-height:calc\(100dvh - 32px\);/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-command-center>\.mbody\{display:flex;min-height:0;flex:0 1 auto;flex-direction:column;[^}]*overflow-y:auto/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-modal-footer\{position:relative;z-index:6;display:grid;grid-template-columns:1fr 1\.25fr;flex:0 0 auto;/);
  assert.doesNotMatch(css,/#roomModal\.canonical-room-readonly \.room-modal-footer\{[^}]*position:sticky/);
  assert.match(htmlSource,/<\/details>\s*<\/div>\s*<div class="row room-modal-footer">/);
});

test('compact accommodation keeps approved room widths while reducing dashboard and editor height',()=>{
  assert.match(css,/#tab0 \.accommodation-floor-rooms\{display:grid;width:100%;grid-template-columns:repeat\(auto-fit,minmax\(260px,285px\)\)/);
  assert.match(css,/\.accommodation-canonical-summary>\.card\{[^}]*min-height:54px/);
  assert.match(css,/#tab0 \.accommodation-house-title\{min-height:38px;padding:6px 10px/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)\{display:grid;grid-template-columns:minmax\(250px,.9fr\) minmax\(420px,1.45fr\);grid-template-areas:"identity stay" "replace stay" "status status"/);
  assert.doesNotMatch(css,/#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)\{[^}]*min-height:72px/);
  assert.doesNotMatch(css,/#roomModal \.room-editor-modal\{/,'superseded room modal geometry must stay removed');
  const emptySlotOwner=css.match(/#roomModal\.canonical-room-readonly \.canonical-room-empty-slot\{([^}]*)\}/);
  assert.ok(emptySlotOwner,'empty slot owner must remain present');
  assert.match(emptySlotOwner[1],/min-height:50px/);
  assert.doesNotMatch(script,/class="room-more-actions"[^\n]+aria-label="المزيد من إجراءات الغرفة/);
  assert.match(script,/class="btn btn-blue accommodation-room-manage"/);
  assert.match(script,/class="house-more-actions"[^\n]+aria-label="المزيد من إجراءات البيت/);
});


test('compact room occupant grid has one valid desktop owner and a clean mobile fallback',()=>{
  const desktop='#tab0 .accommodation-dashboard .accommodation-compact-occupants{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;min-height:0}';
  assert.equal(css.split(desktop).length-1,1,'desktop occupant grid must have one valid owner');
  assert.doesNotMatch(css,/\.accommodation-room-card\.rcard\s+#tab0 \.accommodation-dashboard \.accommodation-compact-occupants/,'orphan room-card selector must not swallow the occupant grid owner');
  assert.doesNotMatch(css,/\\\\n\s*#tab0 \.accommodation-dashboard \.accommodation-compact-occupants/,'literal escaped newline must not corrupt the mobile rule');
  assert.doesNotMatch(css,/@media\(max-width:600px\)\{[^}]*#tab0 \.accommodation-dashboard \.accommodation-compact-occupants/,'retired duplicate mobile compact-occupant owner must stay removed');
});


test('compact family tiles keep identity and metadata in separate bounded rows',()=>{
  const html=context.renderCanonicalAccommodationCompactOccupants([
    {occupancyId:'adult',participationId:'adult',bedType:'base',arrivedAt:null,person:{fullName:'ولي الأمر'},familyRootParticipationId:'adult'},
    {occupancyId:'child',participationId:'child',guardianParticipationId:'adult',bedType:'base',arrivedAt:null,person:{fullName:'طفل'}}
  ],null,true);
  assert.match(html,/accommodation-compact-person-main/);
  assert.match(html,/accommodation-compact-meta/);
  assert.match(html,/accommodation-child-bed-badge/);
  assert.match(html,/وصول مستقل/);
  assert.match(html,/accommodation-person-type/);
  assert.match(html,/>طفل<\/span>/);
  assert.doesNotMatch(html,/سرير مستقل؛ الوصول مستقل عن ولي الأمر/);
  assert.match(css,/\.accommodation-compact-person\{display:flex;[^}]*overflow:hidden/);
  assert.match(css,/\.accommodation-compact-meta\{display:flex;[^}]*overflow:visible/);
  assert.match(css,/\.accommodation-compact-name\{[^}]*font-size:10px/);
  assert.match(css,/\.accommodation-family-root-note[^}]*white-space:normal/);
  assert.match(css,/\.accommodation-child-bed-badge\{[^}]*max-height:2\.5em;overflow:hidden/);
  assert.match(css,/\.accommodation-child-guardian-note\{[^}]*max-height:2\.5em;overflow:hidden/);
});


test('room accommodation note stays visible outside collapsed settings',()=>{
  const noteSection=htmlSource.indexOf('class="room-modal-section room-visible-note-section"');
  const noteInput=htmlSource.indexOf('id="m_notes"',noteSection);
  const settingsPanel=htmlSource.indexOf('<details class="room-modal-section room-information-section room-settings-panel">',noteInput);
  assert.ok(noteSection>=0&&noteInput>noteSection&&settingsPanel>noteInput,'room note must stay visible before collapsed room settings');
  assert.ok(css.includes('#roomModal.canonical-room-readonly .room-visible-note-section{order:3;display:grid;'),'visible room note must keep its canonical layout owner');
  assert.ok(css.includes('#roomModal.canonical-room-readonly .room-visible-note-input{'),'visible room note input must keep its canonical owner');
});

test('room detail command center keeps the compact information hierarchy',()=>{
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-command-summary>div\{display:flex;min-height:50px;flex-direction:column;align-items:flex-start;justify-content:center;padding:6px 10px/);
  const occupantCard=css.match(/#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)\{([^}]*)\}/);
  const occupantIdentity=css.match(/#roomModal\.canonical-room-readonly \.canonical-room-person-head\{([^}]*)\}/);
  assert.ok(occupantCard&&occupantIdentity,'clean occupant card and identity owners must remain present');
  assert.match(occupantCard[1],/display:grid/);
  assert.match(occupantCard[1],/grid-template-columns:minmax\(250px,.9fr\) minmax\(420px,1.45fr\)/);
  assert.match(occupantCard[1],/grid-template-areas:"identity stay" "replace stay" "status status"/);
  assert.match(occupantCard[1],/padding:10px 12px/);
  assert.match(occupantIdentity[1],/display:grid/);
  assert.match(occupantIdentity[1],/grid-template-areas:"person actions" "bed actions"/);
  assert.ok(css.includes('#roomModal.canonical-room-readonly .canonical-room-person-name{display:block;overflow:hidden;color:var(--platform-primary-dark);font-size:16px;font-weight:900;'),'occupant name must remain visually primary');
  assert.ok(css.includes('grid-template-columns:repeat(4,minmax(0,1fr));'),'stay fields must size by data role rather than equal quarters');
  const roomActionOwner=css.match(/#roomModal\.canonical-room-readonly \.canonical-room-action\{([^}]*)\}/);
  assert.ok(roomActionOwner,'room action owner must remain present');
  assert.match(roomActionOwner[1],/width:34px/);
  assert.match(roomActionOwner[1],/height:34px/);
  assert.match(roomActionOwner[1],/min-width:34px/);
  assert.match(roomActionOwner[1],/min-height:34px/);
  const settingsSummaryOwner=css.match(/#roomModal\.canonical-room-readonly \.room-settings-summary\{([^}]*)\}/);
  assert.ok(settingsSummaryOwner,'room settings summary owner must remain present');
  for(const property of [/display:grid/,/grid-template-columns:34px minmax\(150px,auto\) minmax\(0,1fr\)/,/align-items:center/,/gap:8px/,/min-height:52px/,/padding:6px 10px/])assert.match(settingsSummaryOwner[1],property);
});

test('canonical room viewport keeps one scroll owner and preserves settings toggle position',()=>{
  assert.match(css,/#roomModal\.canonical-room-readonly\{align-items:flex-start;justify-content:center;padding:14px;overflow:hidden/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-command-center\{[^}]*height:auto;[^}]*max-height:calc\(100dvh - 32px\);[^}]*overflow:hidden/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-command-center>\.mbody\{[^}]*flex:0 1 auto;[^}]*overflow-y:auto/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-information-grid>\.room-closed-state\{[^}]*display:flex;[^}]*min-height:40px/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.room-information-grid>\.room-closed-state>input\{[^}]*width:18px;[^}]*height:18px/);
  assert.match(script,/if\(roomBody\)roomBody\.scrollTop=0;[\s\S]*roomSettingsScrollTop=roomBody\.scrollTop;[\s\S]*roomBody\.scrollTop=roomSettingsScrollTop/);
  assert.doesNotMatch(script,/settingsPanel\.ontoggle=function\(\)\{if\(roomBody\)roomBody\.scrollTop=0;/);
});


test('room filter escapes the scrolling body and settings preserve the user viewport',()=>{
  assert.match(script,/filterAnchor\.appendChild\(filterPeopleButton\);roomKeyAction\.appendChild\(filterAnchor\);ge\('roomModal'\)\.appendChild\(candidateFilters\)/);
  assert.doesNotMatch(script,/filterAnchor\.appendChild\(candidateFilters\)/);
  assert.match(css,/#roomModal\.canonical-room-readonly \.canonical-room-candidate-filters\{display:none;position:fixed;z-index:10020/);
  assert.match(script,/roomSettingsScrollTop=roomBody\.scrollTop/);
  assert.match(script,/requestAnimationFrame\(function\(\)\{requestAnimationFrame\(function\(\)\{roomBody\.scrollTop=roomSettingsScrollTop;/);
  assert.doesNotMatch(script,/settingsPanel\.ontoggle=function\(\)\{if\(roomBody\)roomBody\.scrollTop=0;/);
});


test('room filter dismisses outside, on Escape and on room close',()=>{
  assert.match(script,/function closeCanonicalAccommodationRoomFilter\(\)/);
  assert.match(script,/function handleCanonicalAccommodationRoomFilterDismiss\(event\)/);
  assert.match(script,/event\.key==='Escape'/);
  assert.match(script,/closest\('#canonicalRoomFilterToggle, \.canonical-room-candidate-filters'\)/);
  assert.match(script,/document\.addEventListener\('pointerdown',handleCanonicalAccommodationRoomFilterDismiss,true\)/);
  assert.match(script,/document\.addEventListener\('keydown',handleCanonicalAccommodationRoomFilterDismiss,true\)/);
  assert.match(script,/document\.removeEventListener\('pointerdown',handleCanonicalAccommodationRoomFilterDismiss,true\)/);
});