'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const src=fs.readFileSync('js/warehouse/supplier-accounts.js','utf8');
function setup(statement){
  const dom=new JSDOM('<main id="m"></main>',{runScripts:'outside-only'}),w=dom.window,calls=[];
  w.crypto={randomUUID:()=>'00000000-0000-4000-8000-000000000001'};
  w.eval(src);
  const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const deps={esc,heading:(t)=>'<h2>'+esc(t)+'</h2>',empty:()=>'<p>لا يوجد</p>',table:(h,r)=>'<table><tbody>'+r+'</tbody></table>',field:(l,c)=>'<label>'+l+c+'</label>',
    render:(s,html)=>{w.document.getElementById('m').innerHTML=html;},feedback:(t,ok)=>calls.push(['fb',t,ok]),setBusy:()=>{},warehouseError:e=>String(e.code),
    askReason:()=>Promise.resolve('سبب الإلغاء'),
    invoke:(op,args)=>{calls.push([op,args]);return Promise.resolve(op==='list_supplier_balances'?[{partyId:'p1',name:'مورد',phone:'1',purchased:100,paid:0,remaining:100,unpaidLines:2}]:op==='get_supplier_statement'?statement:{});}};
  return {w,deps,calls};
}
const statement={party:{name:'مورد'},totals:{purchased:100,paid:20,remaining:80},documents:[{documentId:'d1',documentNumber:'REC-1',documentDate:'2026-12-28',status:'posted',lines:[{lineId:'l1',itemName:'أ',quantity:1,unitCost:50,lineTotal:50,paid:20},{lineId:'l2',itemName:'ب',quantity:1,unitCost:50,lineTotal:50,paid:0}]}],payments:[{paymentId:'pay1',paymentDate:'2026-12-28',status:'posted',totalAmount:20,allocations:[{itemName:'أ',documentNumber:'REC-1',amount:20}]}]};
test('supplier statement: whole-document payment fills every remaining line and saves per line',async()=>{
  const {w,deps,calls}=setup(statement);
  await w.WarehouseSupplierAccounts.load(deps);
  w.document.querySelector('[data-wh-supplier-open]').click();await new Promise(r=>setTimeout(r));
  w.document.querySelector('[data-wh-supplier-settle-open]').click();
  w.document.querySelector('[data-wh-supplier-all="d1"]').click();
  assert.equal(w.document.querySelector('[data-wh-supplier-amount="l1"]').value,'30');
  assert.equal(w.document.querySelector('[data-wh-supplier-amount="l2"]').value,'50');
  w.document.querySelector('[data-wh-supplier-save]').click();await new Promise(r=>setTimeout(r));
  const rec=calls.find(c=>c[0]==='record_supplier_payment');
  assert.equal(JSON.stringify(rec[1].p_payload.allocations.map(a=>[a.receiptLineId,a.amount])),JSON.stringify([['l1',30],['l2',50]]));
  assert.equal(rec[1].p_payload.supplierPartyId,'p1');
});
test('supplier statement: an amount is spread over lines in order and cannot exceed the remainder',async()=>{
  const {w,deps,calls}=setup(statement);
  await w.WarehouseSupplierAccounts.load(deps);
  w.document.querySelector('[data-wh-supplier-open]').click();await new Promise(r=>setTimeout(r));
  w.document.querySelector('[data-wh-supplier-settle-open]').click();
  w.document.querySelector('[data-wh-supplier-spread-amount="d1"]').value='40';
  w.document.querySelector('[data-wh-supplier-spread="d1"]').click();
  assert.equal(w.document.querySelector('[data-wh-supplier-amount="l1"]').value,'30');
  assert.equal(w.document.querySelector('[data-wh-supplier-amount="l2"]').value,'10');
  w.document.querySelector('[data-wh-supplier-spread-amount="d1"]').value='90';
  w.document.querySelector('[data-wh-supplier-spread="d1"]').click();
  assert.ok(calls.some(c=>c[0]==='fb'&&c[2]===false));
});
test('supplier payment cancel asks the reason in the page dialog',async()=>{
  const {w,deps,calls}=setup(statement);
  await w.WarehouseSupplierAccounts.load(deps);
  w.document.querySelector('[data-wh-supplier-open]').click();await new Promise(r=>setTimeout(r));
  w.document.querySelector('[data-wh-supplier-pay-cancel]').click();await new Promise(r=>setTimeout(r));
  const c=calls.find(x=>x[0]==='cancel_supplier_payment');
  assert.equal(c[1].p_reason,'سبب الإلغاء');assert.equal(c[1].p_payment_id,'pay1');
  assert.doesNotMatch(src,/\b(prompt|confirm|alert)\(/);
});

test('a paid amount at issue needs the settle permission, in both create and update of the issue draft',()=>{
  const sql=fs.readFileSync('supabase/migrations/20261228150000_warehouse_paid_at_issue_requires_settle.sql','utf8');
  assert.match(sql,/create_issue_draft\(uuid,uuid,jsonb\)/);
  assert.match(sql,/update_document_draft_pre_unit_conversion/);
  assert.match(sql,/require_permission\(p_device_id,''warehouse\.account\.settle''\)/);
  assert.match(sql,/errcode=''42501''/);
  assert.match(fs.readFileSync('js/warehouse/workspace.js','utf8'),/WAREHOUSE_PAID_AT_ISSUE_REQUIRES_SETTLE:'/);
});
