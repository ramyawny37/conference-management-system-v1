const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const css=fs.readFileSync(path.join(__dirname,'..','style.css'),'utf8');

test('the global margin/padding reset is layered so embedded module utilities keep their spacing',()=>{
  assert.match(css,/@layer platform-reset\{\*\{margin:0;padding:0\}\}/);
  assert.doesNotMatch(css,/(^|\n)\*\{margin:0;padding:0\}/);
});
