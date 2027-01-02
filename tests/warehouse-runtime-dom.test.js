'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const STORE_ID='11111111-1111-4111-8111-111111111111';
const ITEM_ID='22222222-2222-4222-8222-222222222222';
const UNIT_ID='33333333-3333-4333-8333-333333333333';
const CATEGORY_ID='44444444-4444-4444-8444-444444444444';
const master={
  items:[{id:ITEM_ID,name:'ورق طباعة',sku:'PAPER-A4',base_unit_id:UNIT_ID,category_id:CATEGORY_ID,status:'active',minimum_stock:20}],
  units:[{id:UNIT_ID,name:'رزمة',symbol:'رزمة',status:'active'}],
  categories:[{id:CATEGORY_ID,name:'مستلزمات مكتبية',status:'active'}]
};
const stores=[{id:STORE_ID,name:'المخزن الرئيسي',status:'active'}];

function result(name,args){
  if(name==='discover_stores')return stores;
  if(name==='list_item_master')return master;
  if(name==='discover_parties'||name==='list_approval_queue')return [];
  if(name==='list_documents')return args&&args.p_document_kind?[]:[{id:'document-41',document_number:'OB-41'}];
  if(name==='list_balances')return [{item_id:ITEM_ID,quantity_on_hand:12,weighted_average_unit_cost:7.5,inventory_value:90,calculated_at:'2026-09-05T10:00:00Z',last_movement_sequence:41}];
  if(name==='list_history')return {movements:[{sequence:41,occurred_at:'2026-09-05T10:00:00Z',item_id:ITEM_ID,direction:'in',movement_type:'opening',quantity:12,unit_cost:7.5,inventory_value:90,document_id:'document-41'}],audit:[{occurred_at:'2026-09-05T10:01:00Z',event_type:'posted',document_kind:'opening_balance',document_id:'document-41'}]};
  if(name==='list_beneficiary_balances')return [{partyId:'party-1',name:'مستفيد',balance:45},{partyId:'party-2',name:'آخر',balance:5.5}];
  if(name==='authorize_report_export')return {authorized:true};
  return [];
}

function boot(){
  const dom=new JSDOM('<main id="startupScreen"></main><section id="warehouseWorkspace"></section>',{url:'https://example.test/conference-management-system-development-preview/',runScripts:'outside-only'});
  const window=dom.window;
  window.AppIcons={icon:()=>''};
  window.showPlatformModules=()=>{};
  window.prompt=()=>'';
  window.SupabaseAuth={getAccountIdentity:()=>({authenticated:true,userId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',displayName:'مختبر'})};
  window.SupabaseDeviceIdentity={getCurrent:()=>({id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'})};
  window.BrowserStorageNamespace={key:name=>'cms:development:test:'+name};
  window.ApplicationRouting={resolveLogicalRoute:route=>'/conference-management-system-development-preview/#'+route,getLogicalPathname:()=>String(window.location.hash||'#/').slice(1)};
  window.WarehouseDeviceOperationContract={get:()=>({operationIdRequired:false})};
  window.WarehouseTransport={invoke:(name,args)=>Promise.resolve(result(name,args))};
  for(const file of ['js/warehouse/format.js','js/warehouse/dashboard.js','js/warehouse/current-store-context.js','js/warehouse/entry-kit.js','js/warehouse/historical-operations.js','js/warehouse/receipt-entry.js','js/warehouse/transfer-entry.js','js/warehouse/adjustment-entry.js','js/warehouse/party-management.js','js/warehouse/reports.js','js/warehouse/remaining-operations.js','js/warehouse/workspace.js'])window.eval(fs.readFileSync(file,'utf8'));
  return {dom,window,api:window.WarehouseWorkspace};
}

test('Adjustments type chip performs a real DOM click into Opening Balance',async()=>{
  const {window,api}=boot();
  await api.load('adjustments');
  const button=[...window.document.querySelectorAll('[data-wh-adjust-mode]')].find(node=>node.dataset.whAdjustMode==='opening_balance');
  assert.ok(button);
  button.click();
  await new Promise(resolve=>window.setTimeout(resolve,0));
  assert.equal(window.location.hash,'#/warehouse/adjustments?mode=opening_balance');
  await new Promise(resolve=>window.setTimeout(resolve,20));
  const text=window.document.getElementById('warehouseWorkspace').textContent;
  for(const expected of ['رصيد افتتاحي','المخزن','التاريخ','ملاحظات','تعبئة بكل الأصناف','حفظ وترحيل'])assert.match(text,new RegExp(expected));
  assert.doesNotMatch(text,/إرسال للاعتماد/);
  assert.equal(window.document.querySelector('[data-wh-adjust-reason]'),null);
});

test('Balances DOM resolves business metadata and keeps server values authoritative',async()=>{
  const {window,api}=boot();
  window.WarehouseCurrentStoreContext.setCurrentWarehouseStore(STORE_ID,stores);
  await api.load('balances');
  const row=window.document.querySelector('[data-wh-balance-row]');
  assert.ok(row);
  for(const expected of ['ورق طباعة','PAPER-A4','رزمة','١٢','٧٫٥٠','٩٠٫٠٠'])assert.match(row.textContent,new RegExp(expected));
  assert.notEqual(row.querySelector('strong').textContent,ITEM_ID);
});

test('History DOM is detailed, translated, metadata-resolved, and separates audit',async()=>{
  const {window,api}=boot();
  window.WarehouseCurrentStoreContext.setCurrentWarehouseStore(STORE_ID,stores);
  await api.load('history');
  const movement=window.document.querySelector('.warehouse-table-card tbody tr');
  for(const expected of ['ورق طباعة','رصيد افتتاحي','١٢','٧٫٥٠','٩٠٫٠٠','OB-41'])assert.match(movement.textContent,new RegExp(expected));
  const audit=window.document.querySelector('.warehouse-audit');
  assert.ok(audit);
  assert.match(audit.textContent,/سجل التدقيق التشغيلي/);
  assert.match(audit.textContent,/رصيد افتتاحي/);
  assert.ok(window.document.querySelector('[name="documentId"]'));
  assert.ok(window.document.querySelector('[name="itemId"]'));
  assert.ok(window.document.querySelector('[name="documentKind"]'));
  assert.ok(window.document.querySelector('[name="from"]'));
  assert.ok(window.document.querySelector('[name="to"]'));
});

test('Reports screen offers eight real reports and runs them with the chosen filters',async()=>{
  const {window,api}=boot();
  window.WarehouseCurrentStoreContext.setCurrentWarehouseStore(STORE_ID,stores);
  await api.load('reports');
  const doc=window.document;
  assert.equal(doc.querySelectorAll('[data-wh-report-pick]').length,8);
  assert.doesNotMatch(doc.getElementById('warehouseWorkspace').textContent,/WAREHOUSE_UI_BACKEND_GAP|قريبًا|وليست تقارير مستقلة/);
  doc.querySelector('[data-wh-report-pick="stock"]').click();
  await new Promise(resolve=>window.setTimeout(resolve,0));
  const form=doc.querySelector('[data-wh-report-form]');
  form.requestSubmit();
  await new Promise(resolve=>window.setTimeout(resolve,20));
  const out=doc.querySelector('[data-wh-report-output]');
  assert.match(out.textContent,/أرصدة المخزون وقيمتها/);
  assert.match(out.textContent,/ورق طباعة/);
  assert.ok(out.querySelector('[data-wh-report-pdf]')&&out.querySelector('[data-wh-report-xlsx]'));
  doc.querySelector('[data-wh-report-pick="itemMovement"]').click();
  await new Promise(resolve=>window.setTimeout(resolve,0));
  const movement=doc.querySelector('[data-wh-report-form]');
  movement.elements.storeId.value=STORE_ID;movement.elements.itemId.value=ITEM_ID;movement.elements.from.value='2026-09-01';movement.elements.to.value='2026-09-30';
  movement.requestSubmit();
  await new Promise(resolve=>window.setTimeout(resolve,20));
  const text=doc.querySelector('[data-wh-report-output]').textContent;
  assert.match(text,/كشف حركة صنف/);assert.match(text,/رصيد أول المدة/);assert.match(text,/OB-41/);
});

test('Current Store Context stays synchronized and never auto-selects the first store',async()=>{
  const {window,api}=boot();
  await api.load('issues');
  let selectors=window.document.querySelectorAll('[data-wh-current-store]');
  assert.equal(selectors.length,1);
  assert.equal(selectors[0].value,'');
  assert.match(window.document.querySelector('.warehouse-store-chip').textContent,/المخزن:/);
  selectors[0].value=STORE_ID;
  selectors[0].dispatchEvent(new window.Event('change',{bubbles:true}));
  await new Promise(resolve=>window.setTimeout(resolve,0));
  selectors=window.document.querySelectorAll('[data-wh-current-store]');
  assert.equal(selectors[0].value,STORE_ID);
});

test('adjustment type chips change the route through a DOM click and other screens have no duplicate tab strip',async()=>{
  const expected={opening_balance:'adjustments?mode=opening_balance',damage_loss:'adjustments?mode=damage_loss',correction:'adjustments?mode=correction'};
  for(const [mode,route] of Object.entries(expected)){
    const {window,api}=boot();
    await api.load('adjustments');
    const button=window.document.querySelector('[data-wh-adjust-mode="'+mode+'"]');
    assert.ok(button,mode);
    button.click();
    assert.equal(window.location.hash,'#/warehouse/'+route,mode);
  }
  for(const route of ['receipts','issues','transfers','adjustments']){
    const {window,api}=boot();
    await api.load(route);
    assert.equal(window.document.querySelector('.warehouse-operations-nav'),null,route);
  }
});

test('runtime exposes one global authority and workspace contains no local legacy renderers',()=>{
  const {window}=boot();
  assert.ok(Object.isFrozen(window.WarehouseRemainingOperations));
  assert.deepEqual(Object.keys(window.WarehouseRemainingOperations).sort(),['approvals','balances','history','reports']);
  const source=fs.readFileSync('js/warehouse/workspace.js','utf8');
  assert.doesNotMatch(source,/function approvals\(\)/);
  assert.doesNotMatch(source,/function scoped\(/);
  assert.doesNotMatch(source,/function reports\(\)/);
  assert.doesNotMatch(source,/WAREHOUSE_UI_BACKEND_GAP/);
  assert.match(source,/WAREHOUSE_REMAINING_OPERATIONS_UNAVAILABLE/);
});

test('today work shortcuts open on the dashboard page itself and close back to it',async()=>{
  const {window,api}=boot();
  await api.load('');
  const hashBefore=window.location.hash;
  const labels=[...window.document.querySelectorAll('.warehouse-dash-actions button')].map(node=>node.textContent.trim());
  assert.deepEqual(labels.slice(0,5),['تسجيل صرف','استلام','تحويل','جرد وتسوية','حسابات وسداد']);
  window.document.querySelector('[data-wh-quick="issues"]').click();
  await new Promise(resolve=>window.setTimeout(resolve,20));
  assert.equal(window.location.hash,hashBefore);
  assert.ok(window.document.querySelector('.warehouse-quick-layer'),'layer opens');
  assert.ok(window.document.querySelector('.warehouse-quick-behind'),'dashboard stays behind');
  window.document.querySelector('button[data-wh-quick-close]:not(.warehouse-dialog-backdrop)').click();
  await new Promise(resolve=>window.setTimeout(resolve,20));
  assert.equal(window.document.querySelector('.warehouse-quick-layer'),null);
  assert.ok(window.document.querySelector('[data-wh-quick="issues"]'),'dashboard is back');
});

test('store strip is shown only on store-scoped screens',async()=>{
  for(const [route,shown] of [['items',false],['balances',false],['issues',true],['receipts',true]]){
    const {window,api}=boot();
    await api.load(route);
    assert.equal(!!window.document.querySelector('.warehouse-store-context-strip, .warehouse-store-chip'),shown,route);
  }
});

test('audit log shows Arabic event and document kind labels',()=>{
  const source=require('fs').readFileSync('js/warehouse/remaining-operations.js','utf8');
  assert.match(source,/'document\.posted':'تم ترحيل المستند'/);
  assert.match(source,/auditLabel\(auditEvents,value\(row,\['event_type'\]/);
  assert.doesNotMatch(source,/deps\.esc\(value\(row,\['event_type'\]\)\)/);
});

test('dashboard shows stock value, items under the minimum, beneficiary dues and pending approvals',async()=>{
  const {window,api}=boot();
  await api.load('');
  const cards=Object.fromEntries([...window.document.querySelectorAll('.warehouse-kpi')].map(card=>[card.querySelector('span').textContent,card.querySelector('strong').textContent]));
  assert.deepEqual(Object.keys(cards),['قيمة المخزون','أصناف في المخزون','تحت الحد الأدنى','نفد رصيدها','فلوس لنا عند المستفيدين','فلوس علينا للموردين']);
  assert.equal(cards['قيمة المخزون'],'٩٠٫٠٠');
  assert.equal(cards['تحت الحد الأدنى'],'١');
  assert.equal(cards['فلوس لنا عند المستفيدين'].includes('٥٠٫٥٠'),true);
  assert.doesNotMatch(window.document.querySelector('.warehouse-dash-kpis').textContent,/المستندات الحديثة/);
});

test('owner dashboard is one module: per-store value, low stock list, dues and recent operations',()=>{
  const dashboard=fs.readFileSync('js/warehouse/dashboard.js','utf8'),workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
  assert.match(workspace,/global\.WarehouseDashboard\.load\(/);
  assert.doesNotMatch(workspace,/function stockSummary|function beneficiaryDues|function dashboardView/);
  for(const text of ['قيمة المخزون حسب التصنيف','أعلى ٥ أصناف قيمة','تنبيهات المخزون','آخر العمليات','فلوس لنا عند المستفيدين','فلوس علينا للموردين'])assert.ok(dashboard.includes(text),text);
  assert.match(fs.readFileSync('index.html','utf8'),/js\/warehouse\/format\.js[^\n]*\n<script src="js\/warehouse\/dashboard\.js\?rev=warehouse-dashboard-v4">/);
  assert.match(fs.readFileSync('service-worker.js','utf8'),/warehouse\/dashboard\.js\?rev=warehouse-dashboard-v4/);
});
