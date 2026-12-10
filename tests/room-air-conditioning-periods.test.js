'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const script=fs.readFileSync('script.js','utf8');
const integration=fs.readFileSync('js/platform-integration.js','utf8');
const migration=fs.readFileSync('supabase/migrations/20261210200000_room_air_conditioning_periods.sql','utf8');
function extract(name){
  const start=script.indexOf('function '+name+'(');
  assert.notEqual(start,-1,name+' must exist');
  let depth=0,i=script.indexOf('{',start),quote='',escape=false;
  for(;i<script.length;i++){
    const ch=script[i];
    if(quote){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch===quote)quote='';continue;}
    if(ch==='\''||ch==='"'||ch==='`'){quote=ch;continue;}
    if(ch==='{')depth++;else if(ch==='}'&&--depth===0)return script.slice(start,i+1);
  }
  throw new Error('unterminated '+name);
}
function runtime(days){
  const context={getDays:()=>days};
  vm.runInNewContext(['canonicalRoomAcPeriods','canonicalRoomAcOpenPeriod','canonicalRoomAcActiveOnDay','canonicalRoomAcValidatePeriods'].map(extract).join('\n'),context);
  return context;
}
test('room air conditioning periods: open period runs to the end, validation rejects overlaps and out-of-range days',()=>{
  const c=runtime(10);
  const room={acPeriods:[{startDay:2,endDay:3},{startDay:6,endDay:null}]};
  assert.equal(c.canonicalRoomAcActiveOnDay(room,1),false);
  assert.equal(c.canonicalRoomAcActiveOnDay(room,3),true);
  assert.equal(c.canonicalRoomAcActiveOnDay(room,4),false,'a day between two periods is off');
  assert.equal(c.canonicalRoomAcActiveOnDay(room,10),true,'an open period runs to the end of the conference');
  assert.equal(c.canonicalRoomAcOpenPeriod(room).startDay,6);
  assert.equal(c.canonicalRoomAcValidatePeriods(room.acPeriods),'');
  assert.notEqual(c.canonicalRoomAcValidatePeriods([{startDay:2,endDay:5},{startDay:5,endDay:6}]),'');
  assert.notEqual(c.canonicalRoomAcValidatePeriods([{startDay:2,endDay:null},{startDay:5,endDay:null}]),'');
  assert.notEqual(c.canonicalRoomAcValidatePeriods([{startDay:11,endDay:null}]),'');
  assert.notEqual(c.canonicalRoomAcValidatePeriods([{startDay:4,endDay:3}]),'');
});
test('room air conditioning is wired end to end through the accommodation operations, never through pricing settings',()=>{
  assert.match(integration,/'set_room_air_conditioning'/);
  assert.match(integration,/setConferenceAccommodationRoomAirConditioning:setConferenceAccommodationRoomAirConditioning/);
  assert.match(integration,/acPeriods:\(Array\.isArray\(value\.acPeriods\)/);
  assert.match(script,/openCanonicalAccommodationRoomAc\(/);
  assert.match(script,/renderCanonicalAccommodationRoomAcSection\(room,canManage\)/);
  assert.match(script,/currentConferenceSectionCapability\('accommodationManage'\)/);
  assert.match(migration,/'conference\.accommodation\.manage'/,'accommodation managers switch it, no separate air conditioning permission needed');
  assert.match(migration,/p_operation not in\(''set_arrival'',''set_room_key'',''add_guardian_child'',''set_room_air_conditioning''\)/);
  assert.match(migration,/ACCOMMODATION_AC_PERIODS_INVALID/);
});
