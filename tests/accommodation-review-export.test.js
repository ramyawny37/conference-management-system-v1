const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const script=fs.readFileSync('script.js','utf8');
const start=script.indexOf('function exportCanonicalAccommodationReview('),body=script.slice(start,script.indexOf('\nfunction addCanonicalAccommodationChildFromRoom(',start));
test('the accommodation page offers a PDF export button',()=>{
  assert.match(script,/exportCanonicalAccommodationReview\(\)[^;]*accommodationIcon\('report'\)\+' تصدير PDF/);
});
test('review export is landscape A4 with three columns and no arrival or key information',()=>{
  assert.match(body,/@page\{size:A4 landscape/);
  assert.match(body,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(body,/arrivedAt|activeKeyHolder|المفتاح|وصل/);
});
test('children sit under their guardian and are marked with or without a subscription',()=>{
  assert.match(body,/groupCanonicalAccommodationOccupancies\(occupancies\)/);
  assert.match(body,/row\.children\.map/);
  assert.match(body,/'باشتراك':'بدون اشتراك'/);
});
test('empty rooms are a single compact line rather than a card',()=>{
  assert.match(body,/غرف فارغة: /);
});
