'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const historical=fs.readFileSync('js/warehouse/historical-operations.js','utf8');
const remaining=fs.readFileSync('js/warehouse/remaining-operations.js','utf8');
const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
const index=fs.readFileSync('index.html','utf8');
const worker=fs.readFileSync('service-worker.js','utf8');

function navigation(section,mode){
  const window={};window.window=window;
  vm.runInNewContext(require('fs').readFileSync('js/warehouse/format.js','utf8')+'\n'+fs.readFileSync('js/warehouse/entry-kit.js','utf8')+'\n'+historical,{window,Array,String,Object,Number,Date,Math});
  return window.WarehouseHistoricalOperations.operationsNav(section,mode);
}

test('Opening Balance horizontal tab is clickable and targets the existing mode',()=>{
  const html=navigation('adjustments','adjustment');
  assert.match(html,/data-wh-route="adjustments\?mode=opening_balance"[^>]*>أرصدة افتتاحية<\/button>/);
  assert.doesNotMatch(html,/<span[^>]*>أرصدة افتتاحية<\/span>/);
  assert.equal((workspace.match(/setAdjustmentMode\(mode\[1\]\)/g)||[]).length,2);
  assert.match(workspace,/function load\(route\)\{var requested=.*mode=\(opening_balance\|damage_loss\|correction\|adjustment\)/);
  assert.match(remaining,/adjustmentMode='adjustment'/);
  assert.equal((remaining.match(/function adjustments\(/g)||[]).length,1);
});

test('the tab strip exists only on the adjustments screen with its three modes',()=>{
  assert.equal(navigation('receipts'),'');
  const html=navigation('adjustments','adjustment');
  for(const label of ['أرصدة افتتاحية','تلف وفقد','تسويات'])assert.match(html,new RegExp('>'+label+'</button>'));
  assert.doesNotMatch(html,/مرتجعات/);
});

test('active state follows route and adjustment mode exactly',()=>{
  assert.match(navigation('adjustments','opening_balance'),/data-wh-route="adjustments\?mode=opening_balance" class="active">أرصدة افتتاحية/);
  assert.doesNotMatch(navigation('adjustments','opening_balance'),/data-wh-route="adjustments\?mode=adjustment" class="active">تسويات/);
  assert.match(navigation('adjustments','adjustment'),/data-wh-route="adjustments\?mode=adjustment" class="active">تسويات/);
  assert.doesNotMatch(navigation('adjustments','adjustment'),/data-wh-route="adjustments\?mode=opening_balance" class="active">أرصدة افتتاحية/);
});

test('navigation assets and Development cache use one coherent revision',()=>{
  const historicalRevision='warehouse-issue-entry-v11',operationRevision='bulk-ux-v17',workspaceRevision='bulk-ux-v29';
  assert.ok(index.includes('js/warehouse/historical-operations.js?rev='+historicalRevision));
  assert.ok(worker.includes('./js/warehouse/historical-operations.js?rev='+historicalRevision));
  assert.ok(index.includes('js/warehouse/remaining-operations.js?rev='+operationRevision));
  assert.ok(worker.includes('./js/warehouse/remaining-operations.js?rev='+operationRevision));
  assert.ok(index.includes('js/warehouse/workspace.js?rev='+workspaceRevision));
  assert.ok(worker.includes('./js/warehouse/workspace.js?rev='+workspaceRevision));
assert.ok(/CACHE_REVISION = IS_DEVELOPMENT\s*\?\s*'development-/.test(worker));
});
