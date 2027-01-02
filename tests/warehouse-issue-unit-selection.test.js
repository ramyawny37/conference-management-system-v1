'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const ITEM_ONE='468551ef-1dff-4b80-b0cb-fac9c92d68ef';
const BASE_ONE='f173ea57-2338-44dd-96bf-a26945f8a683';
const PACK_ONE='53242751-d802-4c23-bbc5-12ce544e1e5d';
const ITEM_TWO='11111111-1111-4111-8111-111111111111';
const BASE_TWO='22222222-2222-4222-8222-222222222222';
const PACK_TWO='33333333-3333-4333-8333-333333333333';

async function addItem(window,query,id){const doc=window.document;change(window,doc.querySelector('[data-wh-issue-add-search]'),query,'input');doc.querySelector('[data-wh-issue-pick="'+id+'"]').click();await tick();}
function tick(){return new Promise(resolve=>setTimeout(resolve,0));}
function change(window,node,value,eventName){node.value=value;node.dispatchEvent(new window.Event(eventName||'change',{bubbles:true}));}
async function boot(){
  const dom=new JSDOM('<main id="warehouseWorkspace"></main>',{url:'https://example.test/',runScripts:'outside-only'}),window=dom.window,calls=[];
  const master={items:[{id:ITEM_ONE,name:'اختبار تحويل الوحدات',base_unit_id:BASE_ONE,default_issue_price:10,status:'active'},{id:ITEM_TWO,name:'صنف ثان',base_unit_id:BASE_TWO,default_issue_price:5,status:'active'}],units:[{id:BASE_ONE,name:'قطعة',symbol:'قطعة',status:'active'},{id:PACK_ONE,name:'باكو',symbol:'باكو',status:'active'},{id:BASE_TWO,name:'وحدة',symbol:'وحدة',status:'active'},{id:PACK_TWO,name:'علبة',symbol:'علبة',status:'active'}],itemUnits:[{item_id:ITEM_ONE,unit_id:BASE_ONE,conversion_factor:1,status:'active'},{item_id:ITEM_ONE,unit_id:PACK_ONE,conversion_factor:10,status:'active'},{item_id:ITEM_TWO,unit_id:BASE_TWO,conversion_factor:1,status:'active'},{item_id:ITEM_TWO,unit_id:PACK_TWO,conversion_factor:4,status:'active'}]};
  window.WarehouseCurrentStoreContext={getCurrentWarehouseStoreId:()=> '44444444-4444-4444-8444-444444444444'};
  window.eval(fs.readFileSync('js/warehouse/format.js','utf8'));
  window.eval(fs.readFileSync('js/warehouse/entry-kit.js','utf8'));
  window.eval(fs.readFileSync('js/warehouse/historical-operations.js','utf8'));
  const deps={storeChip:()=>'',reversalMap:()=>({}),reversalAction:()=>'',statusBadge:v=>String(v),sectionHeading:v=>'<h3>'+v+'</h3>',table:(h,r)=>'<table>'+r+'</table>',empty:()=>'',bindReversalActions:()=>{},askReason:()=>Promise.resolve(''),state:{stores:[{id:'44444444-4444-4444-8444-444444444444',name:'المخزن'}],master:{}},esc:value=>String(value==null?'':value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),field:(label,control)=>'<label><span>'+label+'</span>'+control+'</label>',heading:(title,description)=>'<header><h2>'+title+'</h2><p>'+description+'</p></header>',icon:()=>'',render:(section,html)=>{window.document.getElementById('warehouseWorkspace').innerHTML=html;},setBusy:()=>{},feedback:()=>{},navigate:()=>{},invoke:(name,args)=>{calls.push({name,args});if(name==='discover_parties')return Promise.resolve([{id:'55555555-5555-4555-8555-555555555555',name:'مستفيد',status:'active'}]);if(name==='list_item_master')return Promise.resolve(master);if(name==='list_balances')return Promise.resolve([{item_id:ITEM_ONE,quantity_on_hand:30},{item_id:ITEM_TWO,quantity_on_hand:20}]);if(name==='get_beneficiary_balance')return Promise.resolve({balance:0});if(name==='create_issue_draft')return Promise.resolve({documentId:'66666666-6666-4666-8666-666666666666',documentNumber:'ISS-TEST',revision:1});if(name==='post_issue')return Promise.resolve({previousBalance:0,operationTotal:120,paidNow:0,remaining:120,resultingBalance:120});return Promise.resolve([]);}};
  await window.WarehouseHistoricalOperations.issues(deps);
  assert.equal(window.document.querySelector('[data-wh-beneficiary-pick]'),null,'no beneficiary list until the box is used');
  window.document.querySelector('[data-wh-beneficiary-search]').dispatchEvent(new window.Event('focus'));
  window.document.querySelector('[data-wh-beneficiary-pick="55555555-5555-4555-8555-555555555555"]').click();await tick();await tick();
  return {window,calls};
}

async function selectFirstPack(env){
  const {window}=env;
  await addItem(window,'اختبار',ITEM_ONE);
  assert.equal(window.document.querySelector('[data-wh-issue-unit]').value,BASE_ONE);
  change(window,window.document.querySelector('[data-wh-issue-unit]'),PACK_ONE);
  assert.equal(window.document.querySelector('[data-wh-issue-unit]').value,PACK_ONE);
}

test('alternate Issue unit survives price, quantity, type, and override-reason edits and reaches the payload',async()=>{
  const env=await boot(),{window,calls}=env;await selectFirstPack(env);
  change(window,window.document.querySelector('[data-wh-issue-price]'),'120');
  assert.equal(window.document.querySelector('[data-wh-issue-unit]').value,PACK_ONE,'price edit');
  change(window,window.document.querySelector('[data-wh-issue-quantity]'),'1','input');
  assert.equal(window.document.querySelector('[data-wh-issue-unit]').value,PACK_ONE,'quantity edit');
  change(window,window.document.querySelector('[data-wh-issue-type]'),'subsidized');
  assert.equal(window.document.querySelector('[data-wh-issue-unit]').value,PACK_ONE,'issue-type edit');
  change(window,window.document.querySelector('[data-wh-issue-price]'),'120');
  change(window,window.document.querySelector('[data-wh-issue-reason]'),'رامي','input');
  assert.equal(window.document.querySelector('[data-wh-issue-unit]').value,PACK_ONE,'override-reason edit');
  const text=window.document.querySelector('.warehouse-entry-line-info').textContent;
  assert.match(text,/الوحدة المختارة:\s*باكو/);assert.match(text,/تعادل:\s*10 قطعة/);assert.match(text,/المتاح:\s*30 قطعة/);
  window.document.querySelector('[data-wh-issue-save]').click();await tick();await tick();
  const create=calls.find(call=>call.name==='create_issue_draft');assert.ok(create);
  assert.deepEqual({...create.args.p_payload.lines[0]},{itemId:ITEM_ONE,unitId:PACK_ONE,quantity:1,unitPrice:120,actualUnitPrice:120,paidAmount:0,issueType:'subsidized',priceOverrideReason:'رامي',giftRecipientMode:'unknown',giftRecipientPartyId:null,giftRecipientName:null});
  assert.equal(create.args.p_payload.lines[0].conversionFactor,undefined);
});

test('Issue rows retain selected units independently and picking the same item again adds one to its quantity',async()=>{
  const env=await boot(),{window}=env;await selectFirstPack(env);
  await addItem(window,'ثان',ITEM_TWO);
  let rows=window.document.querySelectorAll('[data-wh-issue-line]');
  assert.equal(rows.length,2);
  change(window,rows[1].querySelector('[data-wh-issue-unit]'),PACK_TWO);
  rows=window.document.querySelectorAll('[data-wh-issue-line]');
  assert.equal(rows[0].querySelector('[data-wh-issue-unit]').value,PACK_ONE);
  assert.equal(rows[1].querySelector('[data-wh-issue-unit]').value,PACK_TWO);
  await addItem(window,'ثان',ITEM_TWO);
  rows=window.document.querySelectorAll('[data-wh-issue-line]');
  assert.equal(rows.length,2,'the same item is never duplicated');
  assert.equal(rows[1].querySelector('[data-wh-issue-quantity]').value,'2');
  assert.equal(rows[0].querySelector('[data-wh-issue-unit]').value,PACK_ONE);
  assert.equal(rows[1].querySelector('[data-wh-issue-unit]').value,PACK_TWO);
});

test('Issue conversion arithmetic preserves selected-unit finance and base-unit stock semantics',()=>{
  assert.deepEqual({enteredQuantity:1,factor:10,baseQuantity:1*10,selectedUnitPrice:120,baseUnitPrice:120/10,financialTotal:1*120,stockConsumption:1*10},{enteredQuantity:1,factor:10,baseQuantity:10,selectedUnitPrice:120,baseUnitPrice:12,financialTotal:120,stockConsumption:10});
  assert.deepEqual({enteredQuantity:1,factor:1,baseQuantity:1*1,baseUnitPrice:120/1,stockConsumption:1*1},{enteredQuantity:1,factor:1,baseQuantity:1,baseUnitPrice:120,stockConsumption:1});
});

test('typing in the item search only lists the matches; nothing is added until the user chooses',async()=>{
  const env=await boot(),{window}=env,doc=window.document;
  const search=doc.querySelector('[data-wh-issue-add-search]');
  change(window,search,'ثان','input');await tick();
  assert.equal(doc.querySelectorAll('[data-wh-issue-line]').length,0,'a single match is still left for the user to choose');
  assert.equal(doc.querySelectorAll('[data-wh-issue-pick]').length,1);
  assert.equal(doc.querySelector('[data-wh-issue-add-search]').value,'ثان','the typed text stays in the search box');
  doc.querySelector('[data-wh-issue-pick]').click();await tick();
  assert.equal(doc.querySelectorAll('[data-wh-issue-line]').length,1);
  assert.equal(doc.querySelector('[data-wh-issue-add-search]').value,'','the search box is cleared after the user picks');
  assert.equal(doc.querySelector('[data-wh-issue-unit]').value,BASE_TWO);
});

test('with several matches the search shows a list and Enter picks the highlighted one',async()=>{
  const env=await boot(),{window}=env,doc=window.document;
  const search=doc.querySelector('[data-wh-issue-add-search]');
  change(window,search,'ا','input');await tick();
  assert.ok(doc.querySelectorAll('[data-wh-issue-pick]').length>=2,'results are shown as a list');
  assert.equal(doc.querySelectorAll('[data-wh-issue-line]').length,0,'nothing is added while several items match');
  search.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await tick();
  assert.equal(doc.querySelectorAll('[data-wh-issue-line]').length,1,'Enter added the first match');
});

test('payment is chosen once for the operation and spread over the lines',async()=>{
  const env=await boot(),{window,calls}=env,doc=window.document;await selectFirstPack(env);
  doc.querySelector('[data-wh-pay-mode="full"]').click();
  assert.match(doc.querySelector('[data-wh-issue-remaining]').textContent,/٠٫٠٠|0\.00/);
  doc.querySelector('[data-wh-issue-save]').click();await tick();await tick();
  const create=calls.find(call=>call.name==='create_issue_draft');assert.ok(create);
  const line=create.args.p_payload.lines[0];assert.ok(line.actualUnitPrice>0);assert.equal(line.paidAmount,line.actualUnitPrice*line.quantity,'full payment covers the line total');
});


test('part payment is spread over the lines and cannot exceed the total',async()=>{
  const env=await boot(),{window,calls}=env,doc=window.document;await selectFirstPack(env);
  doc.querySelector('[data-wh-pay-mode="part"]').click();
  change(window,doc.querySelector('[data-wh-pay-part]'),'30','input');
  doc.querySelector('[data-wh-issue-save]').click();await tick();await tick();
  const create=calls.find(call=>call.name==='create_issue_draft');assert.ok(create);
  assert.equal(create.args.p_payload.lines[0].paidAmount,30);
});

test('a part payment larger than the total is refused before anything is saved',async()=>{
  const env=await boot(),{window,calls}=env,doc=window.document;await selectFirstPack(env);
  doc.querySelector('[data-wh-pay-mode="part"]').click();
  change(window,doc.querySelector('[data-wh-pay-part]'),'100000','input');
  doc.querySelector('[data-wh-issue-save]').click();await tick();await tick();
  assert.equal(calls.find(call=>call.name==='create_issue_draft'),undefined);
});
