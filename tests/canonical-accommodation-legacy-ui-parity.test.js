'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..');
const ui=fs.readFileSync(path.join(root,'script.js'),'utf8');
const css=fs.readFileSync(path.join(root,'style.css'),'utf8');
const start=ui.indexOf('function renderCanonicalAccommodation(');
const end=ui.indexOf('\nfunction renderAccommodation()',start);
const renderer=ui.slice(start,end);
test('canonical accommodation source parses',()=>assert.doesNotThrow(()=>new vm.Script(ui,{filename:'script.js'})));
test('canonical resident projection preserves directory fields and ignores legacy guests when linked',()=>{
  const core=fs.readFileSync(path.join(root,'core.js'),'utf8');
  const begin=core.indexOf('function getConferenceRoomPeople(room,conference){');
  const finish=core.indexOf('\nfunction getConferenceOperationalDay(',begin);
  assert.ok(begin>=0&&finish>begin);
  const projection=core.slice(begin,finish);
  const context={getCanonicalConferenceCoreLink:()=>true};
  vm.runInNewContext(projection,context);
  const room={occupancies:[{occupancyId:'o1',participationId:'p1',arrivalDay:1,leaveDay:3,person:{personId:'person1',fullName:'Test Resident',phone:'123',church:'Test Church',gender:'female',dateOfBirth:'2000-01-01'}}],guests:[{name:'Legacy Resident'}]};
  const residents=context.getConferenceRoomPeople(room,{id:'conference1'});
  assert.equal(residents.length,1);
  assert.equal(residents[0].name,'Test Resident');
  assert.equal(residents[0].church,'Test Church');
  assert.equal(residents[0].gender,'female');
  assert.equal(residents[0].dateOfBirth,'2000-01-01');
  assert.equal(residents[0].participationId,'p1');
});

test('canonical child projection carries guardian fields and excludes legacy child rows',()=>{
  const core=fs.readFileSync(path.join(root,'core.js'),'utf8');
  const begin=core.indexOf('function getConferenceRoomPeople(room,conference){');
  const finish=core.indexOf('\nfunction getConferenceOperationalDay(',begin);
  assert.ok(begin>=0&&finish>begin);
  const context={getCanonicalConferenceCoreLink:()=>true};
  vm.runInNewContext(core.slice(begin,finish),context);
  const room={occupancies:[{occupancyId:'child-occ',participationId:'child-part',extraBedPersonType:'child',guardianParticipationId:'adult-part',guardianPersonId:'adult-person',guardianFullName:'Parent',guardianParticipationStatus:'active',person:{personId:'child-person',fullName:'Child'}}],children:[{name:'Legacy Child'}]};
  const residents=context.getConferenceRoomPeople(room,{id:'conference1'});
  assert.equal(residents.length,1);
  assert.equal(residents[0].guardianParticipationId,'adult-part');
  assert.equal(residents[0].guardianPersonId,'adult-person');
  assert.equal(residents[0].guardianFullName,'Parent');
  assert.equal(residents[0].guardianParticipationStatus,'active');
  assert.equal(residents[0].isChild,true);
});

test('one active accommodation renderer, without restoring legacy local UI',()=>{
  assert.ok(start>=0&&end>start);
  const entry=ui.slice(end,ui.indexOf('\nfunction ',end+10));
  assert.match(entry,/renderCanonicalAccommodation\(canonicalAccommodationState\(\)\)/);
  assert.doesNotMatch(entry,/getAllRooms\(|ensureAccommodationDisplayState\(/);
});
test('house summaries and floor toggles use canonical house/room identities',()=>{
  assert.match(renderer,/accommodation-house-head/);
  assert.match(renderer,/houseOccupied/);
  assert.match(renderer,/accommodationOpenFloors\[key\]===true/);
  assert.match(renderer,/toggleAccommodationFloor/);
  assert.match(renderer,/filter!=='all'/);
});
test('room states and guest badges derive from canonical operational occupancies',()=>{
  assert.match(renderer,/getCanonicalAccommodationOccupanciesOnDay/);
  for(const state of ['room-status-closed','room-status-over','room-status-full','room-status-partial','room-status-empty'])assert.ok(renderer.includes(state),state);
  assert.match(ui,/accommodation-arrival/);
  assert.match(ui,/room-icon-key/);
  assert.match(renderer,/extraBedPersonType==='child'/);
  assert.match(renderer,/bedType==='extra'/);
});
test('write actions remain permission gated and route to platform integration',()=>{
  for(const name of ['editCanonicalAccommodation','moveCanonicalAccommodation','removeCanonicalAccommodation','setCanonicalAccommodationArrival','setCanonicalAccommodationRoomKey']){
    const i=ui.indexOf('function '+name+'(');
    const j=ui.indexOf('\nfunction ',i+10);
    const body=ui.slice(i,j);
    assert.ok(i>=0,name);
    assert.match(body,/currentConferenceSectionCapability\('accommodationManage'\)/);
    if(name==='removeCanonicalAccommodation')assert.match(body,/stageCanonicalAccommodationRoomRemoval/);
    else assert.match(body,/PlatformIntegration|integration\./);
  }
});

test('canonical occupancy edit reuses the protected move contract in the same room',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationAssignment(');
  const end=ui.indexOf('\nfunction getCanonicalAccommodationOccupanciesOnDay',start);
  const body=ui.slice(start,end);
  assert.match(body,/draft\.mode==='edit'/);
  assert.match(body,/findCanonicalAccommodationEntity\('occupancy',draft\.occupancyId\)/);
  assert.match(body,/payload\.occupancyId=draft\.occupancyId/);
  assert.match(body,/payload\.expectedRevision=draft\.revision/);
  assert.match(body,/moveConferenceAccommodation\(current\.id,payload\)/);
  assert.doesNotMatch(body,/saveRoomData|requireLocalOnlyAccommodationMutation/);
  const rendererStart=ui.indexOf('function renderCanonicalAccommodation(');
  const rendererEnd=ui.indexOf('\nfunction renderAccommodation()',rendererStart);
  const unifiedRoomEditor=ui.slice(ui.indexOf('function renderCanonicalAccommodationDetailOccupant('),rendererStart);
  assert.match(unifiedRoomEditor,/canonicalRoomStayArrival_/);
  assert.doesNotMatch(unifiedRoomEditor,/editCanonicalAccommodation/);
});

test('canonical assignment can add a central person and resume the same room draft',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const start=ui.indexOf('function openCanonicalAccommodationPersonDialog(');
  const end=ui.indexOf('\nvar canonicalAccommodationAssignmentDraft=',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(html,/onclick="openCanonicalAccommodationPersonDialog\(\)"/);
  assert.match(body,/currentConferenceSectionCapability\('accommodationManage'\)/);
  assert.match(body,/currentConferenceSectionCapability\('peopleManage'\)/);
  assert.match(body,/accommodationAssignment:true/);
  assert.match(body,/getConferenceParticipationState/);
  assert.match(body,/resumeCanonicalAccommodationAssignmentForPerson/);
  assert.match(body,/selectCanonicalAccommodationParticipation/);
  assert.doesNotMatch(body,/peopleDb|localStorage|indexedDB|room\.guests/);
});

test('restored canonical person picker renders searchable rich rows and selects by participation identity',()=>{
  const dom=new JSDOM('<input id="canonicalAccommodationAssignmentSearch"><select id="canonicalAccommodationCategoryFilter"><option value="all">all</option></select><select id="canonicalAccommodationChildFilter"><option value="all">all</option></select><select id="canonicalAccommodationBookingTypeFilter"><option value="all">all</option></select><select id="canonicalAccommodationPeriodFilter"><option value="all">all</option></select><div id="canonicalAccommodationAssignmentResultCount"></div><div id="canonicalAccommodationAssignmentList"></div><button id="canonicalAccommodationAssignmentConfirm" disabled></button><small id="canonicalAccommodationSelectedPerson"></small>');
  const renderStart=ui.indexOf('function canonicalAccommodationBookingPeriodKinds(');
  const renderEnd=ui.indexOf('\nfunction syncCanonicalAccommodationReplacementFields(',renderStart);
  const context={
    canonicalAccommodationParticipationOverLimit:item=>(item.bookings||[]).some(b=>b&&b.intakeClass==='over_limit'),
    document:dom.window.document,
    String,
    canonicalAccommodationAssignmentDraft:{available:[
      {participationId:'participation-1',person:{fullName:'مريم حنا',phone:'0100',church:'كنيسة مارمرقس'}},
      {participationId:'participation-2',person:{fullName:'يوسف فريد',phone:'0200',church:'كنيسة العذراء'}}
    ],selectedParticipationId:null},
    canonicalAccommodationPersonAgeText:()=>"",
    ge:id=>dom.window.document.getElementById(id),
    normalizePersonKey:value=>String(value||'').trim().toLowerCase(),
    syncCanonicalAccommodationReplacementFields:()=>false
  };
  vm.runInNewContext(ui.slice(renderStart,renderEnd)+';this.renderList=renderCanonicalAccommodationAssignmentCandidateList;this.select=selectCanonicalAccommodationParticipation;',context);
  assert.equal(context.renderList(),2);
  const rows=dom.window.document.querySelectorAll('[role="option"]');
  assert.equal(rows.length,2);
  assert.match(rows[0].textContent,/مريم حنا/);
  assert.match(rows[0].textContent,/0100/);
  assert.match(rows[0].textContent,/كنيسة مارمرقس/);
  rows[0].click();
  assert.equal(context.canonicalAccommodationAssignmentDraft.selectedParticipationId,'participation-1');
  assert.equal(dom.window.document.getElementById('canonicalAccommodationAssignmentConfirm').disabled,false);
  assert.equal(dom.window.document.getElementById('canonicalAccommodationSelectedPerson').textContent,'مريم حنا');
  dom.window.document.getElementById('canonicalAccommodationAssignmentSearch').value='يوسف';
  assert.equal(context.renderList(),1);
  assert.match(dom.window.document.querySelector('[role="option"]').textContent,/يوسف فريد/);
});

test('canonical assignment opens with the historical picker-first interaction without a load step',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const start=ui.indexOf('function assignCanonicalAccommodation(roomId){');
  const end=ui.indexOf('\nfunction openCanonicalAccommodationPersonDialog(',start);
  const body=ui.slice(start,end);
  assert.match(body,/modal\.style\.display='flex';\s*renderCanonicalAccommodationAssignmentCandidates\(\);\s*ge\('canonicalAccommodationAssignmentSearch'\)\.focus\(\)/);
  assert.doesNotMatch(html,/canonical-accommodation-load-candidates|>عرض الأشخاص المتاحين</);
  assert.match(html,/id="canonicalAccommodationAssignmentList" role="listbox"/);
  assert.match(html,/onchange="renderCanonicalAccommodationAssignmentCandidates\(\)"/);
});

test('canonical assignment exposes shared child occupancy without consuming a bed',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html,/id="canonicalAccommodationBedType"[\s\S]*option value="shared"/);
  const start=ui.indexOf('function confirmCanonicalAccommodationAssignment(');
  const end=ui.indexOf('\nfunction editCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.match(body,/bedType:ge\('canonicalAccommodationBedType'\)\.value/);
  assert.match(body,/extraBedPersonType:ge\('canonicalAccommodationBedType'\)\.value==='extra'/);
});
test('responsive room and guest layouts and collapsed floors exist',()=>{
  assert.match(css,/\.ui-chip\.is-active/);
  assert.match(css,/accommodation-house-meter/);
  assert.match(css,/accommodation-guest-row/);
  assert.match(css,/accommodation-room-card\.room-status-over/);
  assert.match(css,/@media\(max-width:680px\)/);
});

test('original accommodation workspace and room card shell use canonical data and actions',()=>{
  for(const token of ['accommodation-workspace','accommodation-primary-column','canonical-accommodation-filter-strip','floor-container','accommodation-floor-rooms','accommodation-room-ops-card','accommodation-room-card-head','accommodation-room-card-body','accommodation-compact-occupants','accommodation-room-actions','accommodation-room-manage'])assert.match(renderer,new RegExp(token),token);
  for(const retired of ['rcard-head','rcard-body','room-more-actions'])assert.doesNotMatch(renderer,new RegExp(retired),retired);
  assert.match(renderer,/renderAccommodationQuickFilters\('canonical-accommodation-filter-strip',filterCounts\)/);
  assert.doesNotMatch(renderer,/renderAccommodationQuickFilters\('canonical-accommodation-sidebar'\)/);
  assert.match(renderer,/openCanonicalAccommodationRoomDetails/);
  assert.doesNotMatch(renderer,/openRoomEditor|saveRoomData/);
});

test('canonical room editor reuses roomModal and saves through one central draft contract',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const detailStart=ui.indexOf('function openCanonicalAccommodationRoomDetails(');
  const detailEnd=ui.indexOf('\nfunction renderCanonicalAccommodation(',detailStart);
  const body=ui.slice(detailStart,detailEnd);
  assert.match(html,/id="roomModalSaveButton"/);
  assert.match(body,/canonicalAccommodationState\(\)/);
  assert.match(body,/getCanonicalAccommodationOccupanciesOnDay\(room,day\)/);
  assert.match(body,/saveButton\.onclick=saveCanonicalAccommodationRoomData/);
  assert.match(body,/ge\('roomModal'\)\.style\.display='flex'/);
  assert.match(body,/save_conference_accommodation_room_draft/);
  assert.match(body,/structureChanged\?structure:null/);
  assert.doesNotMatch(body,/mutateConferenceAccommodationStructure\(current\.id,'update_accommodation_room'/);
  assert.doesNotMatch(body,/\bsave\(\)|current\.houses\s*=|room\.guests|room\.children/);
});

test('canonical room editor renders one integrated slot per base and extra bed without the separate assignment route',()=>{
  const detailStart=ui.indexOf('function openCanonicalAccommodationRoomDetails(');
  const detailEnd=ui.indexOf('\nfunction saveCanonicalAccommodationRoomData(',detailStart);
  const body=ui.slice(detailStart,detailEnd);
  assert.match(body,/for\(var baseIndex=baseOccupancies\.length;baseIndex<Number\(room\.baseCapacity\|\|0\);baseIndex\+\+\)/);
  assert.match(body,/for\(var extraIndex=manualExtraOccupancies\.length;extraIndex<Number\(room\.extraBedCapacity\|\|0\);extraIndex\+\+\)/);
  assert.match(body,/ge\('m_extra_beds'\)\.oninput/);
  assert.match(body,/occupancyGroups\.rows\.find/);
  assert.match(body,/canonicalAccommodationRoomEmptySlotHtml/);
  assert.match(body,/renderCanonicalAccommodationDetailOccupant/);
  assert.doesNotMatch(body,/closeRM\(\);assignCanonicalAccommodation/);
  const slot=ui.slice(ui.indexOf('function canonicalAccommodationRoomEmptySlotHtml('),ui.indexOf('\nfunction renderCanonicalAccommodationCompactOccupants('));
  assert.match(slot,/يُطبّق عند حفظ الغرفة/);
  assert.doesNotMatch(slot,/confirmCanonicalAccommodationRoomSlot|assignConferenceAccommodation/);
  assert.doesNotMatch(slot,/saveRoomData|room\.guests|localStorage|indexedDB/);
});

test('integrated room slot picker searches central participations and invalidates a stale visible-name selection',()=>{
  const dom=new JSDOM('<input id="canonicalRoomSlotSearch_base_0"><input id="canonicalRoomSlotParticipation_base_0"><input id="canonicalRoomSlotArrival_base_0" value="1"><input id="canonicalRoomSlotLeave_base_0"><div id="canonicalRoomSlotCandidates_base_0"></div><button id="canonicalRoomSlotAssign_base_0" disabled></button>');
  const start=ui.indexOf('function getCanonicalAccommodationRoomSlotDraft(');
  const end=ui.indexOf('\nfunction openCanonicalAccommodationRoomSlotPersonDialog(',start);
  const draft={participations:[{participationId:'p1',status:'active',person:{fullName:'مريم حنا',phone:'0100',church:'مارمرقس'}},{participationId:'p2',status:'active',person:{fullName:'يوسف فريد'}}],slots:{base_0:{bedType:'base',selectedParticipationId:null,selectedLabel:'',available:[]}}};
  const context={canonicalAccommodationParticipationOverLimit:item=>(item.bookings||[]).some(b=>b&&b.intakeClass==='over_limit'),document:dom.window.document,String,Object,Number,canonicalAccommodationRoomEditorDraft:draft,ge:id=>dom.window.document.getElementById(id),normalizePersonKey:value=>String(value||'').trim().toLowerCase(),canonicalAccommodationState:()=>({houses:[]}),getCanonicalAccommodationAvailableParticipations:items=>items,canonicalAccommodationRoomCandidateFilterState:query=>({query}),canonicalAccommodationParticipationMatchesFilters:(item,filters)=>!filters.query||String(item.person&&item.person.fullName||'').includes(filters.query),canonicalAccommodationPersonAgeText:()=>"",canonicalAccommodationParticipationFamilyContext:(item,participations)=>{const rootId=String(item.familyRootParticipationId||'');const isRoot=!rootId&&(participations||[]).some(member=>String(member.familyRootParticipationId||'')===String(item.participationId||''));return {label:isRoot?'رب الأسرة':rootId?'تابع لـ: '+String(item.familyRootFullName||'غير محدد'):''};},esc:value=>String(value||'')};
  vm.runInNewContext(ui.slice(start,end)+';this.renderCandidates=renderCanonicalAccommodationRoomSlotCandidates;this.select=selectCanonicalAccommodationRoomSlotParticipation;',context);
  assert.equal(context.renderCandidates('base_0'),2);
  assert.equal(dom.window.document.querySelectorAll('[role="option"]').length,2);
  dom.window.document.querySelector('[role="option"]').click();
  assert.equal(draft.slots.base_0.selectedParticipationId,'p1');
  dom.window.document.getElementById('canonicalRoomSlotSearch_base_0').value='اسم مختلف';
  context.renderCandidates('base_0');
  assert.equal(draft.slots.base_0.selectedParticipationId,null);
  assert.equal(dom.window.document.getElementById('canonicalRoomSlotParticipation_base_0').value,'');
});

test('central person creation resumes the same integrated room slot draft',()=>{
  const save=ui.slice(ui.indexOf('function refreshCanonicalPeopleAfterDuplicate('),ui.indexOf('\nfunction saveLocalOnlyPersonDialog('));
  assert.match(save,/accommodationRoomSlotKey=personDialogContext\.accommodationRoomSlotKey\|\|''/);
  assert.match(save,/resumeCanonicalAccommodationRoomSlotForPerson\(selectedPersonId,accommodationRoomSlotKey\)/);
  assert.match(save,/resumeCanonicalAccommodationRoomSlotForPerson\(createdPersonId,accommodationRoomSlotKey\)/);
  assert.match(save,/resumeCanonicalAccommodationRoomSlotForPerson\(personId,accommodationRoomSlotKey\)/);
});

test('canonical move picker excludes closed, current and zero-capacity rooms without using current-day occupancy',()=>{
  const start=ui.indexOf('function moveCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.match(body,/!r\.isClosed&&String\(r\.roomId\)!==sourceRoomId/);
  assert.match(ui,/function canonicalAccommodationOccupancyRoomId\(/);
  assert.doesNotMatch(body,/getCanonicalAccommodationOccupanciesOnDay\(r,operationalDay\)\.length/);
  assert.match(body,/Number\(r\.baseCapacity\|\|0\)\+Number\(r\.extraBedCapacity\|\|0\)/);
  assert.match(body,/capacity>0/);
  assert.match(body,/moveConferenceAccommodation\(conference\.id/);
});

test('canonical move day is confirmed in-app and cancellation has no mutation',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const start=ui.indexOf('function moveCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.doesNotMatch(body,/prompt\(/);
  assert.match(body,/openCanonicalAccommodationMoveDayDialog/);
  assert.match(ui,/function closeCanonicalAccommodationMoveDayDialog\(\)/);
  assert.match(ui,/canonicalAccommodationMoveDraft=null/);
  assert.match(ui,/function confirmCanonicalAccommodationMoveDay\(\)/);
  assert.match(ui,/expectedRevision:draft\.revision/);
  assert.match(ui,/currentConferenceSectionCapability\('accommodationManage'\)/);
  assert.match(html,/id="canonicalAccommodationMoveDayModal"/);
  assert.match(html,/id="canonicalAccommodationMoveDayError"/);
  assert.match(html,/onclick="closeCanonicalAccommodationMoveDayDialog\(\)">إلغاء/);
});

test('searchable person and room picker cancellation clears its callback without mutation',()=>{
  const start=ui.indexOf('function closeSearchableSelectDialog(){');
  const end=ui.indexOf('\nfunction renderSearchableSelectList()',start);
  const close=ui.slice(start,end);
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(close,/modal\.style\.display = 'none'/);
  assert.match(close,/onSelect: null/);
  assert.doesNotMatch(close,/onSelect\s*\(|assignConferenceAccommodation|moveConferenceAccommodation/);
  assert.match(html,/id="searchableSelectModal"[\s\S]*onclick="closeSearchableSelectDialog\(\)">إلغاء/);
});

test('move effective day accepts ordinary numeric days and rejects malformed input',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationMoveDay(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  const match=body.match(/if\(!\/(\^.*?\$)\/\.test\(textValue\)/);
  assert.ok(match,'effective-day input must be validated with a regular expression');
  const numericDay=new RegExp(match[1]);
  assert.equal(numericDay.test('1'),true);
  assert.equal(numericDay.test('12'),true);
  assert.equal(numericDay.test('12a'),false);
  assert.equal(numericDay.test(''),false);
  assert.equal(numericDay.test('-1'),false);
});

test('canonical move checks destination capacity at every occupancy start in requested interval',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationMoveDay(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/findCanonicalAccommodationEntity\('room',draft\.roomId\)/);
  assert.match(body,/canonicalAccommodationIntervalsOverlap\(day,draft\.leaveDay,item\.arrivalDay,item\.leaveDay\)/);
  assert.match(body,/boundaries\.push\(Number\(item\.arrivalDay\)\)/);
  assert.match(body,/getCanonicalAccommodationOccupanciesOnDay\(targetRoom,checkDay\)/);
  assert.match(body,/bedOccupants=occupants\.filter\(function\(item\)\{return item\.bedType!=='shared';\}\)/);
  assert.match(body,/bedOccupants\.length>=capacity/);
  assert.doesNotMatch(body,/return occupants\.length>=capacity/);
  assert.match(body,/item\.bedType==='extra'/);
  assert.match(body,/length>=bedCapacity/);
  assert.ok(body.indexOf('if(isFull)')<body.indexOf('moveConferenceAccommodation('));
});

test('move confirmation stays open on failed central mutation and disables duplicate submission',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationMoveDay(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/if\(button\)button\.disabled=true/);
  assert.match(body,/Promise\.resolve\(result\)\.then/);
  assert.match(body,/if\(saved\)\{if\(canonicalAccommodationMoveDraft===draft\)closeCanonicalAccommodationMoveDayDialog\(\);return saved;\}/);
  assert.match(body,/if\(button\)button\.disabled=false/);
  assert.ok(body.indexOf('closeCanonicalAccommodationMoveDayDialog();')>body.indexOf('Promise.resolve(result).then'));
});

test('central accommodation mutation stays unconfirmed when hydration fails',()=>{
  const start=ui.indexOf('function canonicalAccommodationMutation(');
  const end=ui.indexOf('\nfunction refreshCanonicalConferenceOperationalDependencies(',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/refreshCanonicalConferenceOperationalDependencies\(conferenceId,generation,\{accommodationFresh:true\}\)\.then/);
  assert.match(body,/تم تنفيذ العملية، لكن تعذر تحديث البيانات المعروضة/);
  assert.match(body,/throw error\|\|\{code:'CANONICAL_CONFERENCE_REFRESH_FAILED'\}/);
  assert.match(body,/\.catch\(function\(error\)/);
});

test('move dialog defaults effective day within the occupancy stay interval',()=>{
  const start=ui.indexOf('function openCanonicalAccommodationMoveDayDialog(');
  const end=ui.indexOf('\nfunction confirmCanonicalAccommodationMoveDay(',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/Math\.max\(firstDay,Math\.min\(Number\(getConferenceOperationalDay\(conference\)\),lastDay\)\)/);
  assert.match(body,/input\.value=String\(suggestedDay\)/);
  assert.match(body,/input\.min=String\(firstDay\)/);
  assert.match(body,/input\.max=Number\.isFinite\(lastDay\)\?String\(lastDay\):''/);
});

test('move confirmation refuses a second submit while first mutation is pending',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationMoveDay(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/if\(!draft\|\|!input\|\|!error\|\|button&&button\.disabled\)return false/);
  assert.match(body,/if\(button\)button\.disabled=true/);
});

test('central house directory edits route through one in-app form and central writer',()=>{
  const start=ui.indexOf('function canonicalHouseDirectoryDialog(');
  const end=ui.indexOf('function createHouseTemplate(',start);
  const editor=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(editor,/CanonicalConferenceHouses\.mutate\(operation,payload\)/);
  assert.match(editor,/Number\.isSafeInteger\(Number\(base\)\+Number\(extra\)\)/);
  assert.match(editor,/kind!=='room'&&!values\.name/);
  assert.match(editor,/cancelButton\.onclick=close/);
  assert.doesNotMatch(editor,/prompt\s*\(/);
  for(const fn of ['createHouseTemplate','addCanonicalHouseFloor','addCanonicalHouseRoom','editCanonicalHouseFloor','editCanonicalHouseRoom']){
    const pos=ui.indexOf('function '+fn+'(');
    const next=ui.indexOf('\nfunction ',pos+10);
    assert.ok(pos>=0&&next>pos,fn);
    assert.match(ui.slice(pos,next),/canonicalHouseDirectoryDialog\(/,fn);
  }
});

test('retired conference-scoped structure writers are absent from the active frontend',()=>{
  for(const name of ['canonicalAccommodationStructure','createCanonicalAccommodationHouse','editCanonicalAccommodationHouse','deleteCanonicalAccommodationHouse','createCanonicalAccommodationFloor','editCanonicalAccommodationFloor','deleteCanonicalAccommodationFloor','createCanonicalAccommodationRoom','editCanonicalAccommodationRoom','toggleCanonicalAccommodationRoom','deleteCanonicalAccommodationRoom']){
    assert.doesNotMatch(ui,new RegExp('function\\s+'+name+'\\s*\\('),name);
  }
  assert.match(ui,/function editCanonicalHouseRoom\(/);
});

test('canonical accommodation key summary counts only holders present on operational day',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/var deliveredKeys=rooms\.filter/);
  assert.match(body,/canonicalAccommodationActiveKeyHolder\(room,operationalDay\)/);
  const helperStart=ui.indexOf('function canonicalAccommodationActiveKeyHolder(');
  const helperEnd=ui.indexOf('\nfunction ',helperStart+1);
  const helper=ui.slice(helperStart,helperEnd);
  assert.match(helper,/getCanonicalAccommodationOccupanciesOnDay\(room,day\)/);
  assert.match(helper,/String\(item\.occupancyId\)===String\(room\.keyHolderOccupancyId\)/);
});

test('key filters, room detail and guest badge use the same active-day holder',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.match(body,/filter==='key-delivered'&&!canonicalAccommodationActiveKeyHolder\(room,operationalDay\)/);
  assert.match(body,/filter==='key-not-delivered'&&canonicalAccommodationActiveKeyHolder\(room,operationalDay\)/);
  assert.match(body,/var activeKeyHolder=canonicalAccommodationActiveKeyHolder\(room,operationalDay\)/);
  assert.match(body,/renderCanonicalAccommodationCompactOccupants\(roomOccupancies,activeKeyHolder,canManage,/);
  assert.match(body,/room-icon-key'\+\(activeKeyHolder\?' is-delivered':''\)/);
});

test('key handover checks conference, room revision, permission and current occupant at selection time',()=>{
  const start=ui.indexOf('function setCanonicalAccommodationRoomKey(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/String\(selectedConference\.id\)!==conferenceId/);
  assert.match(body,/String\(latestRoom\.roomAssignmentRevision\)!==String\(room\.roomAssignmentRevision\)/);
  assert.match(body,/currentConferenceSectionCapability\('accommodationManage'\)/);
  assert.match(body,/getCanonicalAccommodationOccupanciesOnDay\(latestRoom,getConferenceOperationalDay\(selectedConference\)\)/);
  assert.match(body,/String\(item\.occupancyId\)===String\(holder\.occupancyId\)/);
  assert.match(body,/setConferenceAccommodationRoomKey\(selectedConference\.id,latestRoom\.roomId,latestRoom\.roomAssignmentRevision/);
});
test('key handover can be cleared even when the room has no active occupants',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.match(body,/canManage&&\(roomOccupancies\.length\|\|room\.keyHolderOccupancyId\)/);
});

test('key handover rejects stale conference hydration generation',()=>{
  const start=ui.indexOf('function setCanonicalAccommodationRoomKey(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/generation=conferenceTabHydrationGeneration/);
  assert.match(body,/generation!==conferenceTabHydrationGeneration/);
  assert.ok(body.indexOf('generation!==conferenceTabHydrationGeneration')<body.indexOf('setConferenceAccommodationRoomKey('));
});

test('key handover rejects a change to the conference operational day',()=>{
  const start=ui.indexOf('function setCanonicalAccommodationRoomKey(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/day=getConferenceOperationalDay\(current\)/);
  assert.match(body,/String\(getConferenceOperationalDay\(selectedConference\)\)!==String\(day\)/);
  assert.ok(body.indexOf('String(getConferenceOperationalDay(selectedConference))!==String(day)')<body.indexOf('setConferenceAccommodationRoomKey('));
});

test('canonical accommodation searches house floor room notes and guest identity',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/roomSearchLocations\[String\(room\.roomId\)\]/);
  assert.match(body,/house:house\.name\|\|''/);
  assert.match(body,/floor:floor\.name\|\|''/);
  assert.match(body,/location\.house\|\|''/);
  assert.match(body,/location\.floor\|\|''/);
  assert.match(body,/room\.notes\|\|''/);
  assert.match(body,/person\.fullName\|\|''/);
});
test('canonical accommodation hides nonmatching house groups without mutating data',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.match(body,/var visibleFloors=/);
  assert.match(body,/matchingRooms\.indexOf\(room\)>=0/);
  assert.match(body,/if\(!visibleFloors\.length&&!closedRooms\.length\)return/);
});

test('canonical search preserves text caret and selection after filtering rerender',()=>{
  const start=ui.indexOf('function updateAccommodationSearch(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/previousInput\.selectionStart/);
  assert.match(body,/previousInput\.selectionEnd/);
  assert.match(body,/previousInput\.selectionDirection/);
  assert.match(body,/renderAccommodation\(\)/);
  assert.match(body,/input\.setSelectionRange\(Math\.min\(selectionStart,length\),Math\.min\(selectionEnd,length\),selectionDirection\)/);
});

test('canonical guest cards tolerate missing person details',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.match(body,/renderCanonicalAccommodationCompactOccupants\(roomOccupancies,activeKeyHolder,canManage,/);
  const compact=ui.slice(ui.indexOf('function renderCanonicalAccommodationCompactOccupants('),ui.indexOf('function openCanonicalAccommodationRoomDetails('));
  assert.match(compact,/occupancy\.person\|\|\{\}/);
  assert.match(compact,/person\.fullName\|\|'نزيل بدون اسم'/);
});
test('available-room filter excludes zero-capacity rooms',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction ',start+1);
  const body=ui.slice(start,end);
  assert.match(body,/filter==='available'&&\(room\.isClosed\|\|Number\(room\.baseCapacity\|\|0\)\+Number\(room\.extraBedCapacity\|\|0\)<=0/);
});

test('room save action has one canonical owner and no inline legacy fallback',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html,/id="roomModalSaveButton"/);
  assert.doesNotMatch(html,/id="roomModalSaveButton"[^>]*onclick=/);
  const canonical=ui.slice(ui.indexOf('function openCanonicalAccommodationRoomDetails('),ui.indexOf('\nfunction saveCanonicalAccommodationRoomData('));
  assert.match(canonical,/saveButton\.onclick=saveCanonicalAccommodationRoomData/);
  assert.doesNotMatch(ui,/function openRoomEditor\(|function saveRoomData\(|onclick=saveRoomData/);
  const teardown=ui.slice(ui.indexOf('function resetCanonicalAccommodationRoomDetails('),ui.indexOf('\nfunction openCanonicalAccommodationRoomDetails('));
  assert.match(teardown,/saveButton\.onclick=null/);
  assert.doesNotMatch(teardown,/saveButton\.onclick=saveRoomData/);
});

test('failed central room save restores action without closing the editor',()=>{
  const start=ui.indexOf('function saveCanonicalAccommodationRoomData(');
  const end=ui.indexOf('\nfunction renderCanonicalAccommodation(',start);
  const save=ui.slice(start,end);
  assert.match(save,/ge\('roomModalSaveButton'\)\.disabled=true/);
  assert.match(save,/\},function\(error\)\{/);
  assert.match(save,/ge\('roomModalSaveButton'\)\.disabled=false/);
  assert.match(save,/showToast\('تعذر حفظ بيانات الغرفة/);
  const rejection=save.slice(save.indexOf('},function(error){'));
  assert.doesNotMatch(rejection,/closeRM\(/);
});

test('canonical room save rejects duplicate clicks and new editor starts enabled',()=>{
  const save=ui.slice(ui.indexOf('function saveCanonicalAccommodationRoomData('),ui.indexOf('\nfunction renderCanonicalAccommodation('));
  assert.match(save,/if\(ge\('roomModalSaveButton'\)\.disabled\)return false/);
  assert.ok(save.indexOf("if(ge('roomModalSaveButton').disabled)return false")<save.indexOf('submitCanonicalAccommodationRoomDraft('));
  const open=ui.slice(ui.indexOf('function openCanonicalAccommodationRoomDetails('),ui.indexOf('\nfunction saveCanonicalAccommodationRoomData('));
  assert.match(open,/saveButton\.disabled=false/);
});

test('closing the canonical room editor does not strand its save button disabled',()=>{
  const reset=ui.slice(ui.indexOf('function resetCanonicalAccommodationRoomDetails('),ui.indexOf('\nfunction openCanonicalAccommodationRoomDetails('));
  assert.match(reset,/saveButton\.onclick=null;saveButton\.disabled=false/);
  assert.doesNotMatch(ui,/function openRoomEditor\(|function saveRoomData\(/);
});

test('central guest removal stages an incomplete person projection without a parallel write',()=>{
  const start=ui.indexOf('function removeCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction setCanonicalAccommodationArrival(',start);
  const remove=ui.slice(start,end);
  assert.match(remove,/!draft\|\|!current\|\|!modal/);
  assert.match(remove,/occupancy\.person&&occupancy\.person\.fullName/);
  assert.match(remove,/stageCanonicalAccommodationRoomRemoval/);
  assert.doesNotMatch(remove,/removeConferenceAccommodation\(current\.id/);
  assert.doesNotMatch(remove,/saveRoomData|current\.houses\s*=|requireLocalOnlyAccommodationMutation/);
});

test('assignment validates conference scope before reading central participations',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationAssignment(');
  const end=ui.indexOf('\nfunction editCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  const guard=body.indexOf("if(!current||String(current.id)!==draft.conferenceId");
  const read=body.indexOf('getConferenceParticipationState(current.id)');
  assert.ok(guard>=0&&read>guard,'conference must be validated before participation lookup');
  assert.equal(body.split("if(!current||String(current.id)!==draft.conferenceId").length-1,1);
});

test('assignment failure restores confirm control and cannot close a newer assignment dialog',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationAssignment(');
  const end=ui.indexOf('\nfunction editCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.match(body,/canonicalAccommodationAssignmentDraft===draft\)closeCanonicalAccommodationAssignmentDialog\(\)/);
  assert.match(body,/\},function\(\)\{/);
  assert.equal((body.match(/button\.disabled=false/g)||[]).length>=3,true);
  assert.match(body,/if\(canonicalAccommodationAssignmentDraft===draft\)\{button\.disabled=false;error\.textContent=/);
});

test('stale room move completion cannot close or re-enable a newer move dialog',()=>{
  const start=ui.indexOf('function openCanonicalAccommodationMoveDayDialog(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.match(body,/if\(confirmButton\)confirmButton\.disabled=false/);
  assert.match(body,/if\(saved\)\{if\(canonicalAccommodationMoveDraft===draft\)closeCanonicalAccommodationMoveDayDialog\(\)/);
  assert.match(body,/if\(canonicalAccommodationMoveDraft===draft\)\{if\(button\)button\.disabled=false/);
});

test('arrival uses the per-occupancy guard while removal remains in the room draft',()=>{
  const start=ui.indexOf('var canonicalAccommodationOccupancyFlights=');
  const end=ui.indexOf('\nfunction setCanonicalAccommodationRoomKey(',start);
  const body=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/if\(canonicalAccommodationOccupancyFlights\[key\]\)return false/);
  assert.match(body,/canonicalAccommodationOccupancyFlights\[key\]=flight/);
  assert.match(body,/delete canonicalAccommodationOccupancyFlights\[key\]/);
  assert.match(body,/stageCanonicalAccommodationRoomRemoval/);
  assert.match(body,/setConferenceAccommodationArrival\(current\.id,occupancy\.occupancyId,occupancy\.revision,arrived===true\)/);
  assert.equal((body.match(/runCanonicalAccommodationOccupancyMutation\(current\.id,occupancy\.occupancyId,function\(\)/g)||[]).length,1);
});

test('room transfers share the occupancy guard with removal and arrival',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationMoveDay(');
  const end=ui.indexOf('\nfunction removeCanonicalAccommodation(',start);
  const transfer=ui.slice(start,end);
  assert.match(transfer,/canonicalAccommodationOccupancyFlights\[String\(conference\.id\)\+':'\+String\(draft\.occupancyId\)\]/);
  assert.match(transfer,/runCanonicalAccommodationOccupancyMutation\(conference\.id,draft\.occupancyId,function\(\)/);
  assert.match(transfer,/moveConferenceAccommodation\(conference\.id/);
  assert.match(transfer,/توجد عملية أخرى قيد التنفيذ لهذا النزيل/);
});

test('occupancy edits and replacements share the removal arrival transfer guard',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationAssignment(');
  const end=ui.indexOf('\nfunction editCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  assert.match(body,/draft\.mode==='edit'&&canonicalAccommodationOccupancyFlights\[String\(current\.id\)\+':'\+String\(draft\.occupancyId\)\]/);
  assert.match(body,/runCanonicalAccommodationOccupancyMutation\(current\.id,draft\.occupancyId,executeAssignmentMutation\)/);
  assert.match(body,/replaceConferenceAccommodation\(current\.id/);
  assert.match(body,/moveConferenceAccommodation\(current\.id,payload\)/);
  assert.match(body,/:Promise.resolve\(\).then\(executeAssignmentMutation\)/);
});

test('edit and replacement service calls start only after acquiring occupancy guard',()=>{
  const start=ui.indexOf('function confirmCanonicalAccommodationAssignment(');
  const end=ui.indexOf('\nfunction editCanonicalAccommodation(',start);
  const body=ui.slice(start,end);
  const factory=body.indexOf('function executeAssignmentMutation(){');
  const service=body.indexOf('replaceConferenceAccommodation(current.id');
  const guarded=body.indexOf('runCanonicalAccommodationOccupancyMutation(current.id,draft.occupancyId,executeAssignmentMutation)');
  assert.ok(factory>=0&&service>factory&&guarded>service);
  assert.match(body,/var saved=draft\.mode==='edit'/);
  assert.match(body,/:Promise\.resolve\(\)\.then\(executeAssignmentMutation\)/);
  assert.doesNotMatch(body,/canonicalAccommodationMutation\(mutation[^\n]*function/);
});

test('stale assignment and room save completions do not mutate a newer editor',()=>{
  const assignment=ui.slice(ui.indexOf('function confirmCanonicalAccommodationAssignment('),ui.indexOf('\nfunction editCanonicalAccommodation('));
  assert.equal((assignment.match(/if\(canonicalAccommodationAssignmentDraft===draft\)\{button\.disabled=false;error\.textContent=/g)||[]).length,2);
  const room=ui.slice(ui.indexOf('function saveCanonicalAccommodationRoomData('),ui.indexOf('\nfunction ',ui.indexOf('function saveCanonicalAccommodationRoomData(')+10));
  assert.match(room,/Promise\.resolve\(\)\.then\(function\(\)\{/);
  assert.equal((room.match(/if\(canonicalAccommodationRoomEditorDraft===draft\)/g)||[]).length,2);
  assert.match(room,/if\(result\)closeRM\(\)/);
});

test('linked conferences reject legacy accommodation writes before local mutation authorization',()=>{
  const begin=ui.indexOf('function requireLocalOnlyAccommodationMutation(){');
  const end=ui.indexOf('\nfunction ',begin+10);
  assert.ok(begin>=0&&end>begin,'legacy write guard must remain independently testable');
  const guard=ui.slice(begin,end);
  let localAuthorizationCalls=0;
  const context={
    getCurrentConference:()=>({id:'linked-conference'}),
    getCanonicalConferenceCoreLink:()=>({remoteConferenceId:'linked-conference'}),
    requireAccommodationMutation:()=>{localAuthorizationCalls++;return true;}
  };
  vm.runInNewContext(guard,context);
  assert.throws(()=>context.requireLocalOnlyAccommodationMutation(),/LINKED_CONFERENCE_LEGACY_ACCOMMODATION_FORBIDDEN/);
  assert.equal(localAuthorizationCalls,0,'linked conference must never enter the legacy mutation path');
  context.getCanonicalConferenceCoreLink=()=>null;
  assert.equal(context.requireLocalOnlyAccommodationMutation(),true);
  assert.equal(localAuthorizationCalls,1,'local-only compatibility path must still delegate to its original authorization');
});


test('retired local accommodation mutation entry points do not return',()=>{
  const retired=[
    'setAccommodationPersonArrival',
    'setAccommodationRoomKeyHolder',
    'removeConferenceHouseFromAccommodation',
    'clearConferenceRoom',
    'toggleConferenceRoomClosed',
    'deleteConferenceRoom',
    'applyConferenceHouseTemplate',
    'partialTransferGuest'
  ];
  for(const name of retired){
    assert.doesNotMatch(ui,new RegExp('\\bfunction\\s+'+name+'\\s*\\('),name);
  }
  assert.match(ui,/function requireLocalOnlyAccommodationMutation\(\)/);
  assert.match(ui,/LINKED_CONFERENCE_LEGACY_ACCOMMODATION_FORBIDDEN/);
  assert.match(ui,/function renderCanonicalAccommodation\(/);
});

test('local room key reconciliation remains connected to persistence',()=>{
  const state=fs.readFileSync(path.join(root,'state.js'),'utf8');
  assert.match(ui,/function reconcileAccommodationRoomKeyHolders\(conference\)/);
  assert.match(state,/function save\(options\)[\s\S]*?reconcileAccommodationRoomKeyHolders\(getCurrentConference\(\)\)/);
});

test('retired local house modal cannot reappear beside the canonical house directory',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  for(const name of ['openHouseModal','closeHouseModal','saveHouse','deleteHouse']){
    assert.doesNotMatch(ui,new RegExp('\\bfunction\\s+'+name+'\\s*\\('),name);
  }
  assert.doesNotMatch(html,/id="houseModal"|id="house_name"|id="delHouseBtn"/);
  assert.match(ui,/function canonicalHouseDirectoryDialog\(/);
  assert.match(ui,/function deleteCanonicalHouse\(/);
  assert.match(ui,/function renderCanonicalAccommodation\(/);
});

test('canonical accommodation renderer never dispatches to local room draft writer',()=>{
  const start=ui.indexOf('function renderCanonicalAccommodation(');
  const end=ui.indexOf('\nfunction renderAccommodation()',start);
  assert.ok(start>=0&&end>start,'canonical accommodation renderer must be identifiable');
  const canonical=ui.slice(start,end);
  assert.doesNotMatch(canonical,/\bopenRoomEditor\s*\(|\bsaveRoomData\s*\(|\brenderRoomEditorFromDraft\s*\(/);
  const entry=ui.slice(ui.indexOf('function renderAccommodation()'),ui.indexOf('\nfunction ',ui.indexOf('function renderAccommodation()')+10));
  assert.match(entry,/renderCanonicalAccommodation\(canonicalAccommodationState\(\)\)/);
  assert.doesNotMatch(entry,/\bopenRoomEditor\s*\(|\brenderRoomEditorFromDraft\s*\(/);
  for(const name of ['openRoomEditor','saveRoomData','renderRoomEditorFromDraft','applyEditorFormToDraftRoom','openMoveGuestDialog','openMoveRoomDialog','pickTargetRoomPrompt']){
    assert.doesNotMatch(ui,new RegExp('function\\s+'+name+'\\s*\\('),name);
  }
});

test('canonical room removal is staged until the same family draft save',()=>{
  const remove=ui.slice(ui.indexOf('function removeCanonicalAccommodation('),ui.indexOf('\nfunction ',ui.indexOf('function removeCanonicalAccommodation(')+10));
  assert.match(remove,/stageCanonicalAccommodationRoomRemoval/);
  assert.doesNotMatch(remove,/removeConferenceAccommodation\(|closeRM\(/);
  const stage=ui.slice(ui.indexOf('function stageCanonicalAccommodationRoomRemoval('),ui.indexOf('\nfunction ',ui.indexOf('function stageCanonicalAccommodationRoomRemoval(')+10));
  assert.match(stage,/stay\.removed=true/);
  assert.match(stage,/canonicalAccommodationRoomEmptySlotHtml/);
  assert.match(stage,/updateCanonicalAccommodationRoomDraftSummary/);
  const occupant=ui.slice(ui.indexOf('function renderCanonicalAccommodationDetailOccupant('),ui.indexOf('\nfunction ',ui.indexOf('function renderCanonicalAccommodationDetailOccupant(')+10));
  assert.doesNotMatch(occupant,/closeRM\(\);removeCanonicalAccommodation/);
  const submit=ui.slice(ui.indexOf('function submitCanonicalAccommodationRoomDraft('),ui.indexOf('\nfunction ',ui.indexOf('function submitCanonicalAccommodationRoomDraft(')+10));
  assert.match(submit,/operation:'remove'/);
  assert.match(submit,/saveConferenceFamilyAccommodationDraft/);
  const save=ui.slice(ui.indexOf('function saveCanonicalAccommodationRoomData('),ui.indexOf('\nfunction ',ui.indexOf('function saveCanonicalAccommodationRoomData(')+10));
  assert.match(save,/if\(original\.removed\)\{removals\.push/);
  assert.match(save,/replacements,removals\)/);
  assert.match(save,/!removals\.length/);
});
