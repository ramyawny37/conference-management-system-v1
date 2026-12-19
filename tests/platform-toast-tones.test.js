const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');
const utils=fs.readFileSync('utils.js','utf8');
function run(tone){
  const el={style:{},attrs:{},setAttribute(k,v){this.attrs[k]=v;}};
  const box={document:{getElementById:()=>el},setTimeout:()=>1,clearTimeout:()=>{}};vm.createContext(box);vm.runInContext(utils,box);
  box.showToast('x',tone);return el;
}
test('toast tones come from the design tokens',()=>{
  assert.equal(run().style.background,'var(--platform-success)');
  assert.equal(run('success').style.background,'var(--platform-success)');
  const err=run('error');assert.equal(err.style.background,'var(--platform-danger-strong)');assert.equal(err.attrs.role,'alert');
  assert.equal(run('warning').style.background,'var(--platform-warning)');
});
test('old hex colours still map to the same tones',()=>{
  assert.equal(run('#E74C3C').style.background,'var(--platform-danger-strong)');
  assert.equal(run('#e67e22').style.background,'var(--platform-warning)');
  assert.equal(run('#1F4E79').style.background,'#1F4E79');
});
test('callers use tone names, not raw hex, for status colours',()=>{
  const src=fs.readFileSync('script.js','utf8');
  assert.doesNotMatch(src,/showToast\([^\n]*'#E74C3C'/);
  assert.doesNotMatch(src,/showToast\([^\n]*'#E67E22'/);
});
