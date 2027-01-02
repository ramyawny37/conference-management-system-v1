'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),{JSDOM}=require('jsdom');

test('issue screen lists posted issue documents with a reversal request that goes through create_reversal_request',async()=>{
  const dom=new JSDOM('<main id="warehouseWorkspace"></main>',{url:'https://example.test/',runScripts:'outside-only'}),window=dom.window,calls=[];
  window.WarehouseCurrentStoreContext={getCurrentWarehouseStoreId:()=>null};
  window.eval(fs.readFileSync('js/warehouse/format.js','utf8'));
  window.eval(fs.readFileSync('js/warehouse/entry-kit.js','utf8'));
  window.eval(fs.readFileSync('js/warehouse/historical-operations.js','utf8'));
  const esc=v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const deps={storeChip:()=>'',state:{stores:[],master:{}},esc,field:(l,c)=>'<label>'+l+c+'</label>',heading:(t,d)=>'<header>'+t+d+'</header>',icon:()=>'',
    render:(s,html)=>{window.document.getElementById('warehouseWorkspace').innerHTML=html;},
    sectionHeading:t=>'<h3>'+t+'</h3>',table:(h,r)=>'<table>'+r+'</table>',empty:()=>'<p>لا يوجد</p>',statusBadge:v=>'<b>'+esc(v)+'</b>',
    reversalMap:()=>({}),reversalAction:(r,c)=>r?'':c||'',bindReversalActions:()=>{},
    askReason:()=>Promise.resolve('سبب تجربة'),mutate:(name,args,route)=>{calls.push({name,args,route});return Promise.resolve();},
    feedback:()=>{},navigate:()=>{},warehouseError:e=>String(e),
    invoke:(name)=>{if(name==='list_documents')return Promise.resolve([{id:'d1',document_number:'ISS-1',document_date:'2027-01-01',status:'posted',revision:3},{id:'d2',document_number:'ISS-2',document_date:'2027-01-01',status:'reversed',revision:4}]);if(name==='list_item_master')return Promise.resolve({items:[],units:[],itemUnits:[]});return Promise.resolve([]);}};
  await window.WarehouseHistoricalOperations.issues(deps);
  const section=window.document.querySelector('[data-wh-issue-documents]');
  assert.ok(section);
  const buttons=section.querySelectorAll('[data-wh-reversal-create]');
  assert.equal(buttons.length,1,'only the posted document offers a reversal request');
  assert.equal(buttons[0].dataset.id,'d1');
  const ws=fs.readFileSync('js/warehouse/workspace.js','utf8');
  assert.match(ws,/\[data-wh-reversal-create\].*mutate\('create_reversal_request',\{p_original_document_id:button\.dataset\.id,p_reason:reason\},route\)/);
});

test('beneficiary payment cancellation asks for the reason in a dialog like the supplier one',()=>{
  const b=fs.readFileSync('js/warehouse/beneficiary-accounts.js','utf8'),s=fs.readFileSync('js/warehouse/supplier-accounts.js','utf8');
  assert.ok(/cancelTitle:'إلغاء سداد المستفيد'/.test(b));
  assert.ok(/cancelTitle:'إلغاء سداد المورد'/.test(s));
  assert.ok(/deps\.askReason\(\{title:cfg\.texts\.cancelTitle/.test(fs.readFileSync('js/warehouse/account-views.js','utf8')));
  assert.ok(!/data-wh-pay-cancel-reason/.test(b));
});

test('reports: issue type column is named clearly and Excel money cells show two decimals',()=>{
  const src=fs.readFileSync('js/warehouse/reports.js','utf8');
  assert.ok(!/\['النوع','text'\]/.test(src.split('\n').slice(120,130).join('\n')));
  assert.ok(src.includes("['نوع الصرف','text']"));
  const dom=new JSDOM('',{runScripts:'outside-only'}),window=dom.window;
  window.eval(fs.readFileSync('js/warehouse/format.js','utf8'));
  window.eval(fs.readFileSync('js/warehouse/reports.js','utf8'));
  const enc=c=>c.r+':'+c.c;
  window.XLSX={utils:{book_new:()=>({sheets:{},SheetNames:[]}),book_append_sheet:(wb,ws,n)=>{wb.sheets[n]=ws;wb.SheetNames.push(n);},
    encode_cell:enc,aoa_to_sheet:rows=>{const ws={};rows.forEach((row,r)=>row.forEach((v,c)=>{if(v!==undefined)ws[enc({r,c})]={t:typeof v==='number'?'n':'s',v};}));return ws;}}};
  const wb=window.WarehouseReports.build.workbook({title:'تقرير',subtitle:'',filters:[],notes:[],summary:[['قيمة المنصرف',296.551725,'money'],['كمية',5,'num']],
    tables:[{title:'جدول',columns:[['الصنف','text'],['الكمية','num'],['القيمة','money']],rows:[['أ',3,96.551725]],totals:['الإجمالي','',96.551725]}]});
  assert.equal(wb.sheets['ملخص']['4:1'].z,'#,##0.00');
  assert.equal(wb.sheets['ملخص']['5:1'].z,undefined);
  assert.equal(wb.sheets['جدول']['1:2'].z,'#,##0.00');
  assert.equal(wb.sheets['جدول']['1:1'].z,undefined);
  assert.equal(wb.sheets['جدول']['1:2'].v,96.551725,'the stored value keeps full precision');
});

test('issue documents list is refreshed after a successful issue save',()=>{
  const src=fs.readFileSync('js/warehouse/historical-operations.js','utf8');
  assert.ok(/issueState\.pending=null;return deps\.invoke\('list_documents',\{p_document_kind:'issue'/.test(src));
});

test('reversal state is shown once (no duplicate badge) and a stale success card is cleared when the issue screen loads',()=>{
  const ws=fs.readFileSync('js/warehouse/workspace.js','utf8'),h=fs.readFileSync('js/warehouse/historical-operations.js','utf8');
  const fn=ws.slice(ws.indexOf('function reversalAction'),ws.indexOf('function bindReversalActions'));
  assert.ok(!/statusBadge\(status\)/.test(fn));
  assert.ok(/function issues\(deps\)\{if\(!issueState\)resetIssue\(''\);else issueState\.success=null;/.test(h));
});

test('warehouse menu groups daily work first, then follow-up, then setup screens',()=>{
  const html=fs.readFileSync('index.html','utf8'),block=html.slice(html.indexOf('id="warehousePlatformSubnav"'));
  const routes=[...block.slice(0,block.indexOf('</div>')).matchAll(/data-platform-route="\/warehouse\/?([a-z]*)"/g)].map(m=>m[1]);
  assert.deepEqual(routes,['','issues','receipts','transfers','adjustments','approvals','balances','history','accounts','reports','items','parties','stores']);
});

test('the search result list of a field select is tall enough to read and scroll',()=>{
  const css=fs.readFileSync('style.css','utf8');
  assert.match(css,/\.warehouse-field select\[size\]\{height:auto;max-height:220px;/);
});

test('plain item selects (receipt, adjustment, transfer) get the same search-and-pick behaviour',()=>{
  const dom=new JSDOM('<label><span>الصنف</span><select name="itemId"><option value="">اختر الصنف</option><option value="a">كتاب الفرح</option><option value="b">كتاب الحياة</option><option value="c">قلم</option></select></label>',{runScripts:'outside-only'}),{window}=dom;
  window.eval(fs.readFileSync('js/warehouse/format.js','utf8'));
  window.eval(fs.readFileSync('js/warehouse/entry-kit.js','utf8'));
  window.eval(fs.readFileSync('js/warehouse/historical-operations.js','utf8'));
  const select=window.document.querySelector('select');let changes=0;select.addEventListener('change',()=>changes++);
  window.WarehouseHistoricalOperations.enhanceSelectSearch(select);
  window.WarehouseHistoricalOperations.enhanceSelectSearch(select);
  const search=window.document.querySelector('[data-wh-select-search]');
  assert.equal(window.document.querySelectorAll('[data-wh-select-search]').length,1,'enhancing twice adds one search box');
  const type=v=>{search.value=v;search.dispatchEvent(new window.Event('input',{bubbles:true}));};
  type('كتاب');
  assert.equal(select.value,'');assert.equal([...select.options].length,3);assert.ok(Number(select.getAttribute('size'))>=2);
  type('قلم');
  assert.equal(select.value,'','a single match is not picked automatically');assert.equal(changes,0);
  select.value='c';select.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(changes,1);
  assert.equal(search.value,'');assert.equal([...select.options].length,4,'the full list is restored after picking');
  type('كتاب');search.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  assert.equal(select.value,'a');
});

test('report filters for beneficiary/supplier and item use the same search-and-pick',()=>{
  const src=fs.readFileSync('js/warehouse/reports.js','utf8');
  assert.match(src,/\['partyId','itemId'\]\.forEach\(function\(n\)\{if\(form\.elements\[n\]\)deps\.enhanceSelectSearch\(form\.elements\[n\]\);\}\);/);
});
