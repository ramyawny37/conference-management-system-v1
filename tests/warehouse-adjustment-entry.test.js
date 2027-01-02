'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const STORES=[{id:'s1',name:'مخزن رئيسي',status:'active'}];
const MASTER={items:[{id:'i1',name:'كتب مقدسة',sku:'BK-1',base_unit_id:'u1',status:'active'}],units:[{id:'u1',name:'كتاب',symbol:'كتاب',status:'active'}],itemUnits:[],categories:[]};
const BALANCES=[{store_id:'s1',item_id:'i1',quantity_on_hand:10,weighted_average_unit_cost:5}];

function boot(documents){
  const calls=[];
  const dom=new JSDOM('<main id="startupScreen"></main><section id="warehouseWorkspace"></section>',{url:'https://example.test/#/warehouse/adjustments',runScripts:'outside-only'});
  const window=dom.window;
  window.AppIcons={icon:()=>''};window.showPlatformModules=()=>{};
  window.SupabaseAuth={getAccountIdentity:()=>({displayName:'مختبر'})};
  window.ApplicationRouting={getLogicalPathname:()=>'/warehouse/adjustments',resolveLogicalRoute:route=>'#'+route};
  window.WarehouseDeviceOperationContract={get:()=>({operationIdRequired:false})};
  window.WarehouseCurrentStoreContext={validateCurrentWarehouseStore:()=>null,getCurrentWarehouseStoreId:()=>'s1'};
  window.WarehouseTransport={invoke(name,args){
    calls.push({name,args});
    if(name==='discover_stores')return Promise.resolve(STORES);
    if(name==='list_item_master')return Promise.resolve(MASTER);
    if(name==='list_balances')return Promise.resolve(BALANCES);
    if(name==='list_documents')return Promise.resolve(documents||[]);
    if(name==='create_adjustment_draft')return Promise.resolve({documentId:'d1',documentNumber:'ADJ-1',revision:1});
    return Promise.resolve({});
  }};
  for(const file of ['js/warehouse/format.js','js/warehouse/entry-kit.js','js/warehouse/historical-operations.js','js/warehouse/receipt-entry.js','js/warehouse/transfer-entry.js','js/warehouse/adjustment-entry.js','js/warehouse/reports.js','js/warehouse/remaining-operations.js','js/warehouse/workspace.js'])window.eval(fs.readFileSync(file,'utf8'));
  return {window,calls,api:window.WarehouseWorkspace};
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function settle(){for(let i=0;i<6;i++)await tick();}
function q(window,selector){return window.document.querySelector(selector);}
function type(window,selector,value){const node=q(window,selector);node.value=value;node.dispatchEvent(new window.Event('input',{bubbles:true}));}
async function addItem(window){type(window,'[data-wh-adjust-add-search]','كتب');q(window,'[data-wh-adjust-pick]').click();await settle();}
const json=value=>JSON.parse(JSON.stringify(value));

test('one type strip replaces the old tab rows and the store defaults to the current one',async()=>{
  const {window,api}=boot();await api.load('adjustments');await settle();
  assert.deepEqual([...window.document.querySelectorAll('[data-wh-adjust-mode]')].map(node=>node.querySelector('b').textContent),['تسوية','تلف وفقد','تصحيح','رصيد افتتاحي']);
  assert.equal(window.document.querySelector('.warehouse-operation-tabs,.warehouse-operations-nav'),null);
  assert.equal(q(window,'[data-wh-adjust-store]').value,'s1');
});

test('the route mode picks the type: damage has a fixed deduction and no cost, opening is addition only without reason',async()=>{
  const {window,api}=boot();
  await api.load('adjustments?mode=damage_loss');await settle();await addItem(window);
  assert.equal(q(window,'[data-wh-adjust-cost]'),null);
  assert.equal(q(window,'.warehouse-entry-dir').classList.contains('is-fixed'),true);
  assert.ok(q(window,'[data-wh-adjust-reason]'));
  await api.load('adjustments?mode=opening_balance');await settle();
  assert.equal(q(window,'[data-wh-adjust-reason]'),null);
  assert.match(q(window,'[data-wh-adjust-save]').textContent,/حفظ وترحيل/);
});

test('an adjustment line toggles direction, shows the balance after and requires cost only for additions',async()=>{
  const {window,api}=boot();await api.load('adjustments');await settle();await addItem(window);
  assert.match(q(window,'[data-wh-adjust-after]').textContent,/الرصيد الحالي: 10 كتاب ← بعدها: 11 كتاب/);
  assert.equal(q(window,'[data-wh-adjust-cost]').value,'5');
  q(window,'[data-wh-adjust-dir="out"]').click();await settle();
  assert.equal(q(window,'[data-wh-adjust-cost]'),null);
  assert.match(q(window,'[data-wh-adjust-after]').textContent,/بعدها: 9 كتاب/);
  type(window,'[data-wh-adjust-quantity]',11);
  assert.equal(q(window,'[data-wh-adjust-over]').hidden,false);
});

test('saving creates the draft then submits it for approval with explicit operation ids',async()=>{
  const {window,calls,api}=boot();await api.load('adjustments');await settle();await addItem(window);
  type(window,'[data-wh-adjust-quantity]',3);
  q(window,'[data-wh-adjust-save]').click();await settle();
  assert.equal(calls.some(call=>call.name==='create_adjustment_draft'),false);
  assert.match(q(window,'[data-wh-feedback]').textContent,/السبب/);
  type(window,'[data-wh-adjust-reason]','فرق جرد');
  q(window,'[data-wh-adjust-save]').click();await settle();
  const create=calls.find(call=>call.name==='create_adjustment_draft'),submit=calls.find(call=>call.name==='submit_adjustment_for_approval');
  assert.ok(create&&submit);
  assert.equal(create.args.p_adjustment_kind,'adjustment');
  assert.deepEqual(json(create.args.p_payload),{storeId:'s1',documentDate:create.args.p_payload.documentDate,reason:'فرق جرد',notes:null,lines:[{itemId:'i1',unitId:'u1',quantity:3,direction:'in',notes:null,inboundUnitCost:5}]});
  assert.deepEqual(json(submit.args),{p_operation_id:submit.args.p_operation_id,p_document_id:'d1',p_expected_revision:1});
  assert.notEqual(submit.args.p_operation_id,create.args.p_operation_id);
  assert.match(q(window,'.warehouse-entry-success').textContent,/ADJ-1/);
});

test('opening balance is created then posted directly, with no reason and no approval step',async()=>{
  const {window,calls,api}=boot();await api.load('adjustments?mode=opening_balance');await settle();await addItem(window);
  type(window,'[data-wh-adjust-cost]','7');
  q(window,'[data-wh-adjust-save]').click();await settle();
  const create=calls.find(call=>call.name==='create_adjustment_draft');
  assert.equal(create.args.p_adjustment_kind,'opening_balance');
  assert.equal(create.args.p_payload.reason,null);
  assert.equal(create.args.p_payload.lines[0].inboundUnitCost,7);
  assert.ok(calls.find(call=>call.name==='post_adjustment'));
  assert.equal(calls.some(call=>call.name==='submit_adjustment_for_approval'),false);
});

test('an item sent from the items page is preselected once on the opening balance screen',async()=>{
  const {window,api}=boot();
  window.WarehouseAdjustmentEntry.setOpeningItem('i1');
  await api.load('adjustments?mode=opening_balance');await settle();
  assert.equal(window.document.querySelectorAll('[data-wh-adjust-line]').length,1);
  await api.load('adjustments?mode=opening_balance');await settle();
  assert.equal(window.document.querySelectorAll('[data-wh-adjust-line]').length,1);
});

test('opening balance can fill every active item with empty quantities',async()=>{
  const {window,api}=boot();await api.load('adjustments?mode=opening_balance');await settle();
  q(window,'[data-wh-adjust-fill-all]').click();await settle();
  assert.equal(window.document.querySelectorAll('[data-wh-adjust-line]').length,MASTER.items.length);
  assert.equal(q(window,'[data-wh-adjust-quantity]').value,'');
});

test('save as draft only creates the document and stops before approval',async()=>{
  const {window,calls,api}=boot();await api.load('adjustments');await settle();await addItem(window);
  type(window,'[data-wh-adjust-reason]','جرد');
  q(window,'[data-wh-adjust-draft]').click();await settle();
  assert.ok(calls.find(call=>call.name==='create_adjustment_draft'));
  assert.equal(calls.some(call=>call.name==='submit_adjustment_for_approval'||call.name==='post_adjustment'),false);
  assert.match(q(window,'.warehouse-entry-success').textContent,/تم حفظ المسودة/);
});

test('document actions follow the approval state',async()=>{
  const base={document_number:'A',document_date:'2027-01-02',store_id:'s1',revision:1,status:'draft'};
  const docs=[{...base,id:'a',approval_status:'not_submitted'},{...base,id:'b',approval_status:'approved'},{...base,id:'c',approval_status:'rejected'},{...base,id:'d',approval_status:'pending'}];
  const {window,api}=boot(docs);await api.load('adjustments');await settle();
  const actions=id=>[...window.document.querySelectorAll('[data-wh-adjust-documents] [data-id="'+id+'"]')].map(node=>node.textContent);
  assert.deepEqual(actions('a'),['تفاصيل','إرسال للاعتماد','إلغاء المسودة']);
  assert.deepEqual(actions('b'),['تفاصيل','ترحيل']);
  assert.deepEqual(actions('c'),['تفاصيل','إرسال للاعتماد']);
  assert.deepEqual(actions('d'),['تفاصيل']);
});

test('the old adjustment code no longer lives in the remaining operations module',()=>{
  const remaining=fs.readFileSync('js/warehouse/remaining-operations.js','utf8');
  assert.doesNotMatch(remaining,/lineEditor|adjustmentTabs|collectLines|data-wh-adjustment-mode|create_adjustment_draft/);
  const entry=fs.readFileSync('js/warehouse/adjustment-entry.js','utf8');
  assert.equal((entry.match(/function render\(/g)||[]).length,1);
});
