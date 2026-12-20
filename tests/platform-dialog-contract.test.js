const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
const css=fs.readFileSync('style.css','utf8'),html=fs.readFileSync('index.html','utf8');
test('every dialog uses the single dialog contract',()=>{
  const overlays=[...html.matchAll(/class="overlay[^"]*"/g)].map(m=>m[0]);
  assert.ok(overlays.length>=15);
  assert.ok(overlays.every(c=>c.includes('app-modal')));
  assert.equal((css.match(/^\.app-modal \.mhead\{/gm)||[]).length,1);
  assert.equal((css.match(/^\.mhead\{/gm)||[]).length,1);
});
test('dialog header has no hand-written colours',()=>{
  const head=css.split('\n').filter(l=>/^\.(mhead|mbody)\{|^\.app-modal /.test(l)).join('\n');
  assert.doesNotMatch(head,/#1F4E79|#2E75B6|#fbfdff|#2e75b6/i);
  assert.match(css,/\.mhead\{background:var\(--platform-dialog-header\)/);
  assert.match(fs.readFileSync('shared-design-tokens.css','utf8'),/--platform-dialog-header:linear-gradient\(135deg,#0a58d6,#2f9bff\)/);
});
test('old per-dialog and :where duplicates are gone',()=>{
  assert.doesNotMatch(css,/:where\(#houseModal,#newConferenceModal/);
  assert.doesNotMatch(css,/#houseTemplateModal \.mhead,#houseFloorModal \.mhead/);
});
