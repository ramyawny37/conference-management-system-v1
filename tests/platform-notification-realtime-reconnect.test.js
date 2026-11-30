'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const pwa=fs.readFileSync('pwa.js','utf8');
test('notification realtime reconnects after unexpected channel termination',()=>{
  assert.match(pwa,/status==='CHANNEL_ERROR'\|\|status==='TIMED_OUT'\|\|status==='CLOSED'/);
  assert.match(pwa,/schedulePlatformNotificationRealtimeReconnect\(\)/);
  assert.match(pwa,/Math\.min\(10000,1000\*Math\.pow\(2,Math\.min\(platformNotificationReconnectAttempt,3\)\)\)/);
  assert.match(pwa,/status==='SUBSCRIBED'\)\{platformNotificationReconnectAttempt=0/);
  assert.match(pwa,/window\.addEventListener\('online'/);
  assert.match(pwa,/window\.addEventListener\('platform-session-ready'/);
  assert.match(pwa,/document\.visibilityState==='visible'\)resumePlatformNotificationRealtime/);
});
test('intentional session reset cancels pending reconnect',()=>{
  assert.match(pwa,/platformNotificationRealtimeStopped=true/);
  assert.match(pwa,/clearTimeout\(platformNotificationReconnectTimer\)/);
  assert.match(pwa,/window\.addEventListener\('platform-session-reset',stopPlatformNotificationRealtime\)/);
});
