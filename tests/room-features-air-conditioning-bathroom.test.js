const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const root=__dirname+'/../',script=fs.readFileSync(root+'script.js','utf8'),integ=fs.readFileSync(root+'js/platform-integration.js','utf8');
const migration=fs.readFileSync(root+'supabase/migrations/20261210210000_room_air_conditioning_and_bathroom_attributes.sql','utf8');
test('room features: air conditioning flag and bathroom type flow from directory to the accommodation card',()=>{
  assert.match(migration,/has_air_conditioning boolean not null default true/);
  assert.match(migration,/bathroom_type in \('internal','external'\)/);
  assert.match(migration,/ROOM_HAS_NO_AIR_CONDITIONING/);
  assert.match(integ,/hasAirConditioning:value\.hasAirConditioning!==false/);
  assert.match(script,/hasAirConditioning:values\.hasAirConditioning===true,bathroomType:values\.bathroomType/);
  assert.match(script,/room\.hasAirConditioning!==false\?'<button type="button" class="room-action room-action-ac/);
  assert.match(script,/host\.hidden=room\.hasAirConditioning===false/);
});
