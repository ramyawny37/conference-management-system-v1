'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const src=fs.readFileSync('js/warehouse/supplier-accounts.js','utf8'),views=fs.readFileSync('js/warehouse/account-views.js','utf8');
function setup(statement){
  const dom=new JSDOM('<main id="m"></main>',{runScripts:'outside-only'}),w=dom.window,calls=[];
  w.crypto={randomUUID:()=>'00000000-0000-4000-8000-000000000001'};
  w.eval(require('fs').readFileSync('js/warehouse/format.js','utf8'));w.eval(views);w.eval(src);
  const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const deps={esc,icon:()=>'',heading:(t)=>'<h2>'+esc(t)+'</h2>',empty:()=>'<p>لا يوجد</p>',table:(h,r)=>'<table><tbody>'+r+'</tbody></table>',field:(l,c)=>'<label>'+l+c+'</label>',
    render:(s,html)=>{w.document.getElementById('m').innerHTML=html;},feedback:(t,ok)=>calls.push(['fb',t,ok]),setBusy:()=>{},warehouseError:e=>String(e.code),
    askReason:()=>Promise.resolve('سبب الإلغاء'),
    invoke:(op,args)=>{calls.push([op,args]);return Promise.resolve(op==='list_supplier_balances'?[{partyId:'p1',name:'مورد',phone:'1',purchased:100,paid:0,remaining:100,unpaidLines:2}]:op==='get_supplier_statement'?statement:{});}};
  return {w,deps,calls};
}
const statement={party:{name:'مورد'},totals:{purchased:100,paid:20,remaining:80},documents:[{documentId:'d1',documentNumber:'REC-1',documentDate:'2026-12-28',status:'posted',lines:[{lineId:'l1',itemName:'أ',quantity:1,unitCost:50,lineTotal:50,paid:20},{lineId:'l2',itemName:'ب',quantity:1,unitCost:50,lineTotal:50,paid:0}]}],payments:[{paymentId:'pay1',paymentDate:'2026-12-28',status:'posted',totalAmount:20,allocations:[{itemName:'أ',documentNumber:'REC-1',amount:20}]}]};
test('supplier payment dialog: pay everything remaining saves one allocation per line',async()=>{
  const {w,deps,calls}=setup(statement);
  await w.WarehouseSupplierAccounts.load(deps);
  w.document.querySelector('[data-wh-account-open]').click();await new Promise(r=>setTimeout(r));
  w.document.querySelector('[data-wh-supplier-settle-open]').click();
  w.document.querySelector('[data-wh-pay-all]').click();
  assert.equal(w.document.querySelector('[data-wh-pay-line="l1"]').value,'30');
  assert.equal(w.document.querySelector('[data-wh-pay-line="l2"]').value,'50');
  w.document.querySelector('.warehouse-pay-dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await new Promise(r=>setTimeout(r));
  const rec=calls.find(c=>c[0]==='record_supplier_payment');
  assert.equal(JSON.stringify(rec[1].p_payload.allocations.map(a=>[a.receiptLineId,a.amount])),JSON.stringify([['l1',30],['l2',50]]));
  assert.equal(rec[1].p_payload.supplierPartyId,'p1');
});
test('supplier payment dialog: an amount spreads oldest-first and cannot exceed the remainder',async()=>{
  const {w,deps,calls}=setup(statement);
  await w.WarehouseSupplierAccounts.load(deps);
  w.document.querySelector('[data-wh-account-pay]').click();await new Promise(r=>setTimeout(r));
  const amount=w.document.querySelector('[data-wh-pay-amount]');amount.value='40';amount.dispatchEvent(new w.Event('input'));
  assert.equal(w.document.querySelector('[data-wh-pay-line="l1"]').value,'30');
  assert.equal(w.document.querySelector('[data-wh-pay-line="l2"]').value,'10');
  amount.value='90';w.document.querySelector('.warehouse-pay-dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  assert.ok(!calls.some(c=>c[0]==='record_supplier_payment'));
  assert.match(w.document.querySelector('[data-wh-pay-error]').textContent,/أكبر من المتبقي/);
});
test('accounts list: filter pills and search narrow the rows',async()=>{
  const {w,deps}=setup(statement);
  await w.WarehouseSupplierAccounts.load(deps);
  assert.equal(w.document.querySelectorAll('[data-wh-account-row]').length,1);
  w.document.querySelector('[data-wh-account-filter="settled"]').click();
  assert.equal(w.document.querySelector('[data-wh-account-row]').hidden,true);
  w.document.querySelector('[data-wh-account-filter="all"]').click();
  const search=w.document.querySelector('[data-wh-account-search]');search.value='zzz';search.dispatchEvent(new w.Event('input'));
  assert.equal(w.document.querySelector('[data-wh-account-row]').hidden,true);
});
test('supplier payment cancel asks the reason in the page dialog',async()=>{
  const {w,deps,calls}=setup(statement);
  await w.WarehouseSupplierAccounts.load(deps);
  w.document.querySelector('[data-wh-account-open]').click();await new Promise(r=>setTimeout(r));
  w.document.querySelector('[data-wh-supplier-pay-cancel]').click();await new Promise(r=>setTimeout(r));
  const c=calls.find(x=>x[0]==='cancel_supplier_payment');
  assert.equal(c[1].p_reason,'سبب الإلغاء');assert.equal(c[1].p_payment_id,'pay1');
  assert.doesNotMatch(src,/\b(prompt|confirm|alert)\(/);
});
