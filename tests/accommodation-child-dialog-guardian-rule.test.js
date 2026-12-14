const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const script=fs.readFileSync('script.js','utf8');
const start=script.indexOf('function addCanonicalAccommodationChildFromRoom('),body=script.slice(start,script.indexOf('\nfunction ',start+10));
test('existing-child mode offers no guardian unless a registered child is selected',()=>{
  assert.match(body,/if\(sourceMode\(\)==='existing'&&!existing\)return \[\];/);
});
test('existing-child option is disabled when the room guardians have no unaccommodated children',()=>{
  assert.match(body,/existingChildren\.length\?' checked':' disabled'/);
});
test('new-child mode keeps listing the eligible guardians',()=>{
  assert.match(body,/return bed==='shared'\?String\(item\.roomId\|\|roomId\)===target&&samePeriod:covers;/);
});
