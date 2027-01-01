'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function load(){
  const box={console,Intl,Date,Math,Number,String,Array,Object,Promise,Blob:class{},setTimeout};
  box.window=box;vm.createContext(box);
  vm.runInContext(fs.readFileSync('js/warehouse/format.js','utf8'),box,{filename:'format.js'});
  vm.runInContext(fs.readFileSync('js/warehouse/reports.js','utf8'),box,{filename:'reports.js'});
  vm.runInContext(fs.readFileSync('libs/xlsx.full.min.js','utf8'),box,{filename:'xlsx.js'});
  return box;
}
const R=load().WarehouseReports;
const clone=x=>JSON.parse(JSON.stringify(x));
const ctx={stores:[{id:'s1',name:'مخزن ١'}],master:{categories:[{id:'c1',name:'كتب'}],units:[{id:'u1',name:'كتاب',symbol:'كتاب'}],items:[{id:'i1',name:'كتاب أ',base_unit_id:'u1',category_id:'c1'},{id:'i2',name:'كتاب ب',base_unit_id:'u1',category_id:'c1'}]},parties:[{id:'p1',name:'مستفيد',roles:['beneficiary']}],currentStore:''};
const statement={party:{name:'مستفيد'},documents:[
  {documentNumber:'ISS-1',documentDate:'2026-03-10',status:'posted',lines:[{lineId:'l1',itemId:'i1',itemName:'كتاب أ',unitName:'كتاب',quantity:5,unitPrice:20,issueType:'paid',lineTotal:100,paidAtIssue:60,paidLater:15},{lineId:'l2',itemId:'i2',itemName:'كتاب ب',quantity:1,unitPrice:10,issueType:'paid',lineTotal:10,paidAtIssue:10,paidLater:0}]},
  {documentNumber:'ISS-2',documentDate:'2025-12-01',status:'posted',lines:[{itemId:'i1',itemName:'كتاب أ',quantity:1,unitPrice:20,issueType:'paid',lineTotal:20,paidAtIssue:0,paidLater:0}]},
  {documentNumber:'ISS-3',documentDate:'2026-03-12',status:'reversed',lines:[{itemId:'i1',itemName:'كتاب أ',quantity:9,unitPrice:20,issueType:'paid',lineTotal:180,paidAtIssue:0,paidLater:0}]}],
  payments:[{paymentDate:'2026-04-01',status:'posted',totalAmount:15,notes:'',allocations:[{lineId:'l1',itemName:'كتاب أ',documentNumber:'ISS-1',amount:15}]},{paymentDate:'2026-04-02',status:'cancelled',totalAmount:99,allocations:[]}]};
const deps={invoke:async(name)=>{if(name==='get_beneficiary_statement')return clone(statement);throw new Error(name);}};

test('beneficiary statement honours the period and item filters and skips reversed documents',async()=>{
  const all=await R.run.beneficiary(ctx,deps,{partyId:'p1',from:'2026-01-01',to:'2026-12-31'},()=>{});
  assert.deepEqual(clone(all.summary.map(s=>s[1])),[110,70,15,25,15]);
  assert.equal(all.tables[0].rows.length,2);
  assert.ok(all.notes.some(n=>/معكوس/.test(n)));
  const oneItem=await R.run.beneficiary(ctx,deps,{partyId:'p1',itemId:'i1',from:'2026-01-01',to:'2026-12-31'},()=>{});
  assert.deepEqual(clone(oneItem.summary.map(s=>s[1])),[100,60,15,25,15]);
  const earlier=await R.run.beneficiary(ctx,deps,{partyId:'p1',from:'2025-01-01',to:'2025-12-31'},()=>{});
  assert.equal(earlier.summary[0][1],20);assert.equal(earlier.tables[1].rows.length,0);
});

test('item movement report computes opening, in, out and running balance across the period start',async()=>{
  const movements=[
    {sequence:1,occurred_at:'2026-02-10T09:00:00',item_id:'i1',direction:'in',movement_type:'opening',quantity:24,unit_cost:10,inventory_value:240,document_id:'d1'},
    {sequence:2,occurred_at:'2026-03-05T09:00:00',item_id:'i1',direction:'out',movement_type:'issue',quantity:5,unit_cost:10,inventory_value:50,document_id:'d2'},
    {sequence:3,occurred_at:'2026-03-20T09:00:00',item_id:'i1',direction:'in',movement_type:'receipt',quantity:10,unit_cost:8,inventory_value:80,document_id:'d3'}];
  const d={invoke:async(name,args)=>{if(name==='list_history')return {movements:movements.slice().reverse().filter(m=>!args.p_before_sequence||m.sequence<args.p_before_sequence),audit:[]};if(name==='list_documents')return [{id:'d1',document_number:'OPE-1',created_at:'x'},{id:'d2',document_number:'ISS-2',created_at:'x'},{id:'d3',document_number:'REC-3',created_at:'x'}];throw new Error(name);}};
  const m=await R.run.itemMovement(ctx,d,{storeId:'s1',itemId:'i1',from:'2026-03-01',to:'2026-03-31'},()=>{});
  assert.deepEqual(clone(m.summary.map(s=>s[1])),[24,10,5,29]);
  assert.deepEqual(clone(m.tables[0].rows.map(r=>r[5])),[19,29]);
  assert.equal(m.tables[0].rows[0][2],'ISS-2');
});

test('exports: the workbook has an RTL summary sheet plus one sheet per table with real numbers',async()=>{
  const box=load(),model=await box.WarehouseReports.run.beneficiary(ctx,deps,{partyId:'p1',from:'2026-01-01',to:'2026-12-31'},()=>{});
  const wb=box.WarehouseReports.build.workbook(model);
  assert.equal(wb.SheetNames.length,3);
  const sheet=wb.Sheets[wb.SheetNames[1]];
  assert.equal(typeof sheet.H2.v,'number');
  assert.ok(wb.Workbook.Views[0].RTL);
  assert.match(box.WarehouseReports.build.html(model),/كشف حساب مستفيد/);
});

test('large histories stop with a clear message instead of a wrong opening balance',async()=>{
  const d={invoke:async()=>({movements:Array.from({length:100},(_,i)=>({sequence:1e6-i,occurred_at:'2026-01-01T00:00:00',item_id:'i1',direction:'in',quantity:1}))})};
  await assert.rejects(R.run.storeMovement(ctx,d,{storeId:'s1'},()=>{}),e=>e.code==='REPORT_TOO_LARGE');
});

test('payments are matched to the chosen item by line, not by name',async()=>{
  const dup=clone(statement);dup.documents[0].lines[1].itemName='كتاب أ';
  const d={invoke:async()=>clone(dup)};
  const r=await R.run.beneficiary(ctx,d,{partyId:'p1',itemId:'i2',from:'2026-01-01',to:'2026-12-31'},()=>{});
  assert.equal(r.tables[1].rows.length,0);
  assert.equal(r.summary[0][1],10);
});

test('issues report summarises by item and type, filters by type and lists gift recipients',async()=>{
  const headers=[{id:'x1',document_date:'2026-05-01',document_kind:'issue',created_at:'a'},{id:'x2',document_date:'2025-05-01',document_kind:'issue',created_at:'b'}];
  const docs={x1:{header:{document_number:'ISS-1',document_date:'2026-05-01',source_store_id:'s1',beneficiary_party_id:'p1',beneficiary_name_snapshot:'مستفيد'},lines:[
    {item_id:'i1',quantity:5,entered_quantity:5,selected_unit_price:20,issue_type:'paid',line_total:100,paid_amount:60},
    {item_id:'i2',quantity:2,entered_quantity:2,selected_unit_price:0,issue_type:'gift',line_total:0,paid_amount:0,gift_recipient_name:'ضيف'}]}};
  const d={invoke:async(name,a)=>{if(name==='list_documents')return a.p_before_created_at?[]:headers;if(name==='get_document')return docs[a.p_document_id];throw new Error(name);}};
  const all=await R.run.issues(ctx,d,{from:'2026-01-01',to:'2026-12-31'},()=>{});
  assert.equal(all.summary[1][1],2);assert.equal(all.summary[2][1],100);assert.equal(all.tables[2].rows[1][11],'ضيف');
  const gifts=await R.run.issues(ctx,d,{from:'2026-01-01',to:'2026-12-31',issueType:'gift'},()=>{});
  assert.equal(gifts.tables[2].rows.length,1);
});

test('operations report covers transfers and adjustments per kind with direction and reason',async()=>{
  const d={invoke:async(name,a)=>{
    if(name==='list_documents')return a.p_before_created_at?[]:(a.p_document_kind==='transfer'?[{id:'t1',document_date:'2026-02-01',document_kind:'transfer',created_at:'a'}]:a.p_document_kind==='damage_loss'?[{id:'a1',document_date:'2026-02-02',document_kind:'damage_loss',created_at:'a'}]:[]);
    if(name==='get_document')return a.p_document_id==='t1'?{header:{document_number:'TRA-1',document_date:'2026-02-01',source_store_id:'s1',destination_store_id:'s1'},lines:[{item_id:'i1',quantity:4}]}:{header:{document_number:'DAM-1',document_date:'2026-02-02',store_id:'s1',reason:'تلف'},lines:[{item_id:'i1',quantity:1,direction:'out'}]};
    throw new Error(name);}};
  const r=await R.run.operations(ctx,d,{docKind:'all',from:'2026-01-01',to:'2026-12-31'},()=>{});
  assert.deepEqual(clone(r.summary.map(s=>s[1])).slice(0,5),[2,2,0,1,4]);
  assert.equal(r.tables[0].rows.length,2);
  assert.match(r.notes[0],/تعذر قراءة التكلفة/,'when costs cannot be read the report says so instead of showing zeros');
});

test('operations report shows unit cost and value from the stock movements of each line',async()=>{
  const d={invoke:async(name,a)=>{
    if(name==='list_documents')return a.p_before_created_at?[]:(a.p_document_kind==='damage_loss'?[{id:'a1',document_date:'2026-02-02',document_kind:'damage_loss',created_at:'b'}]:[]);
    if(name==='get_document')return {header:{document_number:'DAM-1',document_date:'2026-02-02',store_id:'s1',reason:'تلف'},lines:[{id:'l1',item_id:'i1',direction:'out',quantity:4}]};
    if(name==='list_history'){assert.equal(a.p_store_id,'s1');assert.equal(a.p_document_id,'a1');return {movements:[{document_line_id:'l1',direction:'out',quantity:4,unit_cost:5,inventory_value:20}]};}
    throw new Error(name);}};
  const r=await R.run.operations(ctx,d,{docKind:'damage_loss',from:'2026-01-01',to:'2026-12-31'},()=>{});
  const row=clone(r.tables[0].rows[0]);
  assert.equal(row[8],5,'unit cost');assert.equal(row[9],20,'line value');
  assert.equal(clone(r.summary.find(s=>s[0]==='قيمة المخصوم'))[1],20);
  assert.ok(!/تعذر/.test(r.notes[0]));
});

test('stock report can be computed as of a past date from the movements',async()=>{
  const mv=[{sequence:1,occurred_at:'2026-02-01T09:00:00',item_id:'i1',direction:'in',quantity:24,inventory_value:240},{sequence:2,occurred_at:'2026-03-05T09:00:00',item_id:'i1',direction:'out',quantity:4,inventory_value:40}];
  const d={invoke:async(name,a)=>{if(name==='list_history'){const to=a.p_to?new Date(a.p_to):null;return {movements:mv.filter(m=>!to||new Date(m.occurred_at)<=to).reverse()};}throw new Error(name);}};
  const feb=await R.run.stock(ctx,d,{storeId:'s1',asOf:'2026-02-28'},()=>{});
  assert.equal(feb.tables[0].rows[0][4],24);assert.equal(feb.summary[1][1],240);
  const mar=await R.run.stock(ctx,d,{storeId:'s1',asOf:'2026-03-31'},()=>{});
  assert.equal(mar.tables[0].rows[0][4],20);assert.equal(mar.tables[0].rows[0][5],10);
});

test('beneficiary report can be limited to one store, including its payments',async()=>{
  const st=clone(statement);st.documents[0].storeId='s1';st.documents[0].lines[0].lineId='l1';st.documents[0].lines[1].lineId='l2';st.documents[1].storeId='s2';st.documents[1].lines[0].lineId='l3';
  const d={invoke:async()=>clone(st)};
  const r=await R.run.beneficiary(ctx,d,{partyId:'p1',storeId:'s1',from:'2025-01-01',to:'2026-12-31'},()=>{});
  assert.equal(r.summary[0][1],110);assert.equal(r.tables[1].rows.length,1);
  const other=await R.run.beneficiary(ctx,d,{partyId:'p1',storeId:'s2',from:'2025-01-01',to:'2026-12-31'},()=>{});
  assert.equal(other.summary[0][1],20);assert.equal(other.tables[1].rows.length,0);
});
