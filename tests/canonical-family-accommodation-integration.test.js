'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

const integrationSource=fs.readFileSync('js/platform-integration.js','utf8');
const scriptSource=fs.readFileSync('script.js','utf8');

function functionSource(source,name,nextName){
  const start=source.indexOf('function '+name+'(');
  const end=source.indexOf('\n  function '+nextName+'(',start);
  assert.ok(start>=0&&end>start,name);
  return source.slice(start,end);
}
function topFunction(source,name){
  const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+10);
  assert.ok(start>=0&&end>start,name);return source.slice(start,end);
}

test('the room owns one persistent family action while guardian selection only updates its draft status',()=>{
  const dom=new JSDOM('<div class="canonical-room-family-draft-actions"><button>+ إضافة طفل</button><span id="canonicalRoomFamilyDraftStatus"></span></div><div data-canonical-slot="base_0"><input id="canonicalRoomSlotSearch_base_0"><input id="canonicalRoomSlotParticipation_base_0"><div id="canonicalRoomSlotCandidates_base_0" class="is-open"></div></div>');
  const slot={slotKey:'base_0',available:[{participationId:'guardian-1',person:{fullName:'ولي الأمر'}}]},context={
    document:dom.window.document,canonicalAccommodationRoomEditorDraft:{roomId:'room-103'},
    getCanonicalAccommodationRoomSlotDraft:()=>slot,ge:id=>dom.window.document.getElementById(id),
    String
  };
  vm.runInNewContext(topFunction(scriptSource,'refreshCanonicalAccommodationRoomSlotRows')+'\n'+topFunction(scriptSource,'renderCanonicalAccommodationRoomSlotGuardianActions')+'\n'+topFunction(scriptSource,'selectCanonicalAccommodationRoomSlotParticipation')+';this.select=selectCanonicalAccommodationRoomSlotParticipation;',context);
  assert.equal(context.select('base_0','guardian-1'),true);
  assert.equal(dom.window.document.querySelectorAll('.canonical-room-family-draft-actions button').length,1);
  assert.match(dom.window.document.getElementById('canonicalRoomFamilyDraftStatus').textContent,/تم اختيار ولي الأمر/);
  assert.equal(dom.window.document.querySelectorAll('.canonical-room-draft-guardian-actions').length,0);
});

test('the canonical child editor offers existing and new children and keeps shared-bed guardian validation',()=>{
  const body=scriptSource.slice(scriptSource.indexOf('function addCanonicalAccommodationChildFromRoom('),scriptSource.indexOf('\nfunction removeCanonicalAccommodationChildDraft('));
  assert.match(body,/name="source" value="existing"/);
  assert.match(body,/name="source" value="new"/);
  assert.match(body,/bed==='shared'\?String\(item\.roomId\|\|roomId\)===target&&\(samePeriod\|\|sourceMode\(\)==='existing'\):covers/);
  assert.match(body,/candidateRoom\.occupancies\|\|\[\]/);
  assert.doesNotMatch(body,/الغرفة المختارة لا تحتوي على سرير إضافي/);
  assert.match(body,/سرير إضافي تلقائي/);
  assert.match(body,/يمكن أن يكون ولي الأمر مقيمًا في غرفة أخرى/);
  assert.match(body,/editor\.children\.push\(child\)/);
  assert.equal((scriptSource.match(/textContent='\+ إضافة طفل'/g)||[]).length,1);
});

test('PlatformIntegration exports the canonical family draft function from the frozen API',()=>{
  const exportStart=integrationSource.indexOf('global.PlatformIntegration=Object.freeze({');
  const exported=integrationSource.slice(exportStart,integrationSource.indexOf('\n})(window);',exportStart));
  assert.match(exported,/saveConferenceFamilyAccommodationDraft:saveConferenceFamilyAccommodationDraft/);
  assert.equal((integrationSource.match(/global\.PlatformIntegration=Object\.freeze/g)||[]).length,1);
});

test('family integration locks source and target rooms in stable order and sends one protected request',async()=>{
  const calls=[],released=[];
  const context={
    accommodationRecord:()=>({remoteConferenceId:'conference-1'}),copy:value=>JSON.parse(JSON.stringify(value)),
    getOwnedResourceLease:()=>null,
    getResourceLease:()=>Promise.resolve(null),
    acquireResourceLease:(domain,type,roomId)=>{calls.push(['lease',roomId]);return Promise.resolve({owned:true,leaseToken:'token-'+roomId});},
    releaseResourceLease:(domain,type,roomId)=>{released.push(roomId);return Promise.resolve({status:'released'});},
    platformServices:()=>({invokeProtected:(domain,operation,args)=>{calls.push(['invoke',operation,args]);return Promise.resolve({status:'success'});}}),
    hydrateConferenceAccommodation:()=>Promise.resolve(),hydrateConferenceParticipations:()=>Promise.resolve(),
    operationId:()=>{throw new Error('operationId must be supplied');},awaitLeaseRelease:()=>Promise.resolve(),deferLeaseReleases:(ids,run)=>{context.pendingRelease=Promise.resolve().then(run);return context.pendingRelease;},Promise,Array,Set,String,JSON
  };
  vm.runInNewContext(functionSource(integrationSource,'saveConferenceFamilyAccommodationDraft','conferenceAccommodationState')+';this.save=saveConferenceFamilyAccommodationDraft;',context);
  await context.save('local',{operationId:'op-1',roomDraft:null,stays:[{operation:'move',sourceRoomId:'room-b',targetRoomId:'room-a',occupancyId:'stay-1',expectedRevision:7}]});
  assert.deepEqual(calls.slice(0,2).map(item=>item[1]),['room-a','room-b']);
  const invoke=calls.find(item=>item[0]==='invoke');
  assert.equal(invoke[1],'save_conference_family_accommodation_draft');
  assert.equal(invoke[2].p_operation_id,'op-1');
  assert.deepEqual(Array.from(invoke[2].p_payload.roomLeaseTokens,token=>token.roomId),['room-a','room-b']);
  await context.pendingRelease;
  assert.deepEqual(released,['room-a','room-b']);
});

test('room editor sends assignments updates replacements and staged children in one family draft',async()=>{
  const submitted=[];
  const context={
    window:{PlatformIntegration:{saveConferenceFamilyAccommodationDraft:(id,draft)=>{submitted.push({id,draft});return Promise.resolve({status:'success'});}}},
    Date,console,Promise,Object
  };
  const start=scriptSource.indexOf('function submitCanonicalAccommodationRoomDraft(');
  const end=scriptSource.indexOf('\nfunction saveCanonicalAccommodationRoomData(',start);
  vm.runInNewContext(scriptSource.slice(start,end)+';this.submit=submitCanonicalAccommodationRoomDraft;',context);
  const children=[{draftId:'child-1',guardianParticipationId:'guardian-1',participationId:null,personId:null,fullName:'طفل',targetRoomId:'room-2',arrivalDay:1,leaveDay:3,bedType:'base'}];
  await context.submit({id:'conference-1'},{operationId:'op-1',roomId:'room-1',revision:3,assignmentRevision:4,children},null,
    [{participationId:'p1',arrivalDay:1,leaveDay:3,bedType:'base',extraBedPersonType:null}],
    [{occupancyId:'o1',expectedRevision:8,arrivalDay:2,leaveDay:4,bedType:'extra',extraBedPersonType:'child'}],
    [{occupancyId:'o2',expectedRevision:9,participationId:'p2',effectiveDay:2,bedType:'base',extraBedPersonType:null}],
    [{occupancyId:'o3',expectedRevision:10}]);
  assert.equal(submitted.length,1);
  assert.deepEqual(Array.from(submitted[0].draft.stays,stay=>stay.operation),['remove','move','replace','assign']);
  assert.equal(submitted[0].draft.stays[1].expectedRevision,8);
  assert.equal(submitted[0].draft.stays[1].sourceRoomId,'room-1');
  assert.equal(submitted[0].draft.stays[1].targetRoomId,'room-1');
  assert.deepEqual(submitted[0].draft.children,children);
});

test('family migration validates room revisions even without a structure change',()=>{
  const migration=fs.readFileSync('supabase/migrations/20261028080942_canonical_family_accommodation_lifecycle_cutover.sql','utf8');
  assert.match(migration,/draft_assignment\.revision<>\(room_draft->>'expectedAssignmentRevision'\)::bigint/);
  assert.match(migration,/draft_room\.revision<>\(room_draft->>'expectedRevision'\)::bigint/);
  assert.match(migration,/require_conference_family_accommodation_leases/);
  assert.match(migration,/conference\.accommodation\.family_draft_saved/);
});

test('new guardian and children remain staged until the single family draft save',()=>{
  assert.match(scriptSource,/function stageCanonicalAccommodationRoomGuardian\(/);
  assert.match(scriptSource,/draft\.guardian=\{draftId:draftId,participationId:null,personId:person\.personId\|\|null/);
  assert.match(scriptSource,/guardianDraftId:slot\.guardianDraftId\|\|null/);
  assert.match(scriptSource,/guardian:draft\.guardian\|\|null,children:draft\.children\|\|\[\]/);
  const migration=fs.readFileSync('supabase/migrations/20261028080942_canonical_family_accommodation_lifecycle_cutover.sql','utf8');
  assert.match(migration,/FAMILY_GUARDIAN_DRAFT_ASSIGNMENT_INVALID/);
  assert.match(migration,/insert into platform\.people\(full_name,phone,church,gender,date_of_birth/);
});

test('the unified room editor projects linked children housed in another room',()=>{
  const editor=topFunction(scriptSource,'openCanonicalAccommodationRoomDetails');
  assert.match(editor,/remoteChildrenByGuardian/);
  assert.match(editor,/canonical-room-child-remote/);
  assert.match(editor,/ولي الأمر:/);
  assert.match(editor,/الغرفة الفعلية:/);
  assert.match(editor,/canonicalAccommodationGuardianParticipationId\(child\)/);
});

test('the final lifecycle migration cascades family state without unlinking children',()=>{
  const migration=fs.readFileSync('supabase/migrations/20261101213650_canonical_family_lifecycle_final_cutover.sql','utf8');
  assert.doesNotMatch(migration,/update\s+public\.conference_participations[\s\S]{0,160}guardian_participation_id\s*=\s*null/i);
  assert.match(migration,/deletedParticipationIds/);
  assert.match(migration,/changedParticipationIds/);
  assert.match(migration,/accommodation_removed/);
  assert.match(migration,/FAMILY_MOVE_SHARED_ONLY_FILTER_REMAINS/);
});

test('family structure writes use locked revisions after removal can clear the room key',()=>{
  const migration=fs.readFileSync('supabase/migrations/20261124085051_canonical_family_room_draft_transaction_order.sql','utf8');
  const start=migration.indexOf("structure_before_mutation:=");
  const end=migration.indexOf("execute definition;",start);
  assert.ok(start>=0&&end>start);
  const mutations=migration.slice(start,end);
  assert.equal((mutations.match(/select revision from public\.conference_room_assignments/g)||[]).length,2);
  assert.equal((mutations.match(/select revision from public\.conference_accommodation_rooms/g)||[]).length,2);
  assert.doesNotMatch(mutations,/expectedAssignmentRevision/);
  assert.match(migration,/when ''remove'' then 1/);
  assert.match(mutations,/baseCapacity[\s\S]*draft_room\.base_capacity/);
  assert.match(mutations,/extraBedCapacity[\s\S]*draft_assignment\.extra_bed_capacity/);
  assert.match(mutations,/stay->>''operation''=''move''/);
});

test('administrative removal is truthful and remains distinct from participation lifecycle cleanup',()=>{
  const migration=fs.readFileSync('supabase/migrations/20261124101624_administrative_accommodation_removal_contract.sql','utf8');
  const cleanup=migration.slice(migration.indexOf('create or replace function platform_private.cleanup_conference_accommodation_for_participation'),migration.indexOf('create or replace function public.remove_conference_accommodation'));
  const removal=migration.slice(migration.indexOf('create or replace function public.remove_conference_accommodation'),migration.indexOf('revoke all on function platform_private.cleanup_conference_accommodation_for_participation'));
  assert.match(cleanup,/if p_cause='accommodation_removed' then\s+delete from public\.conference_accommodation_occupancies/);
  assert.match(cleanup,/elsif item\.arrival_day>=effective_day/);
  assert.match(cleanup,/'administrativeCorrection',p_cause='accommodation_removed'/);
  assert.match(removal,/ACCOMMODATION_REMOVAL_NOT_APPLIED/);
  assert.doesNotMatch(removal,/cleanup_conference_transport_for_participation/);
});

test('participation deletion removes every occupancy while apology preserves effective-day stay history',()=>{
  const migration=fs.readFileSync('supabase/migrations/20261130073000_conference_participation_accommodation_cleanup_canonical_definition.sql','utf8');
  const bodyStart=migration.indexOf('AS $function$');
  const bodyEnd=migration.indexOf('end $function$',bodyStart);
  const cleanup=bodyStart>=0&&bodyEnd>bodyStart?migration.slice(bodyStart,bodyEnd+'end $function$'.length):'';
  assert.ok(cleanup);
  assert.match(cleanup,/if p_cause in\('accommodation_removed','participation_deleted'\) then\s+delete from public\.conference_accommodation_occupancies/);
  assert.match(cleanup,/elsif item\.arrival_day>=effective_day then/);
  assert.match(cleanup,/elsif coalesce\(item\.leave_day,conference_days\+1\)>effective_day then\s+update public\.conference_accommodation_occupancies/);
  assert.match(cleanup,/participation_apologized/);
  assert.match(migration,/CONFERENCE_PARTICIPATION_ACCOMMODATION_CLEANUP_CANONICAL_DEFINITION_FAILED/);
});
