const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const script=fs.readFileSync('script.js','utf8');
const start=script.indexOf('function addCanonicalAccommodationChildFromRoom('),body=script.slice(start,script.indexOf('\nfunction ',start+10));
test('existing-child mode offers only guardians that have an unaccommodated registered child',()=>{
  assert.match(body,/existingMode\?options\.filter\(function\(item\)\{return guardianChildren\(item\)\.length>0;\}\):options/);
});
test('the guardian decides the child list, not the other way round',()=>{
  assert.match(body,/function renderExistingChildOptions\(\)\{[^}]*guardianChildren\(\{participationId:select\.value\}\)/);
  assert.match(body,/select\.addEventListener\('change',function\(\)\{if\(sourceMode\(\)==='existing'\)renderExistingChildOptions\(\);\}\)/);
  assert.doesNotMatch(body,/existingChild\.addEventListener\('change',syncSource\)/);
  assert.ok(body.indexOf('name="guardian"')<body.indexOf('name="existingChild"'),'guardian field comes first');
});
test('existing-child option is disabled when the room guardians have no unaccommodated children',()=>{
  assert.match(body,/existingChildren\.length\?' checked':' disabled'/);
});
test('new-child mode keeps listing the eligible guardians',()=>{
  assert.match(body,/return bed==='shared'\?String\(item\.roomId\|\|roomId\)===target&&\(samePeriod\|\|sourceMode\(\)==='existing'\):covers;/);
});
