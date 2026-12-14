const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const script=fs.readFileSync('script.js','utf8'),css=fs.readFileSync('style.css','utf8'),icons=fs.readFileSync('js/ui-icons.js','utf8');
test('accommodation floors can be dragged and the order is saved through the house directory floor position',()=>{
  assert.match(script,/function reorderAccommodationFloors\(houseId,orderedIds\)/);
  assert.match(script,/mutate\('update_floor',\{floorId:update\.floor\.floorId,expectedRevision:update\.floor\.revision,name:update\.floor\.name,position:update\.position\},\{skipRefresh:true\}\)/);
  assert.match(script,/Promise\.all\(updates\.map/);
  assert.match(script,/canReorderFloors=canManage&&!query&&filter==='all'/);
  assert.match(script,/accommodation-floor-grip/);
  assert.match(css,/\.accommodation-floor-grip\{/);
  assert.match(icons,/grip:'/);
});
