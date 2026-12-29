'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const views=fs.readFileSync('js/warehouse/account-views.js','utf8'),src=fs.readFileSync('js/warehouse/beneficiary-accounts.js','utf8');
const statement={party:{id:'b1',name:'مستفيد'},totals:{charged:100,paidAtIssue:10,paidLater:0,remaining:90},documents:[
 {documentNumber:'ISS-2',documentDate:'2026-12-20',status:'posted',lines:[{lineId:'l2',itemName:'ب',quantity:1,unitPrice:50,lineTotal:50,paidAtIssue:0,paidLater:0}]},
 {documentNumber:'ISS-1',documentDate:'2026-12-10',status:'posted',lines:[{lineId:'l1',itemName:'أ',quantity:1,unitPrice:50,lineTotal:50,paidAtIssue:10,paidLater:0}]}],payments:[]};
function setup(){
  const dom=new JSDOM('<main id="m"></main>',{runScripts:'outside-only'}),w=dom.window,calls=[];
  w.crypto={randomUUID:()=>'00000000-0000-4000-8000-000000000001'};w.eval(views);w.eval(src);
  const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const deps={esc,icon:()=>'',heading:t=>'<h2>'+esc(t)+'</h2>',empty:()=>'<p>لا</p>',table:(h,r)=>'<table><tbody>'+r+'</tbody></table>',render:(s,html)=>{w.document.getElementById('m').innerHTML=html;},feedback:(t,ok)=>calls.push(['fb',t,ok]),setBusy:()=>{},warehouseError:e=>String(e.code),
    invoke:(op,a)=>{calls.push([op,a]);return Promise.resolve(op==='list_beneficiary_balances'?[{partyId:'b1',name:'مستفيد',phone:'1',balance:90,unpaidLines:2}]:op==='get_beneficiary_statement'?statement:{});}};
  return {w,deps,calls};
}
test('beneficiary list: row pay button opens the dialog; partial amount spreads oldest-first',async()=>{
  const {w,deps,calls}=setup();await w.WarehouseBeneficiaryAccounts.load(deps);
  w.document.querySelector('[data-wh-account-pay]').click();await new Promise(r=>setTimeout(r));
  const amount=w.document.querySelector('[data-wh-pay-amount]');amount.value='60';amount.dispatchEvent(new w.Event('input'));
  assert.equal(w.document.querySelector('[data-wh-pay-line="l1"]').value,'40');
  assert.equal(w.document.querySelector('[data-wh-pay-line="l2"]').value,'20');
  w.document.querySelector('.warehouse-pay-dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await new Promise(r=>setTimeout(r));
  const rec=calls.find(c=>c[0]==='record_beneficiary_payment');
  assert.equal(JSON.stringify(rec[1].p_payload.allocations),JSON.stringify([{issueLineId:'l1',amount:40},{issueLineId:'l2',amount:20}]));
  assert.equal(rec[1].p_payload.beneficiaryPartyId,'b1');
});
test('beneficiary statement shows the pay button and KPI cards',async()=>{
  const {w,deps}=setup();await w.WarehouseBeneficiaryAccounts.load(deps);
  w.document.querySelector('[data-wh-account-open]').click();await new Promise(r=>setTimeout(r));
  assert.ok(w.document.querySelector('[data-wh-settle-open]'));assert.equal(w.document.querySelectorAll('.warehouse-stat').length,4);
});
test('after saving a new item the team can add carton/dozen units right away',()=>{
  const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
  assert.match(workspace,/data-wh-offer-units>إضافة وحدات \(دستة \/ كرتونة\)/);
  assert.match(workspace,/button\[data-wh-item-units\]/);
});
