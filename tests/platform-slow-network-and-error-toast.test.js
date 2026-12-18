const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
const utils=fs.readFileSync('utils.js','utf8'),dev=fs.readFileSync('js/supabase/device-session.js','utf8');
test('error toasts stay long enough to read and can be dismissed by tapping',()=>{
  assert.match(utils,/failed \? 9000 : 2500/);
  assert.match(utils,/t\.onclick = function/);
  assert.match(utils,/clearTimeout\(toastHideTimer\)/);
});
test('a slow or failed network call is not reported as a denied device session',()=>{
  assert.match(dev,/DEVICE_SESSION_TEMPORARILY_UNAVAILABLE/);
  assert.match(dev,/body\.action==='verify'\|\|body\.action==='begin'/);
});
