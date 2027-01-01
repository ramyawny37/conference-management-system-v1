const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');
const vm=require('node:vm');

const source=fs.readFileSync('js/warehouse/workspace.js','utf8');
const css=fs.readFileSync('style.css','utf8');

function classes(){
  const values=new Set();
  return {values,add(...names){names.forEach(name=>values.add(name));},
    remove(...names){names.forEach(name=>values.delete(name));},
    toggle(name,force){
      const next=force===undefined?!values.has(name):force;
      if(next)values.add(name);else values.delete(name);
      return next;
    }};
}

function runtime(initialRoute,responses){
  let route=initialRoute;
  const pushes=[];
  const shell={classList:classes()};
  const app={classList:classes()};
  const menu=[{},{setAttribute(){}}];
  const collapse={setAttribute(){}};
  const node={innerHTML:'',querySelectorAll(selector){
    if(selector==='[data-wh-menu]')return menu;
    return [];
  },querySelector(selector){
    if(selector==='[data-wh-menu]')return menu[0];
    if(selector==='[data-wh-collapse]')return collapse;
    if(selector==='.warehouse-app')return app;
    return null;
  }};
  const window={document:{getElementById:id=>id==='startupScreen'?shell:
    id==='warehouseWorkspace'?node:null,querySelector(){return null;}},
  ApplicationRouting:{getLogicalPathname:()=>route,
    resolveLogicalRoute:value=>'#/preview'+value},
  history:{pushState(_state,_title,value){pushes.push(value);
    route=value.replace('#/preview','');}},crypto:{randomUUID:()=>'operation-id'},
  WarehouseDeviceOperationContract:{get:()=>({operationIdRequired:false})},
  WarehouseTransport:{invoke(name){
    return responses?Promise.resolve(responses[name]):new Promise(()=>{});
  }},AppIcons:{icon:name=>'<svg data-icon="'+name+'"></svg>'},
  SupabaseAuth:{getAccountIdentity:()=>({displayName:'مستخدم فعلي',email:'user@example.test'})},
  showPlatformModules(){}};
  vm.runInNewContext(require('fs').readFileSync('js/warehouse/format.js','utf8')+'\n'+require('fs').readFileSync('js/warehouse/dashboard.js','utf8')+'\n'+source,{window,Promise,Array,String,Object,JSON,Number,Date,Math});
  return {window,node,app,menu,collapse,pushes,route:()=>route};
}

test('Warehouse dashboard and child navigation retain canonical hash routes',()=>{
  const state=runtime('/warehouse');
  state.window.openWarehouseWorkspace({route:'/warehouse'});
  assert.equal(state.window.WarehouseWorkspace.getSection(),'');
  for(const child of ['items','stores','receipts','issues','transfers','adjustments',
    'approvals','history','balances','reports']){
    state.window.WarehouseWorkspace.navigate(child);
    assert.equal(state.route(),'/warehouse/'+child);
  }
  assert.deepEqual(state.pushes.map(value=>value.replace('#/preview','')),
    ['items','stores','receipts','issues','transfers','adjustments','approvals',
      'history','balances','reports'].map(value=>'/warehouse/'+value));
});

test('the workspace has no menu of its own: navigation lives in the platform sidebar',()=>{
  const state=runtime('/warehouse/issues');
  state.window.openWarehouseWorkspace({route:'/warehouse/issues'});
  assert.doesNotMatch(state.node.innerHTML,/warehouse-sidebar|warehouse-menu-trigger|data-wh-menu|data-wh-collapse/);
  assert.equal(state.route(),'/warehouse/issues');
  assert.equal(state.pushes.length,0);
});

test('the platform sidebar exposes only supported W1 routes and aliases still resolve',()=>{
  const state=runtime('/warehouse/documents');
  state.window.openWarehouseWorkspace({route:'/warehouse/documents'});
  assert.equal(state.window.WarehouseWorkspace.getSection(),'receipts');
  const index=fs.readFileSync('index.html','utf8');
  for(const route of ['', 'items','issues','receipts','stores','parties','reports','transfers',
    'approvals','adjustments','history','balances']){
    assert.match(index,new RegExp('data-platform-route="/warehouse'+(route?'/'+route:'')+'"'));
  }
  assert.doesNotMatch(state.node.innerHTML,
    /الجهات والأشخاص|الحسابات والسداد|التوزيع والحملات|الإعدادات/);
  state.window.openWarehouseWorkspace({route:'/warehouse/stock'});
  assert.equal(state.window.WarehouseWorkspace.getSection(),'balances');
});

test('dashboard renders only live WarehouseTransport values',async()=>{
  const state=runtime('/warehouse',{
    discover_stores:[{id:'s1',status:'active'},{id:'s2',status:'inactive'}],
    list_item_master:{categories:[],units:[],items:[
      {id:'i1',status:'active'},{id:'i2',status:'inactive'}]},
    list_documents:[{id:'d1'},{id:'d2'}],list_approval_queue:[
      {request_kind:'adjustment',approval_status:'approved'},
      {request_kind:'adjustment',approval_status:'rejected'},
      {request_kind:'adjustment',approval_status:'pending'},
      {request_kind:'reversal',lifecycle_status:'pending'},
      {request_kind:'reversal',lifecycle_status:'approved'},
      {request_kind:'reversal',lifecycle_status:'rejected'}]
  });
  await state.window.openWarehouseWorkspace({route:'/warehouse'});
  assert.match(state.node.innerHTML,/لوحة المخازن/);
  assert.match(state.node.innerHTML,/أصناف تحت الحد الأدنى/);
  assert.match(state.node.innerHTML,/مستحق على المستفيدين/);
  assert.match(state.node.innerHTML,/قيمة المخزون[\s\S]*?<strong>[^<]+<\/strong>/);
  assert.match(state.node.innerHTML,/بانتظار الاعتماد[\s\S]*?<strong>2<\/strong>/);
  assert.doesNotMatch(state.node.innerHTML,/تجريبية|demo|sample|mock/i);
  assert.match(source,/WarehouseTransport\.invoke/);
  assert.doesNotMatch(source,/\.rpc\(|\.schema\(|SupabaseClientLayer/);
});

test('restored shell keeps historical geometry without server dependencies',()=>{
  assert.match(css,/\.warehouse-app\{[^}]*grid-template-columns:minmax\(0,1fr\);/);
  assert.doesNotMatch(css,/\.warehouse-topbar/);
  assert.doesNotMatch(css,/warehouse-drawer-backdrop|sidebar-collapsed/);
  assert.doesNotMatch(source,/next\/|\bReact\b|from\s+['"]react|vercel|gateway|document\.cookie|fetch\s*\(/i);
});

test('RTL Warehouse workspace is one column inside the platform shell',()=>{
  assert.match(css,/\.warehouse-app\{[\s\S]*?grid-template-areas:"main"[\s\S]*?direction:ltr/);
  assert.match(css,/\.warehouse-main\{grid-area:main;[\s\S]*?direction:rtl/);
  assert.doesNotMatch(css,/\.warehouse-sidebar/);
});

