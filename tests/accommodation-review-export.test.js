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
test('only occupied rooms are exported, in the page so a phone can print, save or share it',()=>{
  assert.doesNotMatch(body,/غرف فارغة/);
  assert.match(body,/if\(!occupancies\.length\)return;/);
  assert.doesNotMatch(body,/window\.open\(/);
  assert.match(body,/accommodationReportOverlay/);
  assert.match(body,/window\.print\(\)/);
});
test('the report builds a real PDF file (save and share) because print dialogs do nothing on phones',()=>{
  assert.match(body,/class="ar-pdf"/);
  assert.match(body,/class="ar-share" hidden/);
  assert.match(body,/buildCanonicalAccommodationReportPdf\(/);
  assert.match(script,/frame\.srcdoc=/);
  assert.doesNotMatch(script.slice(script.indexOf('function buildCanonicalAccommodationReportPdf('),script.indexOf('function exportCanonicalAccommodationReview(')),/document\.body\.appendChild\(stage\)/);
  assert.match(body,/navigator\.share\(\{files:/);
  assert.match(script,/function buildCanonicalAccommodationReportPdf\(/);
  assert.match(script,/buildSimplePdfFromJpegPages\(pageImages\)/);
});
