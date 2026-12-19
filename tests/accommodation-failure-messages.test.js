const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
const src=fs.readFileSync('script.js','utf8');
test('every accommodation failure falls back to a reasoned, actionable message',()=>{
  assert.match(src,/function describeCanonicalAccommodationFailure\(error\)/);
  assert.match(src,/sqlstate==='57014'/);
  assert.match(src,/لم نتأكد هل تم الحفظ/);
  assert.match(src,/showToast\(message\|\|describeCanonicalAccommodationFailure\(error\),'#E74C3C'\)/);
  assert.match(src,/return describeCanonicalAccommodationFailure\(error\);\n\}/);
  assert.doesNotMatch(src,/return 'تعذر التخصيص';/);
});
