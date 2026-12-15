const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const script=fs.readFileSync('script.js','utf8'),pwa=fs.readFileSync('pwa.js','utf8');
const stage=script.slice(script.indexOf('function stageCanonicalAccommodationRoomGuardian('),script.indexOf('function openCanonicalAccommodationRoomSlotPersonDialog('));
test('a second new guardian is refused with a clear message instead of breaking the whole room save',()=>{
  assert.match(stage,/heldElsewhere/);
  assert.match(stage,/يمكن إضافة اسم جديد واحد فقط في كل حفظ/);
  assert.ok(stage.indexOf('heldElsewhere')<stage.indexOf("crypto.randomUUID()"));
});
test('notification realtime ignores repeated close events of a channel it already handled (no removeChannel loop)',()=>{
  assert.match(pwa,/status==='CLOSED'\)\{if\(platformNotificationChannel!==channel\)return;/);
});
