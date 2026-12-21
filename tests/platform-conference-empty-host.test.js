const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const css=fs.readFileSync('style.css','utf8');
const html=fs.readFileSync('index.html','utf8');
test('the empty start-screen host below the conference app does not add blank scroll',()=>{
  assert.ok(html.indexOf('id="applicationBody"')<html.indexOf('id="startupScreen"'),'the sibling selector needs applicationBody before startupScreen');
  assert.match(css,/#applicationBody:not\(\[style\*="none"\]\)~#startupScreen\.platform-conference-active\{min-height:0;padding-top:var\(--platform-space-4\)\}/);
});
