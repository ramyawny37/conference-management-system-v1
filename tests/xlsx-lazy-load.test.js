const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');
const utils=fs.readFileSync('utils.js','utf8'),script=fs.readFileSync('script.js','utf8'),accounts=fs.readFileSync('js/conference/accounts.js','utf8');
function sandbox(){const tags=[];const box={tags,document:{getElementById:()=>({}),head:{appendChild:t=>{tags.push(t);}},createElement:()=>({})}};box.window=box;vm.createContext(box);vm.runInContext(utils,box);return box;}
test('the Excel library loads on first use and only once',async()=>{
  const box=sandbox();const a=box.loadXlsxLibrary(),b=box.loadXlsxLibrary();
  assert.equal(box.tags.length,1);assert.equal(box.tags[0].src,'libs/xlsx.full.min.js');
  box.XLSX={utils:{}};box.tags[0].onload();assert.equal(await a,box.XLSX);assert.equal(a,b);
});
test('a failed download can be retried',async()=>{
  const box=sandbox();const first=box.loadXlsxLibrary();box.tags[0].onerror();await assert.rejects(first,/XLSX_LOAD_FAILED/);
  box.loadXlsxLibrary();assert.equal(box.tags.length,2);
});
test('every Excel entry point loads the library on demand instead of failing',()=>{
  assert.match(script,/loadXlsxLibrary\(\)\.then\(exportV3ReportsExcel\)/);
  assert.match(script,/loadXlsxLibrary\(\)\.then\(function\(\)\{importLocalOnlyPeopleExcelFile\(e\);\}\)/);
  assert.match(accounts,/loadXlsxLibrary\(\)\.then\(exportConferenceFinancialReportToExcel\)/);
});
