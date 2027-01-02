'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const STORES=[{id:'s1',name:'مخزن المصدر',status:'active'},{id:'s2',name:'مخزن الوجهة',status:'active'}];
const MASTER={items:[{id:'i1',name:'كتب مقدسة',sku:'BK-1',base_unit_id:'u1',status:'active'}],units:[{id:'u1',name:'كتاب',symbol:'كتاب',status:'active'}],itemUnits:[],categories:[]};
const BALANCES=[{store_id:'s1',item_id:'i1',quantity_on_hand:10}];

function boot(){
  const calls=[];
  const dom=new JSDOM('<main id="startupScreen"></main><section id="warehouseWorkspace"></section>',{url:'https://example.test/#/warehouse/transfers',runScripts:'outside-only'});
  const window=dom.window;
  window.AppIcons={icon:()=>''};window.showPlatformModules=()=>{};
  window.SupabaseAuth={getAccountIdentity:()=>({displayName:'مختبر'})};
  window.ApplicationRouting={getLogicalPathname:()=>'/warehouse/transfers',resolveLogicalRoute:route=>'#'+route};
  window.WarehouseDeviceOperationContract={get:()=>({operationIdRequired:false})};
  window.WarehouseCurrentStoreContext={validateCurrentWarehouseStore:()=>null,getCurrentWarehouseStoreId:()=>'s1'};
  window.WarehouseTransport={invoke(name,args){
    calls.push({name,args});
    if(name==='discover_stores')return Promise.resolve(STORES);
    if(name==='list_item_master')return Promise.resolve(MASTER);
    if(name==='list_balances')return Promise.resolve(args.p_store_id==='s1'?BALANCES:[]);
    if(name==='list_documents'||name==='list_reversal_requests')return Promise.resolve([]);
    if(name==='create_transfer_draft')return Promise.resolve({documentId:'d1',documentNumber:'TRF-1',revision:1});
    return Promise.resolve({});
  }};
  for(const file of ['js/warehouse/format.js','js/warehouse/entry-kit.js','js/warehouse/historical-operations.js','js/warehouse/receipt-entry.js','js/warehouse/transfer-entry.js','js/warehouse/adjustment-entry.js','js/warehouse/reports.js','js/warehouse/remaining-operations.js','js/warehouse/workspace.js'])window.eval(fs.readFileSync(file,'utf8'));
  return {window,calls,api:window.WarehouseWorkspace};
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function settle(){for(let i=0;i<6;i++)await tick();}
function q(window,selector){return window.document.querySelector(selector);}
function choose(window,selector,value){const node=q(window,selector);node.value=value;node.dispatchEvent(new window.Event('change',{bubbles:true}));}
async function addItem(window){
  const search=q(window,'[data-wh-transfer-add-search]');
  search.value='كتب';search.dispatchEvent(new window.Event('input',{bubbles:true}));
  q(window,'[data-wh-transfer-pick]').click();await settle();
}
function setQuantity(window,value){const input=q(window,'[data-wh-transfer-quantity]');input.value=String(value);input.dispatchEvent(new window.Event('input',{bubbles:true}));}

test('source defaults to the current store and the destination list excludes it',async()=>{
  const {window,api}=boot();await api.load('transfers');await settle();
  assert.equal(q(window,'[data-wh-transfer-source]').value,'s1');
  assert.deepEqual([...window.document.querySelectorAll('[data-wh-transfer-destination] option')].map(option=>option.value),['','s2']);
  assert.equal(q(window,'[data-wh-transfer-add-search]').disabled,false);
});

test('an item is added with the source balance and saves then posts with explicit operation ids',async()=>{
  const {window,calls,api}=boot();await api.load('transfers');await settle();
  choose(window,'[data-wh-transfer-destination]','s2');await settle();
  await addItem(window);
  assert.match(q(window,'[data-wh-transfer-line]').textContent,/الرصيد في المصدر: 10 كتاب/);
  setQuantity(window,3);
  q(window,'[data-wh-transfer-save]').click();await settle();
  const create=calls.find(call=>call.name==='create_transfer_draft'),post=calls.find(call=>call.name==='post_transfer');
  assert.ok(create&&post);
  assert.match(create.args.p_operation_id,/^[0-9a-f-]{36}$/);
  assert.equal(create.args.p_payload.sourceStoreId,'s1');
  assert.equal(create.args.p_payload.destinationStoreId,'s2');
  assert.deepEqual(JSON.parse(JSON.stringify(create.args.p_payload.lines)),[{itemId:'i1',unitId:'u1',quantity:3,notes:null}]);
  assert.equal(post.args.p_document_id,'d1');
  assert.equal(post.args.p_expected_revision,1);
  assert.notEqual(post.args.p_operation_id,create.args.p_operation_id);
  assert.match(q(window,'.warehouse-entry-success').textContent,/TRF-1/);
});

test('a quantity above the source balance is flagged and blocks saving',async()=>{
  const {window,calls,api}=boot();await api.load('transfers');await settle();
  choose(window,'[data-wh-transfer-destination]','s2');await settle();
  await addItem(window);
  setQuantity(window,11);
  assert.equal(q(window,'[data-wh-transfer-over]').hidden,false);
  q(window,'[data-wh-transfer-save]').click();await settle();
  assert.equal(calls.some(call=>call.name==='create_transfer_draft'),false);
  setQuantity(window,10);
  assert.equal(q(window,'[data-wh-transfer-over]').hidden,true);
});

test('swapping the stores reloads the balances of the new source',async()=>{
  const {window,calls,api}=boot();await api.load('transfers');await settle();
  choose(window,'[data-wh-transfer-destination]','s2');await settle();
  q(window,'[data-wh-transfer-swap]').click();await settle();
  assert.equal(q(window,'[data-wh-transfer-source]').value,'s2');
  assert.ok(calls.filter(call=>call.name==='list_balances'&&call.args.p_store_id==='s2').length>=1);
});

test('source keeps the secure lifecycle only: no direct table access and no legacy transfer renderer',()=>{
  const source=fs.readFileSync('js/warehouse/transfer-entry.js','utf8');
  assert.doesNotMatch(source,/\.from\s*\(|\.insert\s*\(|\.update\s*\(|\.delete\s*\(|\.rpc\s*\(/);
  for(const operation of ['create_transfer_draft','post_transfer','get_document','list_documents','data-wh-reversal-create','cancel_document_draft'])assert.ok(source.includes(operation),operation);
  assert.doesNotMatch(fs.readFileSync('js/warehouse/remaining-operations.js','utf8'),/data-wh-transfer-form|post_transfer|create_transfer_draft/);
});
