(function(global){
  'use strict';
  var LEVEL_NAMES=['بدون','قراءة','تشغيل'];
  var MODULES={
    conference:{label:'المؤتمرات',nounAll:'كل المؤتمرات',nounSome:'مؤتمرات محددة',noun:'مؤتمر',addLabel:'إضافة مؤتمر',resourceType:'conference',
      readHelp:'يفتح كل المؤتمرات ويشوف كل الأقسام من غير تعديل',operateHelp:'تسكين، أشخاص، مطعم، نقل، حسابات، وإنشاء مؤتمرات جديدة'},
    warehouse:{label:'المخازن',nounAll:'كل المخازن',nounSome:'مخازن محددة',noun:'مخزن',addLabel:'إضافة مخزن',resourceType:'store',
      readHelp:'يفتح كل المخازن ويشوف الأصناف والأرصدة من غير تعديل',operateHelp:'أصناف، أطراف، حركات مخزون، وإنشاء مخازن جديدة'},
    reservations:{label:'الحجوزات',nounAll:'كل الفعاليات',nounSome:'فعاليات محددة',noun:'فعالية',addLabel:'إضافة فعالية',resourceType:'event',
      readHelp:'يفتح كل الفعاليات ويشوف كل الأقسام من غير تعديل',operateHelp:'حجوزات، مدفوعات، حضور، تواصل، وإنشاء فعاليات جديدة'}
  };
  var SECTION_GROUPS={
    conference:[{label:'المؤتمر والإعدادات',keys:['access','settings','lifecycle','sync']},{label:'الأشخاص',keys:['people']},{label:'التسكين والتكييف',keys:['accommodation','air_conditioning']},{label:'المطعم',keys:['restaurant']},{label:'النقل',keys:['transport']},{label:'الحسابات المالية',keys:['accounts']},{label:'الكروت والتقارير',keys:['cards','reports','search']}],
    warehouse:[{label:'المخزن',keys:['store']},{label:'حركات المخزون',keys:['stock']},{label:'حسابات المستفيدين',keys:['account']},{label:'التقارير',keys:['reports']}],
    reservations:[{label:'الفعالية',keys:['event']},{label:'الحجوزات',keys:['booking']},{label:'المدفوعات',keys:['payment','credit']},{label:'الحضور',keys:['attendance']},{label:'التواصل',keys:['communication']},{label:'التشغيلات',keys:['operations']}]
  };
  var NOT_OFFERED={conference:{keys:['members','data'],codes:['conference.lifecycle.delete','conference.lifecycle.archive']}};
  var OTHER_GROUP_LABEL='أقسام أخرى';
  // Irreversible removals are their own section in every module, so full operation of a section never carries them silently.
  var DESTRUCTIVE_ACTIONS=['delete','void'],DESTRUCTIVE_GROUP_LABEL='حذف وإلغاء',DESTRUCTIVE_LEVEL_NAMES=['بدون',null,'مسموح'];
  var BASE_SECTION=0;
  var roleLabels={conference_manager:'مدير المؤتمر',people_manager:'مسؤول الأسماء',accommodation_manager:'مسؤول التسكين',restaurant_manager:'مسؤول المطعم',transport_manager:'مسؤول النقل',conference_viewer:'مشاهد',platform_owner:'صاحب الحساب'};
  var LOCK_NOTE='الصلاحيات دي للتشغيل بس. قبول الأجهزة وتفعيل الحسابات وإدارة الصلاحيات للمالك وحده.';
  var state=freshState('warehouse');
  var loadPromise=null,loadVersion=0;

  function freshState(moduleKey){return {moduleKey:moduleKey,selected:null,candidates:[],grants:[],roleAssignments:[],catalog:[],resources:[],status:'idle',candidatesStatus:'idle',query:'',message:'',busy:false,ownerConfirmed:false,scopeView:null,open:{}};}
  function service(){return global.ModulePermissionAdministrationService;}
  function cfg(){return MODULES[state.moduleKey];}
  function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function root(){return global.document&&global.document.getElementById('module_permission_administration_screen');}
  function levelKey(name){return state.moduleKey+'.module.'+name;}
  function active(permission,resourceType,resourceId){return state.grants.find(function(item){return item.active&&item.permissionKey===permission&&item.resourceType===resourceType&&item.resourceId===resourceId;})||null;}
  function moduleGrant(name){return active(levelKey(name),null,null);}
  function resourceName(resourceId){var item=state.resources.find(function(candidate){return candidate.resourceId===resourceId;});return item&&(item.displayName||item.name)||resourceId;}
  function isLevelPermission(code){return /\.module\.(access|read|operate|manage)$/.test(code);}

  function wideLevel(){return moduleGrant('operate')?2:moduleGrant('read')?1:0;}
  function itemGrants(resourceId){return state.grants.filter(function(item){return item.active&&item.resourceType===cfg().resourceType&&(resourceId==null||item.resourceId===resourceId);});}
  function itemIds(){var ids=[];itemGrants().forEach(function(item){if(ids.indexOf(item.resourceId)<0)ids.push(item.resourceId);});return ids.sort(function(a,b){return resourceName(a).localeCompare(resourceName(b),'ar');});}
  function currentScope(){return state.scopeView||(wideLevel()>0?'all':itemIds().length?'some':'all');}

  var sectionsCache={catalog:null,moduleKey:null,list:[]};
  function sections(){
    if(sectionsCache.catalog===state.catalog&&sectionsCache.moduleKey===state.moduleKey)return sectionsCache.list;
    var groups=(SECTION_GROUPS[state.moduleKey]||[]).map(function(group){return {label:group.label,keys:group.keys,view:[],operate:[]};});
    var destructive={label:DESTRUCTIVE_GROUP_LABEL,keys:[],view:[],operate:[],names:DESTRUCTIVE_LEVEL_NAMES};
    var other={label:OTHER_GROUP_LABEL,keys:[],view:[],operate:[]},hidden=NOT_OFFERED[state.moduleKey]||{keys:[],codes:[]};
    state.catalog.filter(function(item){return item.allowedScopeMode!=='module'&&item.allowedResourceType===cfg().resourceType;}).forEach(function(item){
      var parts=item.permissionKey.split('.'),key=parts[1],action=parts.slice(2).join('.');
      if(hidden.keys.indexOf(key)>=0||hidden.codes.indexOf(item.permissionKey)>=0)return;
      var target=DESTRUCTIVE_ACTIONS.indexOf(action)>=0?destructive:(groups.find(function(group){return group.keys.indexOf(key)>=0;})||other);
      (action==='view'?target.view:target.operate).push(item.permissionKey);
    });
    groups.push(destructive,other);
    sectionsCache={catalog:state.catalog,moduleKey:state.moduleKey,list:groups.filter(function(group){return group.view.length||group.operate.length;})};
    return sectionsCache.list;
  }
  function available(code){return state.catalog.some(function(item){return item.permissionKey===code&&item.allowedScopeMode!=='module'&&item.allowedResourceType===cfg().resourceType;});}
  function sectionCodes(section,level){var codes=[];if(level>=1)codes=codes.concat(section.view);if(level>=2)codes=codes.concat(section.operate);return codes.filter(available);}
  function hasItemGrant(code,resourceId){return !!active(code,cfg().resourceType,resourceId);}
  function sectionLevels(section){var levels=[0];if(section.view.filter(available).length)levels.push(1);if(section.operate.filter(available).length)levels.push(2);return levels;}
  function sectionState(section,resourceId){
    var view=section.view.filter(available),operate=section.operate.filter(available);
    var allView=view.every(function(code){return hasItemGrant(code,resourceId);}),allOperate=operate.every(function(code){return hasItemGrant(code,resourceId);});
    var anyOperate=operate.some(function(code){return hasItemGrant(code,resourceId);});
    var level=0;
    if(operate.length&&allOperate&&allView)level=2;else if(view.length&&allView&&!anyOperate)level=1;
    var granted=view.concat(operate).filter(function(code){return hasItemGrant(code,resourceId);});
    return {level:level,partial:granted.length!==sectionCodes(section,level).length};
  }

  function message(){return '<p class="mpx-message" id="mpx_message" role="status"'+(state.message?'':' hidden')+'>'+esc(state.message)+'</p>';}
  function setMessage(text){
    state.message=text;
    var node=root(),target=node&&node.querySelector('#mpx_message');
    if(!target)return;
    target.textContent=text;target.hidden=!text;
    target.classList.remove('mpx-pop');
    if(text){void target.offsetWidth;target.classList.add('mpx-pop');}
  }
  function setBusy(on){var node=root();if(node)node.classList.toggle('mpx-busy',on);}
  function scopeSwitch(){
    var scope=currentScope();
    return '<div class="mpx-scope" role="group" aria-label="نطاق الصلاحية"><button type="button" class="mpx-scope-option'+(scope==='all'?' on':'')+'" data-scope="all"><b>'+esc(cfg().nounAll)+'</b><span>القديم والجديد، من غير تحديد</span></button><button type="button" class="mpx-scope-option'+(scope==='some'?' on':'')+'" data-scope="some"><b>'+esc(cfg().nounSome)+'</b><span>كل '+esc(cfg().noun)+' بإعداده الخاص</span></button></div>';
  }
  function levelOption(level,title,help){
    var on=wideLevel()===level;
    return '<button type="button" class="mpx-option'+(on?' on':'')+'" data-wide-level="'+level+'"'+(state.ownerConfirmed?'':' disabled')+'><i class="mpx-dot" aria-hidden="true"></i><span><b>'+esc(title)+'</b><small>'+esc(help)+'</small></span></button>';
  }
  function wideBox(){
    var note=state.ownerConfirmed?'':'<p class="mpx-note">منح مستوى على كل '+esc(cfg().noun)+' للمالك وحده.</p>';
    return '<section class="mpx-box"><h4>يعمل إيه في '+esc(cfg().nounAll)+'؟</h4><p class="mpx-hint">بينطبق على الموجود وعلى أي '+esc(cfg().noun)+' يتضاف بعد كده.</p>'+'<div class="mpx-levels">'+levelOption(0,'مفيش وصول','الموديول مش ظاهر له')+levelOption(1,'قراءة فقط',cfg().readHelp)+levelOption(2,'تشغيل كامل',cfg().operateHelp)+'</div>'+note+'</section>';
  }
  function levelName(section,level){return section.names&&section.names[level]||LEVEL_NAMES[level];}
  function sectionRow(section,sectionIndex,resourceId){
    var info=sectionState(section,resourceId);
    var options=sectionLevels(section).map(function(level){return '<button type="button" class="mpx-seg-option'+(info.level===level?' on':'')+'" data-section-level="'+level+'" data-section="'+sectionIndex+'" data-resource="'+esc(resourceId)+'">'+levelName(section,level)+'</button>';}).join('');
    return '<div class="mpx-row"><span>'+esc(section.label)+(info.partial?' <em>مخصص</em>':'')+'</span><div class="mpx-seg">'+options+'</div></div>';
  }
  function itemSummary(resourceId){
    var tags=sections().map(function(section){var info=sectionState(section,resourceId);return info.level>0?'<span class="mpx-tag">'+esc(section.label)+': '+levelName(section,info.level)+'</span>':'';}).join('');
    return tags||'<span class="mpx-tag zero">مفيش صلاحيات</span>';
  }
  function itemCard(resourceId){
    var open=state.open[resourceId]===true;
    var body=sections().map(function(section,index){return sectionRow(section,index,resourceId);}).join('');
    return '<article class="mpx-item'+(open?' open':'')+(state.enterItem===resourceId?' mpx-enter':'')+'"><div class="mpx-item-head" data-toggle-item="'+esc(resourceId)+'" role="button" tabindex="0" aria-expanded="'+open+'"><div class="mpx-item-title"><b>'+esc(resourceName(resourceId))+'</b><div class="mpx-tags">'+itemSummary(resourceId)+'</div></div><button type="button" class="mpx-remove" data-remove-item="'+esc(resourceId)+'">إزالة</button><i class="mpx-chevron" aria-hidden="true"></i></div><div class="mpx-collapse"><div class="mpx-collapse-inner"><div class="mpx-item-body">'+body+'</div></div></div></article>';
  }
  function someBox(){
    var ids=itemIds(),wide=wideLevel();
    var options=state.resources.filter(function(item){return ids.indexOf(item.resourceId)<0;}).map(function(item){return '<option value="'+esc(item.resourceId)+'">'+esc(item.displayName||item.name)+'</option>';}).join('');
    var wideNote=wide>0?'<p class="mpx-note">الحساب عنده '+LEVEL_NAMES[wide]+' على '+esc(cfg().nounAll)+'. أي تخصيص هنا هيشيلها ويشتغل بالإعدادات المحددة.</p>':'';
    return '<section class="mpx-box"><h4>'+esc(cfg().nounSome)+'</h4><p class="mpx-hint">كل '+esc(cfg().noun)+' ليه مستوياته. افتحه عشان تعدّل.</p>'+wideNote+(ids.length?ids.map(itemCard).join(''):'<p class="mpx-note">لسه مفيش '+esc(cfg().nounSome)+'. أضف '+esc(cfg().noun)+' من تحت.</p>')+'<div class="mpx-add"><select id="mpx_add_item" aria-label="'+esc(cfg().addLabel)+'"><option value="">'+esc(cfg().addLabel)+'…</option>'+options+'</select><button type="button" class="btn btn-blue btn-sm" data-add-item>إضافة</button></div></section>';
  }
  function legacyRoles(){
    var assignments=state.roleAssignments.filter(function(item){return item.active;});
    if(!assignments.length)return '';
    return '<section class="mpx-box"><h4>أدوار قديمة ممنوحة</h4><p class="mpx-hint">أدوار اتمنحت قبل الشاشة دي. ممكن تزيلها.</p>'+assignments.map(function(item){return '<div class="mpx-row"><span>'+esc(roleLabels[item.roleCode]||item.roleCode)+' · '+esc(resourceName(item.scopeId))+'</span><button type="button" class="mpx-remove" data-role-revoke="'+esc(item.assignmentId)+'" data-role-code="'+esc(item.roleCode)+'" data-role-scope="'+esc(item.scopeId)+'">إزالة</button></div>';}).join('')+'</section>';
  }
  function candidateList(){
    if(state.candidatesStatus==='loading')return '<div class="ui-state settings-empty-state">جارٍ تحميل الحسابات المتاحة…</div>';
    if(state.candidatesStatus==='denied')return '<div class="ui-state settings-empty-state">ليس لديك صلاحية عرض حسابات في هذا النطاق.</div>';
    if(state.candidatesStatus==='error')return '<div class="ui-state settings-empty-state">تعذر تحميل الحسابات.</div>';
    if(!state.candidates.length)return '<div class="ui-state settings-empty-state">لا توجد حسابات متاحة في نطاق تفويضك.</div>';
    return '<div class="module-permission-candidates">'+state.candidates.map(function(item){return '<button type="button" class="module-permission-candidate'+(state.selected&&state.selected.userId===item.userId?' module-permission-candidate-selected':'')+'" aria-pressed="'+(!!state.selected&&state.selected.userId===item.userId)+'" data-module-candidate="'+esc(item.userId)+'"><strong>'+esc(item.displayName||item.email)+'</strong><span dir="ltr">'+esc(item.email)+'</span><small>'+esc(item.accountStatus)+'</small></button>';}).join('')+'</div>';
  }
  function moduleSelector(){
    return '<div class="module-permission-actions" aria-label="اختيار الموديول">'+Object.keys(MODULES).map(function(key){return '<button type="button" class="btn btn-sm '+(state.moduleKey===key?'btn-blue':'btn-gray')+'" data-module-permission-module="'+key+'">'+esc(MODULES[key].label)+'</button>';}).join('')+'</div>';
  }
  function details(){
    if(!state.selected)return '<div class="ui-state settings-empty-state">اختر حسابًا من القائمة لعرض صلاحياته.</div>';
    var scope=currentScope();
    return '<section class="module-permission-details"><header class="module-permission-user"><div><h3>'+esc(state.selected.displayName||state.selected.email)+'</h3><span dir="ltr">'+esc(state.selected.email)+'</span></div><strong>'+esc(state.selected.accountStatus)+'</strong></header>'+
      '<section class="mpx-box"><h4>يشتغل على إيه في '+esc(cfg().label)+'؟</h4>'+scopeSwitch()+'</section>'+
      '<div class="mpx-panel'+(state.enterPanel?' mpx-enter':'')+'">'+(scope==='all'?wideBox():someBox())+'</div>'+legacyRoles()+'<p class="mpx-lock">'+esc(LOCK_NOTE)+'</p></section>';
  }
  function html(){
    var title='<div class="settings-section-title">الأدوار والصلاحيات</div>';
    if(state.status==='loading')return '<section class="settings-section module-permission-screen">'+title+moduleSelector()+'<p>جارٍ التحقق من الإتاحة الآمنة…</p></section>';
    if(state.status==='denied')return '<section class="settings-section module-permission-screen">'+title+moduleSelector()+'<div class="ui-state settings-empty-state">هذه الشاشة غير متاحة للحساب الحالي.</div></section>';
    return '<section class="settings-section module-permission-screen">'+title+moduleSelector()+message()+'<div class="module-permission-layout"><aside><form id="module_permission_search"><label class="lbl" for="module_permission_query">فلترة بالاسم أو البريد الإلكتروني</label><div class="module-permission-search"><input id="module_permission_query" type="search" maxlength="160" value="'+esc(state.query)+'"><button class="btn btn-blue btn-sm" type="submit">تصفية</button></div></form>'+candidateList()+'</aside>'+details()+'</div></section>';
  }
  function paint(){var node=root();if(node){node.innerHTML=html();bind(node);state.enterPanel=false;state.enterItem=null;}}

  function bind(node){
    if(node.__mpxBound)return;
    node.__mpxBound=true;
    node.addEventListener('submit',function(event){if(event.target&&event.target.id==='module_permission_search'){event.preventDefault();search(node.querySelector('#module_permission_query').value);}});
    node.addEventListener('click',function(event){
      var target=event.target&&event.target.closest?event.target.closest('[data-module-permission-module],[data-module-candidate],[data-scope],[data-wide-level],[data-toggle-item],[data-remove-item],[data-section-level],[data-add-item],[data-role-revoke]'):null;
      if(!target||!node.contains(target))return;
      if(target.hasAttribute('data-remove-item')){event.stopPropagation();removeItem(target.getAttribute('data-remove-item'));return;}
      if(target.hasAttribute('data-module-permission-module'))selectModule(target.getAttribute('data-module-permission-module'));
      else if(target.hasAttribute('data-module-candidate'))select(target.getAttribute('data-module-candidate'));
      else if(target.hasAttribute('data-scope')){if(state.scopeView!==target.getAttribute('data-scope')||currentScope()!==target.getAttribute('data-scope')){state.scopeView=target.getAttribute('data-scope');state.enterPanel=true;paint();}}
      else if(target.hasAttribute('data-wide-level'))setWideLevel(Number(target.getAttribute('data-wide-level')));
      else if(target.hasAttribute('data-section-level'))setSectionLevel(target.getAttribute('data-resource'),Number(target.getAttribute('data-section')),Number(target.getAttribute('data-section-level')));
      else if(target.hasAttribute('data-add-item')){var picker=node.querySelector('#mpx_add_item');if(picker&&picker.value)addItem(picker.value);}
      else if(target.hasAttribute('data-role-revoke'))revokeRole(target);
      else if(target.hasAttribute('data-toggle-item')){var id=target.getAttribute('data-toggle-item'),card=target.closest('.mpx-item');state.open[id]=state.open[id]!==true;if(card){card.classList.toggle('open',state.open[id]);target.setAttribute('aria-expanded',String(state.open[id]));}}
    });
  }

  function grantStep(code){return {action:'grant',permission:code,resourceType:isLevelPermission(code)?null:cfg().resourceType,resourceId:null};}
  function revokeStep(grant){return {action:'revoke',permission:grant.permissionKey,resourceType:grant.resourceType,resourceId:grant.resourceId,grantId:grant.grantId};}
  function runStep(step){
    var input={action:step.action,targetUserId:state.selected.userId,permissionKey:step.permission,resourceType:step.resourceType,resourceId:step.resourceId,grantId:step.grantId||null};
    return isLevelPermission(step.permission)?service().foundationMutation(state.moduleKey,input):service().catalogMutation(state.moduleKey,input);
  }
  function markSelected(selector,attribute,value,scope){
    var node=scope||root();if(!node)return;
    node.querySelectorAll(selector).forEach(function(option){option.classList.toggle('on',option.getAttribute(attribute)===String(value));});
  }
  function runSteps(steps,doneMessage,optimistic){
    if(state.busy||!state.selected)return Promise.resolve(false);
    if(!steps.length)return Promise.resolve(true);
    state.busy=true;setBusy(true);setMessage('جارٍ الحفظ…');
    if(typeof optimistic==='function')optimistic();
    return steps.reduce(function(promise,step){return promise.then(function(ok){return ok?runStep(step).then(function(response){return response.ok;}):false;});},Promise.resolve(true)).then(function(ok){
      state.busy=false;setBusy(false);state.message=ok?doneMessage:'تعذر إكمال الحفظ. راجع الصلاحيات الحالية وحاول تاني.';return refreshGrants().then(function(){setMessage(state.message);return ok;});
    });
  }
  function itemSteps(resourceId,codes,present){
    return codes.filter(function(code){return !!hasItemGrant(code,resourceId)===present;}).map(function(code){return present?revokeStep(active(code,cfg().resourceType,resourceId)):{action:'grant',permission:code,resourceType:cfg().resourceType,resourceId:resourceId};});
  }
  function entrySteps(){
    var steps=[];
    if(!moduleGrant('access'))steps.push(grantStep(levelKey('access')));
    return steps;
  }
  function dropWideSteps(){
    var steps=[];
    ['read','operate'].forEach(function(name){var grant=moduleGrant(name);if(grant)steps.push(revokeStep(grant));});
    return steps;
  }
  function confirmDropWide(){return wideLevel()===0||global.confirm('الحساب عنده '+LEVEL_NAMES[wideLevel()]+' على '+cfg().nounAll+'. التخصيص هيشيلها ويشتغل بالإعدادات المحددة بس. تكمل؟');}

  function setWideLevel(level){
    if(!state.selected||!state.ownerConfirmed||level===wideLevel()&&level!==0)return Promise.resolve(false);
    var steps=[];
    if(level===0){
      var all=state.grants.filter(function(item){return item.active&&item.source!=='role';});
      if(!all.length)return Promise.resolve(true);
      if(!global.confirm('إلغاء كل صلاحيات هذا الحساب على '+cfg().label+'، بما فيها الإعدادات المحددة؟'))return Promise.resolve(false);
      all.forEach(function(grant){steps.push(revokeStep(grant));});
      return runSteps(steps,'اتحفظ: مفيش وصول للموديول.',function(){markSelected('[data-wide-level]','data-wide-level',0);});
    }
    var items=itemGrants();
    if(level===2&&!global.confirm('منح تشغيل كامل على '+cfg().nounAll+'؟ ده يشمل صلاحيات حساسة.'))return Promise.resolve(false);
    if(items.length&&!global.confirm('الإعدادات المحددة لـ'+cfg().nounSome+' هتتشال لأن المستوى الجديد بيغطيها. تكمل؟'))return Promise.resolve(false);
    steps=entrySteps();
    var want=level===2?'operate':'read',drop=level===2?'read':'operate';
    if(!moduleGrant(want))steps.push(grantStep(levelKey(want)));
    if(moduleGrant(drop))steps.push(revokeStep(moduleGrant(drop)));
    items.forEach(function(grant){steps.push(revokeStep(grant));});
    state.scopeView='all';
    return runSteps(steps,level===2?'اتحفظ: تشغيل كامل على '+cfg().nounAll+'.':'اتحفظ: قراءة فقط على '+cfg().nounAll+'.',function(){markSelected('[data-wide-level]','data-wide-level',level);});
  }
  function specificPrelude(){
    if(!confirmDropWide())return null;
    return dropWideSteps().concat(entrySteps());
  }
  function addItem(resourceId){
    var prelude=specificPrelude();
    if(!prelude)return Promise.resolve(false);
    var base=sections()[BASE_SECTION];
    if(!base)return Promise.resolve(false);
    state.open[resourceId]=true;state.enterItem=resourceId;
    return runSteps(prelude.concat(itemSteps(resourceId,sectionCodes(base,1),false)),'اتضاف '+cfg().noun+'.');
  }
  function removeItem(resourceId){
    var grants=itemGrants(resourceId);
    if(!grants.length||!global.confirm('إزالة كل صلاحيات الحساب على '+resourceName(resourceId)+'؟'))return Promise.resolve(false);
    return runSteps(grants.map(revokeStep),'اتشالت صلاحيات '+resourceName(resourceId)+'.');
  }
  function setSectionLevel(resourceId,sectionIndex,level){
    var section=sections()[sectionIndex];
    if(!section||sectionState(section,resourceId).level===level&&!sectionState(section,resourceId).partial)return Promise.resolve(false);
    var prelude=specificPrelude();
    if(!prelude)return Promise.resolve(false);
    var desired=sectionCodes(section,level),all=section.view.concat(section.operate).filter(available);
    var steps=prelude;
    if(sectionIndex===BASE_SECTION&&level===0){
      if(!global.confirm('إلغاء '+section.label+' هيشيل كل صلاحيات الحساب على '+resourceName(resourceId)+'. تكمل؟'))return Promise.resolve(false);
      return runSteps(prelude.concat(itemGrants(resourceId).map(revokeStep)),'اتشالت صلاحيات '+resourceName(resourceId)+'.');
    }
    steps=steps.concat(itemSteps(resourceId,all.filter(function(code){return desired.indexOf(code)<0;}),true));
    steps=steps.concat(itemSteps(resourceId,desired,false));
    if(level>0&&sectionIndex!==BASE_SECTION)steps=steps.concat(itemSteps(resourceId,sectionCodes(sections()[BASE_SECTION],1),false));
    return runSteps(steps,'اتحفظ: '+section.label+' — '+LEVEL_NAMES[level]+'.',function(){var row=root()&&root().querySelector('[data-section="'+sectionIndex+'"][data-resource="'+resourceId+'"]');if(row)markSelected('[data-section-level]','data-section-level',level,row.parentNode);});
  }
  function revokeRole(button){
    if(state.busy||!state.selected||!global.confirm('تأكيد إلغاء هذا الدور؟'))return Promise.resolve(false);
    state.busy=true;
    return service().roleMutation({action:'role_revoke',targetUserId:state.selected.userId,roleCode:button.getAttribute('data-role-code'),resourceId:button.getAttribute('data-role-scope'),assignmentId:button.getAttribute('data-role-revoke'),revocationReason:'إلغاء الدور من إدارة المنصة'}).then(function(response){
      state.busy=false;state.message=response.ok?'اتحفظ التغيير.':'تعذر تنفيذ التغيير.';paint();return response.ok?refreshGrants():false;
    });
  }

  function loadModule(){
    if(loadPromise)return loadPromise;
    var moduleKey=state.moduleKey,version=++loadVersion,selected=state.selected;
    state.status='loading';paint();
    var pending=service().probeAvailability(moduleKey).then(function(response){
      if(!response.ok)throw response.error||{code:'MODULE_PERMISSION_ADMINISTRATION_DENIED'};
      var catalog=response.data.catalog;
      var resourcesPromise=service().listResources(moduleKey,MODULES[moduleKey].resourceType).then(function(result){if(!result.ok)throw result.error||{code:'RESOURCE_LIST_FAILED'};return result.data.resources;});
      var grantsPromise=selected?service().listGrants(moduleKey,selected.userId):Promise.resolve({ok:true,data:{grants:[],roleAssignments:[]}});
      return Promise.all([resourcesPromise,grantsPromise]).then(function(results){
        if(!results[1].ok)throw results[1].error||{code:'GRANT_LIST_FAILED'};
        if(version!==loadVersion||moduleKey!==state.moduleKey)return false;
        state.catalog=catalog;state.resources=results[0];state.grants=results[1].data.grants||[];state.roleAssignments=results[1].data.roleAssignments||[];
        state.ownerConfirmed=response.data.ownerConfirmed===true;state.status='ready';state.message='';paint();
        return loadCandidates('');
      });
    }).catch(function(){
      if(version!==loadVersion||moduleKey!==state.moduleKey)return false;
      state.catalog=[];state.resources=[];state.grants=[];state.roleAssignments=[];state.ownerConfirmed=false;state.status='denied';paint();return false;
    }).then(function(result){if(loadPromise===pending)loadPromise=null;return result;});
    loadPromise=pending;
    return pending;
  }
  function activate(){paint();return state.status==='idle'?loadModule():Promise.resolve(true);}
  function initialize(){return loadModule();}
  function selectModule(moduleKey){
    if(!service().isSupportedModule(moduleKey)||moduleKey===state.moduleKey)return Promise.resolve(moduleKey===state.moduleKey);
    var selected=state.selected;
    loadVersion+=1;loadPromise=null;state=freshState(moduleKey);state.selected=selected;paint();return loadModule();
  }
  function loadCandidates(query){
    state.query=String(query||'').slice(0,160);state.candidatesStatus='loading';paint();
    return service().searchCandidates(state.moduleKey,state.query).then(function(response){
      state.candidatesStatus=response.ok?'loaded':response.status==='denied'?'denied':'error';
      state.candidates=response.ok?response.data.candidates:[];
      if(!state.candidates.some(function(item){return state.selected&&item.userId===state.selected.userId;})){state.selected=null;state.grants=[];state.roleAssignments=[];}
      paint();return response.ok;
    });
  }
  function search(query){if(state.status!=='ready'||state.busy)return Promise.resolve(false);state.selected=null;state.grants=[];state.roleAssignments=[];return loadCandidates(query);}
  function select(userId){state.selected=state.candidates.find(function(item){return item.userId===userId;})||null;state.grants=[];state.roleAssignments=[];state.scopeView=null;state.open={};state.message='جارٍ تحميل الصلاحيات…';paint();return refreshGrants();}
  function refreshGrants(){
    if(!state.selected)return Promise.resolve(false);
    return service().listGrants(state.moduleKey,state.selected.userId).then(function(response){
      state.message=response.ok?state.message==='جارٍ تحميل الصلاحيات…'?'':state.message:'تعذر تحميل الصلاحيات.';
      state.grants=response.ok?response.data.grants||[]:[];state.roleAssignments=response.ok?response.data.roleAssignments||[]:[];
      paint();return response.ok;
    });
  }
  function getNavigationState(){return {status:state.status,available:state.status==='ready'};}
  global.ModulePermissionAdministrationUI=Object.freeze({renderSection:function(){return '<div id="module_permission_administration_screen">'+html()+'</div>';},initialize:initialize,activate:activate,selectModule:selectModule,search:search,select:select,refreshGrants:refreshGrants,setWideLevel:setWideLevel,setSectionLevel:setSectionLevel,addItem:addItem,removeItem:removeItem,getNavigationState:getNavigationState});
})(window);
