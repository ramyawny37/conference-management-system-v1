const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
const tokens=fs.readFileSync('shared-design-tokens.css','utf8'),sw=fs.readFileSync('service-worker.js','utf8'),css=fs.readFileSync('style.css','utf8');
test('one Arabic font is hosted with the site and is the platform font',()=>{
  assert.match(tokens,/--platform-font-family:'Tajawal','Segoe UI',Arial,sans-serif/);
  for(const w of [400,500,700,800])for(const sub of['arabic','latin']){
    assert.ok(fs.existsSync(`fonts/tajawal-${sub}-${w}-normal.woff2`));
    assert.match(tokens,new RegExp(`fonts/tajawal-${sub}-${w}-normal\\.woff2`));
    assert.match(sw,new RegExp(`fonts/tajawal-${sub}-${w}-normal\\.woff2`));
  }
  assert.ok(fs.existsSync('fonts/Tajawal-OFL-LICENSE.txt'));
});
test('no screen hard-codes another font family',()=>{assert.doesNotMatch(css,/Segoe UI/);});
