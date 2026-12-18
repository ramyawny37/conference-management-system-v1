const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
const src=fs.readFileSync('script.js','utf8');
test('returning to the app or regaining the connection refreshes the open conference silently, at most every 20 seconds',()=>{
  assert.match(src,/function refreshCanonicalConferenceOnResume\(\)/);
  assert.match(src,/now-canonicalResumeRefreshAt<20000/);
  assert.match(src,/addEventListener\('visibilitychange',refreshCanonicalConferenceOnResume\)/);
  assert.match(src,/addEventListener\('pageshow',refreshCanonicalConferenceOnResume\)/);
  assert.match(src,/addEventListener\('online',refreshCanonicalConferenceOnResume\)/);
  assert.match(src,/refreshCurrentCanonicalConferenceSilently\(\);\n\}/);
});
