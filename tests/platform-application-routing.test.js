const assert=require('node:assert');
const fs=require('node:fs');
const test=require('node:test');
const vm=require('node:vm');

const source=fs.readFileSync('js/application-routing.js','utf8');

function runtime(basePath,pathname,hash){
  const origin='https://example.test';
  const history={replaceState(_state,_title,url){const marker=url.indexOf('#');window.location.hash=marker>=0?url.slice(marker):'';}};const window={location:{origin,pathname:pathname||basePath,hash:hash||''},history,document:{
    currentScript:{src:origin+basePath+'js/application-routing.js'}
  }};
  vm.runInNewContext(source,{window,URL,Error,Object,String});
  return window.ApplicationRouting;
}

test('logical routes resolve beneath development-like, production-like, and root bases',()=>{
  assert.strictEqual(runtime('/preview/').resolveLogicalRoute('/conference'),'/preview/#/conference');
  assert.strictEqual(runtime('/app/').resolveLogicalRoute('/conference'),'/app/#/conference');
  assert.strictEqual(runtime('/').resolveLogicalRoute('/conference'),'/#/conference');
});

test('logical pathnames are recovered without repository-name knowledge',()=>{
  assert.strictEqual(runtime('/preview/','/preview/','#/conference').getLogicalPathname(),'/conference');
  assert.strictEqual(runtime('/app/','/app/','#/conference/').getLogicalPathname(),'/conference/');
  assert.strictEqual(runtime('/','/','#/conference').getLogicalPathname(),'/conference');
  assert.strictEqual(runtime('/preview/','/outside').getLogicalPathname(),'/');
});

test('all current same-origin module routes remain beneath a repository scope',()=>{
  const routing=runtime('/preview/');
  for(const route of ['/conference','/warehouse','/reservations','/custody']){
    assert.match(routing.resolveLogicalRoute(route),/^\/preview\//);
  }
});

test('canonical Conference routes map every application tab bidirectionally',()=>{
  const routing=runtime('/preview/');
  const names=['accommodation','transportation','accounts','reports','cards','search','settings'];
  names.forEach((name,tabId)=>{
    assert.strictEqual(routing.resolveConferenceTabRoute(tabId),'/conference/app/'+name);
    assert.deepStrictEqual({...routing.getConferenceRoute('/conference/app/'+name)},
      {kind:'application',tabId,tabName:name});
  });
  assert.deepStrictEqual({...routing.getConferenceRoute('/conference')},
    {kind:'home',tabId:null,tabName:null});
  assert.strictEqual(routing.resolveConferenceTabRoute(7),null);
  assert.strictEqual(routing.getConferenceRoute('/warehouse'),null);
  assert.strictEqual(routing.getConferenceRoute('/conference/app/unknown').kind,'invalid');
});


test('logical query parameters have one canonical routing owner',()=>{
  const routing=runtime('/preview/','/preview/','#/reservations/registration-requests?eventId=event-1&requestId=request-1');
  assert.strictEqual(routing.getLogicalQueryParam('eventId'),'event-1');
  assert.strictEqual(routing.getLogicalQueryParam('requestId'),'request-1');
  assert.strictEqual(routing.getLogicalQueryParam('missing'),null);
});

test('notification receipt removal preserves canonical request route identity',()=>{
  const routing=runtime('/preview/','/preview/','#/reservations/registration-requests?eventId=event-1&requestId=request-1&notificationOpen=11111111-1111-1111-1111-111111111111');
  assert.strictEqual(routing.removeLogicalQueryParam('notificationOpen'),true);
  assert.strictEqual(routing.getLogicalQueryParam('eventId'),'event-1');
  assert.strictEqual(routing.getLogicalQueryParam('requestId'),'request-1');
  assert.strictEqual(routing.getLogicalQueryParam('notificationOpen'),null);
});

test('an installed app remembers the last route and returns to it when launched without one',()=>{
  const origin='https://example.test',store={};
  function launch(hash,standalone){
    const listeners={},docListeners={};
    const window={location:{origin,pathname:'/app/',hash},history:{replaceState(_s,_t,url){const marker=url.indexOf('#');window.location.hash=marker>=0?url.slice(marker):'';}},
      matchMedia:()=>({matches:standalone}),localStorage:{getItem:k=>store[k]===undefined?null:store[k],setItem:(k,v)=>{store[k]=String(v);}},
      addEventListener:(name,fn)=>{listeners[name]=fn;},document:{currentScript:{src:origin+'/app/js/application-routing.js'},visibilityState:'visible',addEventListener:(name,fn)=>{docListeners[name]=fn;}}};
    vm.runInNewContext(source,{window,URL,Error,Object,String});
    return {window,listeners,docListeners};
  }
  const first=launch('#/conference/app/accommodation',true);first.window.document.visibilityState='hidden';first.docListeners.visibilitychange();
  assert.strictEqual(launch('',true).window.location.hash,'#/conference/app/accommodation');
  assert.strictEqual(launch('',false).window.location.hash,'');
  assert.strictEqual(launch('#/warehouse',true).window.location.hash,'#/warehouse');
  const home=launch('',true);home.window.location.hash='';home.listeners.pagehide();
  assert.strictEqual(launch('',true).window.location.hash,'');
});
