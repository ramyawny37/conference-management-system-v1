// ═══════════════════════════════════════════════════════
// DATA
// ═══════════════════════════════════════════════════════
function normalizeAppData(){
  // Wrapper function
  normalizeAppData_core();
  // UI Updates
  updateLogoText();
  refreshPeopleDatalist();
}

function addActivityLog(action,title,options){
  var conference=getCurrentConference();
  if(!conference)return null;
  options=options||{};
  if(options.section==='accommodation'&&!requireAccommodationMutation())return null;
  conference.activityLog=Array.isArray(conference.activityLog)?conference.activityLog:[];
  var entry={
    id:uid(),
    action:action||'unknown',
    title:title||'عملية غير محددة',
    details:options.details||'',
    section:options.section||'general',
    entityType:options.entityType||'',
    entityId:options.entityId||'',
    createdAt:new Date().toISOString()
  };
  conference.activityLog.unshift(entry);
  if(conference.activityLog.length>1000)conference.activityLog.length=1000;
  if(!save())return null;
  if(ge('activityLogList'))renderActivityLog();
  return entry;
}

// ═══════════════════════════════════════════════════════
// NEW DATA ACCESS HELPERS (v2.1)
// ═══════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════
// NEW DATA ACCESS HELPERS (v3.0)
// ═══════════════════════════════════════════════════════

function setCurrentConference(confObj){
  if(!confObj) return;
  normalizeConference(confObj);
  var linked=typeof getCanonicalConferenceCoreLink==='function'&&getCanonicalConferenceCoreLink(confObj.id);
  if(linked){
    var state=window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceCoreState==='function'?window.PlatformIntegration.getConferenceCoreState(confObj.id):null;
    updateLogoText();
    DAYS=parseInt(state&&state.core&&state.core.days,10)||1;
    return;
  }
  var conf = confObj.conf || {name:'المؤتمر',startDate:'',endDate:'',days:1};
  updateLogoText();
  DAYS = conf.days || 1;
}
function saveTemplate(){
  var name = prompt('أدخل اسم القالب:','قالب '+new Date().toISOString().slice(0,10));
  if(!name) return;
  updateCurrentConferenceData();
  var conferenceTemplate={id:uid(),name:name,createdAt:new Date().toISOString(),data:deepClone(getCurrentConference())};
  return saveTemplateOnly({conferenceTemplateId:conferenceTemplate.id,
    action:'upsert',payload:conferenceTemplate}).then(function(){
    renderSettings();
    showToast('✅ تم حفظ القالب');
    return true;
  },function(){return false;});
}
function restoreStoredCanonicalConference(record){
  var service=window.ConferenceCanonicalBundle;
  var document=record&&record.data;
  if(!service||!document||document.type!=='conference-canonical-bundle'){
    showToast('❌ هذا السجل القديم ليس حزمة مؤتمر مركزية قابلة للاستعادة.','error');
    return Promise.resolve(false);
  }
  var bundle;
  try{bundle=service.parse(JSON.stringify(document));}
  catch(error){
    showToast('❌ صيغة حزمة المؤتمر غير متوافقة.','error');
    return Promise.resolve(false);
  }
  return service.validate(bundle,{mode:'new'}).then(function(result){
    if(!result||result.valid!==true)throw new Error('CONFERENCE_BUNDLE_VALIDATION_FAILED');
    return service.restore(bundle,{mode:'new'});
  }).then(function(){
    showToast('✅ تم استعادة حزمة المؤتمر المركزية');
    setTimeout(function(){window.location.reload();},900);
    return true;
  }).catch(function(error){
    console.error('تعذر استعادة حزمة المؤتمر المركزية المحفوظة:',error);
    showToast('❌ تعذر استعادة حزمة المؤتمر المركزية.','error');
    return false;
  });
}
function restoreBackup(id){
  var backup = null;
  var backups = appData.backups || [];
  for (var i = 0; i < backups.length; i++) {
    if (backups[i].id === id) {
      backup = backups[i];
      break;
    }
  }
  if(!backup) return Promise.resolve(false);
  return restoreStoredCanonicalConference(backup);
}
function restoreArchive(id){
  var archive = null;
  var archives = appData.archives || [];
  for (var i = 0; i < archives.length; i++) {
    if (archives[i].id === id) {
      archive = archives[i];
      break;
    }
  }
  if(!archive) return Promise.resolve(false);
  return restoreStoredCanonicalConference(archive);
}
function getCanonicalConferenceCoreLink(localConferenceId){
  var conferenceId=String(localConferenceId||'').trim();
  return conferenceId?{remoteConferenceId:conferenceId}:null;
}
function refreshCanonicalConferenceCorePresentation(localConferenceId){
  var current=getCurrentConference();
  if(!current||String(current.id)!==String(localConferenceId||''))return;
  setCurrentConference(current);
  syncCurrentConferenceRefs();
  if(typeof invalidateConferenceTabHydration==='function')invalidateConferenceTabHydration(localConferenceId);
  if(typeof renderTab==='function')renderTab(currentTab);
}
function hydrateCanonicalConferenceCore(localConferenceId,options){
  options=options||{};
  var link=getCanonicalConferenceCoreLink(localConferenceId);
  if(!link||!link.remoteConferenceId){
    return Promise.resolve({status:'local_only'});
  }
  var integration=window.PlatformIntegration;
  if(!integration||typeof integration.hydrateConferenceCore!=='function'){
    return Promise.reject({code:'CANONICAL_CONFERENCE_CORE_UNAVAILABLE'});
  }
  return integration.hydrateConferenceCore(
    String(localConferenceId),String(link.remoteConferenceId)
  ).then(function(result){
    if(options.deferRender!==true)refreshCanonicalConferenceCorePresentation(localConferenceId);
    return result;
  }).catch(function(error){
    if(options.silent!==true&&typeof showToast==='function'){
      showToast('تعذر تحميل بيانات المؤتمر المحدثة.','error');
    }
    throw error;
  });
}
function hydrateCanonicalConferenceParticipations(localConferenceId,options){
  options=options||{};
  var link=getCanonicalConferenceCoreLink(localConferenceId);
  if(!link||!link.remoteConferenceId)return Promise.resolve({status:'local_only'});
  var integration=window.PlatformIntegration;
  if(!integration||typeof integration.hydrateConferenceParticipations!=='function'){
    return Promise.reject({code:'CANONICAL_CONFERENCE_PARTICIPATIONS_UNAVAILABLE'});
  }
  return integration.hydrateConferenceParticipations(String(localConferenceId),String(link.remoteConferenceId)).then(function(result){
    var current=getCurrentConference();
    if(options.deferRender!==true&&current&&String(current.id)===String(localConferenceId)&&typeof renderTab==='function'){
      if(typeof invalidateConferenceTabHydration==='function')invalidateConferenceTabHydration(localConferenceId);
      renderTab(currentTab);
    }
    return result;
  }).catch(function(error){
    if(options.silent!==true&&typeof showToast==='function')showToast('تعذر تحميل بيانات المشاركين المحدثة.','error');
    throw error;
  });
}
function hydrateCanonicalConferenceBranding(localConferenceId,options){
  options=options||{};
  var link=getCanonicalConferenceCoreLink(localConferenceId);
  if(!link||!link.remoteConferenceId)return Promise.resolve({status:'local_only'});
  var integration=window.PlatformIntegration;
  if(!integration||typeof integration.hydrateConferenceBranding!=='function')return Promise.reject({code:'CANONICAL_CONFERENCE_BRANDING_UNAVAILABLE'});
  return integration.hydrateConferenceBranding(String(localConferenceId),String(link.remoteConferenceId)).then(function(result){
    var banner=result&&result.branding&&result.branding.banner||'';
    return prepareConferenceBannerForHeader(banner,result&&result.branding&&result.branding.primaryColor).then(function(prepared){
      integration.setConferenceBrandingPreparedBanner(localConferenceId,prepared);
      return integration.getConferenceBrandingState(localConferenceId);
    });
  }).then(function(result){
    var current=getCurrentConference();
    if(current&&String(current.id)===String(localConferenceId)){
      conferenceBrandingDraft=getConferenceBrandingSettings(current);
      if(options.deferRender!==true&&currentTab===6&&typeof renderSettings==='function')renderSettings();
      if(options.deferRender!==true&&currentTab===4&&typeof renderCards==='function')renderCards();
    }
    return result;
  }).catch(function(error){
    if(options.silent!==true&&typeof showToast==='function')showToast('تعذر تحميل هوية المؤتمر المحدثة.','error');
    throw error;
  });
}
function hydrateCanonicalConferenceActivity(localConferenceId,options){
  options=options||{};
  var link=getCanonicalConferenceCoreLink(localConferenceId),integration=window.PlatformIntegration;
  if(!link||!link.remoteConferenceId)return Promise.resolve({status:'local_only'});
  if(!integration||typeof integration.hydrateConferenceActivity!=='function')return Promise.reject({code:'CANONICAL_CONFERENCE_ACTIVITY_UNAVAILABLE'});
  return integration.hydrateConferenceActivity(String(localConferenceId),String(link.remoteConferenceId)).then(function(result){var current=getCurrentConference();if(options.deferRender!==true&&current&&String(current.id)===String(localConferenceId)&&currentTab===6)renderActivityLog();if(typeof integration.startConferenceChangeWatch==='function')integration.startConferenceChangeWatch(String(localConferenceId),String(link.remoteConferenceId));return result}).catch(function(error){if(options.silent!==true&&typeof showToast==='function')showToast('تعذر تحميل سجل العمليات.','error');throw error});
}
function captureCanonicalConferenceTabViewState(){
  var scrollTop=typeof window!=='undefined'&&window.pageYOffset||0,active=typeof document!=='undefined'?document.activeElement:null,activeId=active&&active.id||'',start=null,end=null;
  try{if(activeId&&typeof active.selectionStart==='number'){start=active.selectionStart;end=active.selectionEnd;}}catch(error){}
  return function(){
    if(typeof window!=='undefined'&&typeof window.scrollTo==='function'&&scrollTop)window.scrollTo(0,scrollTop);
    if(!activeId||typeof document==='undefined')return;
    var field=document.getElementById(activeId);
    if(field&&field!==document.activeElement&&typeof field.focus==='function'){try{field.focus({preventScroll:true});if(start!==null&&typeof field.setSelectionRange==='function')field.setSelectionRange(start,end);}catch(error){}}
  };
}
var canonicalSilentRefreshFlight=null;
// Re-reads the open conference in the background; the visible tab is redrawn in place, never replaced by a loading screen.
function refreshCurrentCanonicalConferenceSilently(){
  var current=getCurrentConference();
  if(!current||!getCanonicalConferenceCoreLink(current.id))return Promise.resolve(false);
  if(canonicalSilentRefreshFlight)return canonicalSilentRefreshFlight;
  canonicalSilentRefreshFlight=refreshCanonicalConferenceOperationalDependencies(String(current.id),conferenceTabHydrationGeneration).then(function(){return true;},function(){return false;}).then(function(value){canonicalSilentRefreshFlight=null;return value;});
  return canonicalSilentRefreshFlight;
}
var canonicalHouseDirectorySignature=null;
if(window.addEventListener)window.addEventListener('conference-house-directory-change',function(event){
  var detail=event&&event.detail||{},signature=JSON.stringify(detail.houses||[]),previous=canonicalHouseDirectorySignature;
  canonicalHouseDirectorySignature=signature;
  if(previous===null||previous===signature)return;
  var current=getCurrentConference();
  if(!current||!getCanonicalConferenceCoreLink(current.id))return;
  if(currentTab===6){invalidateConferenceTabHydration(current.id,[0,1,2,3,4,5]);return;}
  refreshCurrentCanonicalConferenceSilently();
});
function startCanonicalConferenceLiveSync(localConferenceId){
  var link=getCanonicalConferenceCoreLink(localConferenceId),integration=window.PlatformIntegration,houses=window.CanonicalConferenceHouses;
  if(!link||!link.remoteConferenceId)return false;
  if(integration&&typeof integration.startConferenceChangeWatch==='function')integration.startConferenceChangeWatch(String(localConferenceId),String(link.remoteConferenceId));
  if(houses&&typeof houses.hydrate==='function'&&canonicalHouseDirectorySignature===null)Promise.resolve().then(function(){return houses.hydrate();}).then(function(directory){if(canonicalHouseDirectorySignature===null)canonicalHouseDirectorySignature=JSON.stringify(directory&&directory.houses||[]);},function(){});
  return true;
}
var canonicalResumeRefreshAt=0;
function refreshCanonicalConferenceOnResume(){
  var now=Date.now();
  if(document.visibilityState&&document.visibilityState!=='visible')return;
  if(now-canonicalResumeRefreshAt<20000)return;
  canonicalResumeRefreshAt=now;
  refreshCurrentCanonicalConferenceSilently();
}
if(window.addEventListener){window.addEventListener('pageshow',refreshCanonicalConferenceOnResume);window.addEventListener('online',refreshCanonicalConferenceOnResume);}
if(document.addEventListener)document.addEventListener('visibilitychange',refreshCanonicalConferenceOnResume);
if(window.addEventListener)window.addEventListener('platform-conference-source-change',function(event){var detail=event&&event.detail||{},current=getCurrentConference();if(!current||String(current.id)!==String(detail.localConferenceId||''))return;refreshCurrentCanonicalConferenceSilently();});
function hydrateCanonicalConferenceAccommodation(localConferenceId,options){
  options=options||{};
  var link=getCanonicalConferenceCoreLink(localConferenceId);
  if(!link||!link.remoteConferenceId)return Promise.resolve({status:'local_only'});
  var integration=window.PlatformIntegration;
  if(!integration||typeof integration.hydrateConferenceAccommodation!=='function')return Promise.reject({code:'CANONICAL_CONFERENCE_ACCOMMODATION_UNAVAILABLE'});
  if(!window.CanonicalConferenceFinance||typeof window.CanonicalConferenceFinance.hydrate!=='function')return Promise.reject({code:'CANONICAL_CONFERENCE_FINANCE_UNAVAILABLE'});
  return Promise.all([
    integration.hydrateConferenceAccommodation(String(localConferenceId),String(link.remoteConferenceId)),
    integration.hydrateConferenceAirConditioning(String(localConferenceId),String(link.remoteConferenceId)),
    window.CanonicalConferenceFinance.hydrate(String(localConferenceId),String(link.remoteConferenceId))
  ]).then(function(results){return results[0];}).then(function(result){
    startCanonicalConferenceLiveSync(localConferenceId);
    var current=getCurrentConference();
    if(options.deferRender!==true&&current&&String(current.id)===String(localConferenceId)){
      if(currentTab===0&&typeof renderAccommodation==='function')renderAccommodation();
      if(currentTab===2&&typeof renderAccounts==='function')renderAccounts();
      if(currentTab===6&&typeof renderSettings==='function')renderSettings();
    }
    return result;
  }).catch(function(error){
    if(options.silent!==true&&typeof showToast==='function')showToast('تعذر تحميل بيانات التسكين المحدثة.','error');
    throw error;
  });
}
// Air conditioning and finance follow the accommodation state; used when the accommodation snapshot itself is already fresh.
function hydrateCanonicalConferenceAccommodationDependents(localConferenceId){
  var link=getCanonicalConferenceCoreLink(localConferenceId),integration=window.PlatformIntegration;
  if(!link||!link.remoteConferenceId)return Promise.resolve({status:'local_only'});
  if(!integration||typeof integration.hydrateConferenceAirConditioning!=='function'||!window.CanonicalConferenceFinance||typeof window.CanonicalConferenceFinance.hydrate!=='function')return Promise.reject({code:'CANONICAL_CONFERENCE_FINANCE_UNAVAILABLE'});
  return Promise.all([integration.hydrateConferenceAirConditioning(String(localConferenceId),String(link.remoteConferenceId)),window.CanonicalConferenceFinance.hydrate(String(localConferenceId),String(link.remoteConferenceId))]);
}
function hydrateCanonicalConferenceTransport(localConferenceId,options){
  options=options||{};
  if(!window.CanonicalConferenceTransport||!window.CanonicalConferenceTransport.isLinked(localConferenceId))return Promise.resolve({status:'local_only'});
  return window.CanonicalConferenceTransport.hydrate(String(localConferenceId)).then(function(result){var current=getCurrentConference();if(options.deferRender!==true&&current&&String(current.id)===String(localConferenceId)&&currentTab===1&&typeof renderTransports==='function')renderTransports();return result;}).catch(function(error){if(options.silent!==true&&typeof showToast==='function')showToast('تعذر تحميل بيانات المواصلات المعتمدة.','error');throw error;});
}
function hydrateCanonicalConferenceRestaurant(localConferenceId,options){
  options=options||{};
  if(!window.CanonicalConferenceRestaurant||!window.CanonicalConferenceRestaurant.isLinked(localConferenceId))return Promise.resolve({status:'local_only'});
  return window.CanonicalConferenceRestaurant.hydrate(String(localConferenceId)).then(function(result){var current=getCurrentConference();if(options.deferRender!==true&&current&&String(current.id)===String(localConferenceId)&&currentTab===2&&typeof renderAccounts==='function')renderAccounts();return result;}).catch(function(error){if(options.silent!==true&&typeof showToast==='function')showToast('تعذر تحميل بيانات المطعم المعتمدة.','error');throw error;});
}
function completeCurrentConference(){
  var conference = getCurrentConference();
  if(!conference) return;
  var link=getCanonicalConferenceCoreLink(conference.id);
  if(link){
    var integration=window.PlatformIntegration;
    if(!integration||!integration.getConferenceCoreState(conference.id)||
      window.navigator&&window.navigator.onLine===false){
      showToast('تعذر إنهاء المؤتمر دون اتصال بالخادم.','error');
      return false;
    }
    return integration.mutateConferenceCore(conference.id,{
      name:conference.name,
      startDate:conference.startDate,
      endDate:conference.endDate,
      status:'completed'
    }).then(function(){
      appData.currentConferenceId=null;
      showSelectConferenceModal();
      return true;
    }).catch(function(){
      showToast('تعذر إنهاء المؤتمر. أعد المحاولة.','error');
      return false;
    });
  }
  conference.status = 'completed';
  conference.completedAt = new Date().toISOString();
  appData.currentConferenceId = null;
  if(!save())return false;
  showSelectConferenceModal();
  return true;
}

function deleteCurrentConference(){
  updateCurrentConferenceData();
  var current = getCurrentConference();
  if(!current) return;
  var displayName = current.name || ((current.conf || {}).name) || 'المؤتمر';
  if(!confirm('هل أنت متأكد من حذف المؤتمر "'+displayName+'"؟ سيتم حذف جميع بياناته المرتبطة نهائيًا.')) return;

  var conferences = appData.conferences || [];
  var removedIndex = -1;
  for (var i = 0; i < conferences.length; i++) {
    if (conferences[i].id === current.id) {
      removedIndex = i;
      break;
    }
  }
  if (removedIndex === -1) return;

  conferences.splice(removedIndex, 1);

  if (appData.trash && Array.isArray(appData.trash.rooms)) {
    appData.trash.rooms = appData.trash.rooms.filter(function(item) {
      var payload = item.payload || {};
      return payload.conferenceId !== current.id;
    });
  }

  appData.currentConferenceId = null;
  if(!save())return false;
  showSelectConferenceModal();
  showToast('🗑️ تم حذف المؤتمر');
  return true;
}

function moveTemplateToTrash(id){
  var target = null;
  (appData.templates || []).forEach(function(t){ if (!target && t.id === id) target = t; });
  if (!target) return;
  if (!confirm('حذف القالب؟ يمكن استعادته من سلة المحذوفات.')) return;
  return saveTemplateOnly({conferenceTemplateId:id,action:'delete'}).then(function(){
    if(window.ConferenceTemplateHousesEditor){
      window.ConferenceTemplateHousesEditor.handleTemplateDeleted(id);
    }
    renderSettings();
    showToast('🗑️ تم نقل القالب إلى سلة المحذوفات');
    return true;
  },function(){return false;});
}



function restoreTrashItem(type, trashId){
  var list = (appData.trash && appData.trash[type]) || [];
  var item = null;
  list.forEach(function(x){ if (!item && x.id === trashId) item = x; });
  if (!item) return;

  if(type==='templates'||type==='houseTemplates'){
    var templateType=type==='templates'?'conference':'house';
    var templateId=String(item.payload&&item.payload.id||'');
    if(!templateId)return false;
    return window.CanonicalTemplateLibrary.mutate(
      templateType,templateId,'upsert',deepClone(item.payload)
    ).then(function(){
      renderSettings();renderTab(currentTab);
      showToast('✅ تم الاسترجاع من سلة المحذوفات');
      return true;
    },function(){return false;});
  }

  if (type === 'archives') appData.archives.push(item.payload);
  else if (type === 'backups') appData.backups.push(item.payload);
  else if (type === 'rooms') {
    var payload = item.payload || {};
    var conf = null;
    (appData.conferences || []).forEach(function(c){ if (!conf && c.id === payload.conferenceId) conf = c; });
    if (!conf) { alert('تعذر استرجاع الغرفة: المؤتمر غير موجود.'); return; }
    var house = null;
    (conf.houses || []).forEach(function(h){ if (!house && h.id === payload.houseId) house = h; });
    if (!house) {
      house = { id: payload.houseId || uid(), name: payload.houseName || 'بيت', description: '', floors: [] };
      conf.houses = conf.houses || [];
      conf.houses.push(house);
    }
    var floor = null;
    (house.floors || []).forEach(function(f){ if (!floor && f.id === payload.floorId) floor = f; });
    if (!floor) {
      floor = { id: payload.floorId || uid(), name: payload.floorName || 'دور', rooms: [] };
      house.floors = house.floors || [];
      house.floors.push(floor);
    }
    floor.rooms = floor.rooms || [];
    var roomClone = deepClone(payload.room || {});
    if (!roomClone.id) roomClone.id = uid();
    floor.rooms.push(roomClone);
  }

  appData.trash[type] = removeByIdFromArray(appData.trash[type], trashId);
  if(!save())return false;
  renderSettings();
  renderTab(currentTab);
  showToast('✅ تم الاسترجاع من سلة المحذوفات');
}

function purgeTrashItem(type, trashId){
  if (!confirm('حذف نهائي من سلة المحذوفات؟ لا يمكن التراجع.')) return;
  appData.trash[type] = removeByIdFromArray((appData.trash || {})[type] || [], trashId);
  if(!save())return false;
  renderSettings();
  showToast('🗑️ تم الحذف النهائي');
}

// ═══════════════════════════════════════════════════════
// PERSIST
// ═══════════════════════════════════════════════════════
function exportJsonFile(){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  var conference=getCurrentConference();
  if(!conference||!window.ConferenceCanonicalBundle)return false;
  return window.ConferenceCanonicalBundle.download(conference.id).then(function(){
    showToast('✅ تم تصدير JSON');
  }).catch(function(error){
    console.error('تعذر تصدير حزمة المؤتمر المركزية:',error);
    showToast('❌ تعذر تصدير بيانات المؤتمر من الخادم.','error');
  });
}

var memberActivationDiagnosticState={
  trace:[],currentStage:null,exceptionStage:null,settingsResolved:false
};
var currentConferenceRuntimeActivationDecision=null;
function prepareCanonicalConferenceApplicationEntry(options){
  options=options||{};
  var previousPathname=getPlatformShellPathname();
  var conferenceRoute=getCanonicalConferenceRoute();
  var requestedTabId=null;
  var routePublished=false;
  if(options.enterApplication===true){
    requestedTabId=getStoredLastTab();
    if(requestedTabId===null)requestedTabId=0;
    routePublished=setConferenceApplicationPathname(
      requestedTabId,{push:true}
    )===true;
    conferenceRoute={kind:'application',tabId:requestedTabId};
  }else if(conferenceRoute&&conferenceRoute.kind==='application'){
    requestedTabId=conferenceRoute.tabId;
  }
  return {
    route:conferenceRoute,
    tabId:requestedTabId,
    previousPathname:previousPathname,
    routePublished:routePublished
  };
}
function rollbackCanonicalConferenceApplicationEntry(entry){
  if(!entry||entry.routePublished!==true||!entry.previousPathname)return false;
  return replacePlatformShellPathname(entry.previousPathname);
}
function traceMemberActivation(stage,status,reason){
  memberActivationDiagnosticState.currentStage=String(stage||'unknown');
  memberActivationDiagnosticState.trace.push({
    at:new Date().toISOString(),stage:memberActivationDiagnosticState.currentStage,
    status:String(status||'reached'),reason:reason?String(reason):null
  });
  memberActivationDiagnosticState.trace=
    memberActivationDiagnosticState.trace.slice(-30);
}
function getMemberActivationDiagnostics(){
  return deepClone(memberActivationDiagnosticState);
}
function runMemberActivationStep(stage,callback){
  traceMemberActivation(stage,'entered',null);
  try{
    var value=callback();
    traceMemberActivation(stage,'completed',null);
    return {ok:true,value:value};
  }catch(error){
    memberActivationDiagnosticState.exceptionStage=stage;
    traceMemberActivation(stage,'exception',error&&error.name||'Error');
    return {ok:false,value:null};
  }
}
function runMemberActivationRenderStep(stage,callback){
  var outcome=runMemberActivationStep(stage,callback);
  if(!outcome.ok){
    // Rendering is not an authorization or conference-identity boundary.
    // Preserve the diagnostic failure; never roll back an authorized conference.
    if(window.console&&typeof window.console.error==='function'){
      window.console.error('CONFERENCE_RENDER_FAILED:',stage);
    }
  }
  return true;
}
function activatePersistedConferenceById(id,options){
  options=options||{};
  var activationAuthorization=window.ConferenceActivationAuthorization;
  if(!activationAuthorization)return false;
  var activationDecision=options.activationDecision||null;
  if(!activationDecision||activationDecision.ok!==true||
    activationDecision.active!==true)return false;
  memberActivationDiagnosticState={
    trace:[],currentStage:null,exceptionStage:null,settingsResolved:false
  };
  traceMemberActivation('activation_enter','entered',null);
  var matching=(appData&&Array.isArray(appData.conferences)
    ?appData.conferences:[]).find(function(item){
      return item&&String(item.id)===String(id);
    });
  if(!matching){
    traceMemberActivation('conference_resolved','return','conference_not_found');
    return false;
  }
  var previousConferenceId=appData.currentConferenceId;
  var previousActivationDecision=currentConferenceRuntimeActivationDecision;
  appData.currentConferenceId=matching.id;
  currentConferenceRuntimeActivationDecision=activationDecision;
  traceMemberActivation('current_id_set','completed',null);
  var current=getCurrentConference();
  if(!current||String(current.id)!==String(id)){
    appData.currentConferenceId=previousConferenceId;
    currentConferenceRuntimeActivationDecision=previousActivationDecision;
    traceMemberActivation('conference_resolved','return','conference_not_resolved');
    return false;
  }
  traceMemberActivation('conference_resolved','completed',null);
  if(typeof hydrateCanonicalConferenceCore==='function'){
    hydrateCanonicalConferenceCore(id).catch(function(){});
  }
  var entry=prepareCanonicalConferenceApplicationEntry(options);
  var conferenceRoute=entry.route;
  if(!conferenceRoute){
    var backgroundSteps=[
      ['set_current_conference',function(){setCurrentConference(current)}],
      ['sync_current_references',function(){syncCurrentConferenceRefs()}]
    ];
    for(var backgroundStepIndex=0;
      backgroundStepIndex<backgroundSteps.length;backgroundStepIndex++){
      if(!runMemberActivationStep(
        backgroundSteps[backgroundStepIndex][0],
        backgroundSteps[backgroundStepIndex][1]
      ).ok){
        appData.currentConferenceId=previousConferenceId;
        currentConferenceRuntimeActivationDecision=previousActivationDecision;
        traceMemberActivation('activation_return','return','step_failed');
        return false;
      }
    }
    traceMemberActivation(
      'activation_return','completed','NON_CONFERENCE_ROUTE'
    );
    persistConferenceSelectionPreference(current.id);
    return true;
  }
  if(conferenceRoute&&conferenceRoute.kind==='home'){
    if(!openStartupScreen({clearCurrentConference:false,persistView:false})){
      appData.currentConferenceId=previousConferenceId;
      currentConferenceRuntimeActivationDecision=previousActivationDecision;
      traceMemberActivation('activation_return','return','home_view_failed');
      return false;
    }
    traceMemberActivation('activation_return','completed','CONFERENCE_HOME_ROUTE');
    persistConferenceSelectionPreference(current.id);
    return true;
  }
  var applicationBody=ge('applicationBody');
  var wasStartup=applicationBody&&applicationBody.style.display==='none';
  var essentialSteps=[
    ['set_current_conference',function(){setCurrentConference(current)}],
    ['sync_current_references',function(){syncCurrentConferenceRefs()}],
    ['set_application_mode',function(){setApplicationMode('application')}]
  ];
  for(var stepIndex=0;stepIndex<essentialSteps.length;stepIndex++){
    if(!runMemberActivationStep(essentialSteps[stepIndex][0],essentialSteps[stepIndex][1]).ok){
      rollbackCanonicalConferenceApplicationEntry(entry);
      appData.currentConferenceId=previousConferenceId;
      currentConferenceRuntimeActivationDecision=previousActivationDecision;
      if(previousConferenceId===null||previousConferenceId===undefined){
        openStartupScreen({clearCurrentConference:false,persistView:false});
      }
      traceMemberActivation('activation_return','return','step_failed');
      return false;
    }
  }
  runMemberActivationRenderStep('render_current_tab',function(){
    if(wasStartup)restoreLastApplicationTab({
      tabId:conferenceRoute&&conferenceRoute.kind==='application'
        ?conferenceRoute.tabId:null
    });
    else if(conferenceRoute&&conferenceRoute.kind==='application'){
      if(!switchTab(conferenceRoute.tabId,{preserveRoute:true}))switchTab(0);
    }else if(!switchTab(currentTab))switchTab(0);
  });
  requestAnimationFrame(function(){
    var workspace=ge('conferenceWorkspace')||ge('applicationBody');
    if(workspace&&typeof workspace.scrollTo==='function')workspace.scrollTo({top:0,left:0,behavior:'instant'});
    if(typeof window.scrollTo==='function')window.scrollTo({top:0,left:0,behavior:'instant'});
  });
  persistConferenceSelectionPreference(current.id);
  traceMemberActivation('activation_return','completed',null);
  return true;
}
function downloadFullApplicationBackup(){
  try{
    if(!window.FullBackupService||
      typeof window.FullBackupService.createAndDownloadFullBackup!=='function'){
      throw new Error('FULL_BACKUP_SERVICE_UNAVAILABLE');
    }
    var result=window.FullBackupService.createAndDownloadFullBackup(appData);
    showToast('✅ تم تنزيل النسخة الاحتياطية الكاملة: '+result.fileName);
    return result;
  }catch(error){
    console.error('تعذر تنزيل النسخة الاحتياطية الكاملة:',error);
    showToast('❌ تعذر تنزيل النسخة الاحتياطية الكاملة. تحقق من البيانات وحاول مرة أخرى.','error');
    return null;
  }
}
var fullRestorePreflightState=null;
function closeFullRestorePreflight(){
  if(fullRestorePreflightState&&fullRestorePreflightState.running)return;
  var modal=ge('fullRestorePreflightModal');
  if(modal)modal.remove();
  var confirmation=ge('fullRestoreConfirmationModal');
  if(confirmation)confirmation.remove();
  fullRestorePreflightState=null;
}
function fullRestorePreviewCountRows(preview){
  var rows=[
    ['المؤتمرات','conferenceCount'],
    ['القوالب','templateCount'],
    ['الأرشيف','archiveCount'],
    ['النسخ الداخلية','internalBackupCount'],
    ['قوالب البيوت','houseTemplateCount'],
    ['الأشخاص','peopleCount']
  ];
  var html='<div class="settings-list">';
  rows.forEach(function(row){
    html+='<div class="settings-list-item"><span>'+row[0]+'</span>'+
      '<span>الحالي: <strong>'+preview.current[row[1]]+
      '</strong> — القادم: <strong>'+preview.incoming[row[1]]+
      '</strong></span></div>';
  });
  return html+'</div>';
}
function fullRestorePreviewIssues(title,items,errorStyle){
  if(!items||!items.length)return '';
  var html='<div class="modal-section"><strong>'+esc(title)+'</strong>';
  items.forEach(function(item){
    html+='<div class="sync-settings-message'+
      (errorStyle?' sync-settings-error':'')+'">'+
      esc(item.code||'NOTICE')+' — '+esc(item.message||'')+'</div>';
  });
  return html+'</div>';
}
function showFullRestorePreflightModal(input){
  closeFullRestorePreflight();
  fullRestorePreflightState={
    file:input.file,
    candidate:input.candidate,
    preview:input.preview,
    backupDocument:input.backupDocument,
    running:false
  };
  var preview=input.preview;
  var candidate=input.candidate;
  var file=input.file;
  var modal=document.createElement('div');
  modal.id='fullRestorePreflightModal';
  modal.className='overlay app-modal';
  modal.onclick=function(event){
    if(event.target===modal)closeFullRestorePreflight();
  };
  var sizeMb=Math.round((file.fileSize/1024/1024)*100)/100;
  var html='<div class="modal" style="max-width:720px">'+
    '<div class="mhead"><span>فحص نسخة احتياطية كاملة</span>'+
    '<span style="cursor:pointer" onclick="closeFullRestorePreflight()">✕</span></div>'+
    '<div class="mbody"><div class="modal-section">'+
    '<div><strong>الملف:</strong> '+esc(file.fileName)+'</div>'+
    '<div><strong>الحجم:</strong> '+sizeMb+' MB</div>'+
    '<div><strong>تاريخ النسخة:</strong> '+esc(preview.source.fileCreatedAt)+'</div>'+
    '<div><strong>إصدار التطبيق المصدر:</strong> '+esc(preview.source.appVersion)+'</div>'+
    '<div><strong>إصدار البيانات:</strong> '+esc(preview.source.dataSchemaVersion)+'</div>'+
    '<div><strong>المؤتمر الحالي داخل النسخة:</strong> '+
    esc(preview.incoming.currentConferenceName||'—')+'</div></div>'+
    '<div class="modal-section"><strong>مقارنة البيانات</strong>'+
    fullRestorePreviewCountRows(preview)+'</div>'+
    '<div class="sync-settings-message sync-settings-error">'+
    'الاستعادة ستستبدل جميع بيانات البرنامج الحالية.</div>'+
    '<div class="sync-settings-message">'+
    'سيتم فحص الملف محليًا داخل هذا الجهاز ولن يتم رفعه إلى الإنترنت.</div>'+
    fullRestorePreviewIssues('أخطاء تمنع الاستعادة',candidate.errors,true)+
    fullRestorePreviewIssues('تحذيرات الفحص',
      candidate.warnings.concat(preview.warnings||[]),false)+
    fullRestorePreviewIssues('مخاطر الروابط السحابية',preview.risks,false)+
    '<div id="fullRestoreExecutionStatus" class="sync-settings-message" style="display:none"></div>'+
    '<div class="row" style="margin-top:12px">'+
    '<button id="executeFullRestoreButton" class="btn btn-red" '+
    (candidate.errors.length?'disabled':'onclick="showFullRestoreConfirmation()"')+
    '>استعادة جميع بيانات البرنامج</button>'+
    '<button class="btn btn-blue" onclick="closeFullRestorePreflight()">إغلاق</button>'+
    '</div></div></div>';
  modal.innerHTML=html;
  document.body.appendChild(modal);
}
function closeFullRestoreConfirmation(){
  var modal=ge('fullRestoreConfirmationModal');
  if(modal)modal.remove();
}
function showFullRestoreConfirmation(){
  if(!fullRestorePreflightState||
    fullRestorePreflightState.running||
    fullRestorePreflightState.candidate.errors.length)return;
  closeFullRestoreConfirmation();
  var modal=document.createElement('div');
  modal.id='fullRestoreConfirmationModal';
  modal.className='overlay app-modal';
  modal.innerHTML='<div class="modal" style="max-width:560px">'+
    '<div class="mhead"><span>تأكيد الاستعادة الكاملة</span></div>'+
    '<div class="mbody"><div class="sync-settings-message sync-settings-error">'+
    'سيتم استبدال جميع بيانات البرنامج الحالية بالنسخة المختارة. سيتم إنشاء نسخة حماية محلية أولًا. هل تريد المتابعة؟</div>'+
    '<div class="row" style="margin-top:12px">'+
    '<button class="btn btn-red" onclick="executeConfirmedFullRestore()">نعم، استعادة جميع البيانات</button>'+
    '<button class="btn btn-gray" onclick="closeFullRestoreConfirmation()">إلغاء</button>'+
    '</div></div></div>';
  document.body.appendChild(modal);
}
function renderFullRestoreFailure(result){
  var rollback=result.rollback||{};
  var safety=result.safetyBackup||{};
  var message='فشلت الاستعادة عند المرحلة: '+(result.failedStage||'unknown')+'. ';
  if(rollback.attempted){
    message+=rollback.success
      ?'تمت استعادة البيانات السابقة بنجاح. '
      :'فشل جزء من استعادة البيانات السابقة. لا تغلق البرنامج وراجع نسخة الحماية. ';
  }
  message+=safety.created
    ?'توجد نسخة حماية محلية برقم '+safety.id+'.'
    :'لم يتم تأكيد إنشاء نسخة حماية.';
  return message;
}
function executeConfirmedFullRestore(){
  var state=fullRestorePreflightState;
  if(!state||state.running)return;
  closeFullRestoreConfirmation();
  state.running=true;
  var button=ge('executeFullRestoreButton');
  var status=ge('fullRestoreExecutionStatus');
  if(button)button.disabled=true;
  if(status){
    status.style.display='block';
    status.classList.remove('sync-settings-error');
    status.textContent='جارٍ إنشاء نسخة حماية واستعادة البيانات...';
  }
  window.FullBackupService.executeFullRestore({
    confirmed:true,
    backupDocument:state.backupDocument,
    candidateResult:state.candidate,
    preview:state.preview
  },{
    currentAppData:appData,
    supportedDataSchemaVersion:appData.version,
    normalizeCandidate:normalizeAppDataCandidate,
    applyAppData:function(value){
      appData=window.PlatformIntegration&&
        typeof window.PlatformIntegration.preserveCanonicalConferenceCores==='function'
        ?window.PlatformIntegration.preserveCanonicalConferenceCores(value)
        :value;
    }
  }).then(function(result){
    if(result.success){
      if(status){
        status.textContent='تمت استعادة البيانات بنجاح. سيتم إعادة تشغيل البرنامج.';
      }
      showToast('✅ تمت استعادة البيانات بنجاح. سيتم إعادة تشغيل البرنامج.');
      setTimeout(function(){window.location.reload();},1500);
      return;
    }
    state.running=false;
    if(button)button.disabled=false;
    if(status){
      status.classList.add('sync-settings-error');
      status.textContent=renderFullRestoreFailure(result);
    }
  }).catch(function(error){
    state.running=false;
    if(button)button.disabled=false;
    if(status){
      status.classList.add('sync-settings-error');
      status.textContent='تعذر إكمال الاستعادة بأمان. لم تتم إعادة تشغيل البرنامج.';
    }
    console.error('تعذر تنفيذ الاستعادة الكاملة:',error);
  });
}
function inspectFullApplicationBackup(event){
  var input=event&&event.target;
  var file=input&&input.files&&input.files[0];
  if(!file)return;
  var service=window.FullBackupService;
  if(!service||typeof service.readFullBackupFile!=='function'){
    showToast('❌ خدمة فحص النسخة الاحتياطية غير متاحة.','error');
    input.value='';
    return;
  }
  service.readFullBackupFile(file).then(function(readResult){
    var candidate=service.prepareFullRestoreCandidate(readResult.document,{
      supportedDataSchemaVersion:appData.version
    });
    var preview=service.buildFullRestorePreview(
      appData,
      readResult.document,
      candidate.candidateAppData
    );
    showFullRestorePreflightModal({
      file:readResult,
      candidate:candidate,
      preview:preview,
      backupDocument:readResult.document
    });
  }).catch(function(error){
    console.error('تعذر فحص النسخة الاحتياطية الكاملة:',error);
    showToast('❌ تعذر فحص النسخة الاحتياطية: '+
      (error&&error.code?error.code:'ملف غير صالح'),'#E74C3C');
  }).then(function(){
    input.value='';
  });
}
function loadFromFile(e){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  var f=e.target.files[0];if(!f)return;
  var r=new FileReader();
  r.onload=function(ev){
    var service=window.ConferenceCanonicalBundle;
    try{
      if(!service)throw new Error('CONFERENCE_BUNDLE_SERVICE_UNAVAILABLE');
      var bundle=service.parse(String(ev.target.result||''));
      var sourceId=String(bundle.manifest&&bundle.manifest.sourceConferenceId||'');
      var existing=(appData.conferences||[]).find(function(item){return String(item&&item.id||'')===sourceId;});
      var options={mode:'new'};
      if(existing){
        if(!confirm('استبدال بيانات المؤتمر الموجودة يتطلب تأكيدًا صريحًا. هل تريد الاستبدال؟'))return;
        options={mode:'replace',targetConferenceId:sourceId,expectedRevision:Number(existing.revision),confirmed:true};
      }
      service.validate(bundle,options).then(function(result){
        if(!result||result.valid!==true)throw new Error('CONFERENCE_BUNDLE_REFERENCE_VALIDATION_FAILED');
        return service.restore(bundle,options);
      }).then(function(){
        showToast('✅ تم استيراد المؤتمر وإضافته إلى المؤتمرات المحفوظة');
        setTimeout(function(){window.location.reload();},900);
      }).catch(function(error){
        console.error('تعذر استعادة حزمة المؤتمر المركزية:',error);
        showToast('❌ تعذر استعادة حزمة المؤتمر.','error');
      });
    }catch(error){
      console.error('تعذر قراءة حزمة المؤتمر المركزية:',error);
      alert('❌ لم يتم التعرف على صيغة الملف');
    }
  };
  r.readAsText(f,'utf-8');e.target.value='';
}

function updateLogoText() {
  var logoEl = ge('logo-text');
  var accountLabel = logoEl && logoEl.querySelector('.application-account-label');
  var identity = window.SupabaseAuth &&
    typeof window.SupabaseAuth.getAccountIdentity === 'function'
    ? window.SupabaseAuth.getAccountIdentity()
    : {authenticated:false,label:''};
  var startupActions = ge('startupAuthActions');
  var signedOut = startupActions &&
    startupActions.querySelector('[data-startup-auth-signed-out]');
  var signedIn = startupActions &&
    startupActions.querySelector('[data-startup-auth-signed-in]');
  var startupName = startupActions &&
    startupActions.querySelector('[data-startup-auth-account-name]');
  if (accountLabel) accountLabel.textContent = identity.label;
  if (signedOut) signedOut.style.display = identity.authenticated ? 'none' : '';
  if (signedIn) signedIn.style.display = identity.authenticated ? '' : 'none';
  if (startupName) startupName.textContent = identity.label;
  renderGlobalConferenceHeader();
}

function accommodationIcon(name,className,title){
  return window.AppIcons&&typeof window.AppIcons.icon==='function'
    ?window.AppIcons.icon(name,className,title):'';
}

function renderGlobalConferenceHeader(){
  var container = ge('globalConferenceHeader');
  if(!container) return;
  var current = getCurrentConference();
  if(!current){
    container.innerHTML = '';
    container.style.display = 'none';
    return;
  }
  var linkedAccommodation=getCanonicalConferenceCoreLink(current.id);
  var coreState=linkedAccommodation&&window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceCoreState==='function'?window.PlatformIntegration.getConferenceCoreState(current.id):null;
  var conf=linkedAccommodation?(coreState&&coreState.core||{}):(current.conf||{});
  var isCompleted=(linkedAccommodation?conf.status:current.status)==='completed';
  var canonicalAccommodation=linkedAccommodation&&window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceAccommodationState==='function'?window.PlatformIntegration.getConferenceAccommodationState(current.id):null;
  var headerHouses=linkedAccommodation?(canonicalAccommodation?canonicalAccommodation.houses:[]):(current.houses||[]);
  var houseNames = headerHouses.map(function(house){ return house.name || 'بيت غير مسمى'; });
  var houseName = houseNames.length ? houseNames.join('، ') : 'لم يتم اختيار بيت';
  var h = '<section class="global-conference-header '+(isCompleted?'global-conference-header-completed':'')+'"><span class="global-conference-compact-icon">'+accommodationIcon('users')+'</span><div class="global-conference-content"><small class="global-conference-eyebrow">المؤتمر الحالي</small>';
  h += '<div class="global-conference-main"><div class="global-conference-name">'+esc(conf.name||current.name||'المؤتمر')+'</div>';
  h += '<span class="global-conference-status '+(isCompleted?'global-conference-status-completed':'global-conference-status-active')+'">'+(isCompleted?'منتهي':'نشط')+'</span></div>';
  h += '<div class="global-conference-meta">';
  h += '<span class="global-conference-house">'+accommodationIcon('building')+' '+esc(houseName)+'</span>';
  h += '<span class="global-conference-dates">'+esc(conf.startDate||'-')+' — '+esc(conf.endDate||'-')+'</span>';
  h += '<span>المدة: '+(conf.days||1)+' يوم</span>';
  h += '</div></div><span class="global-conference-chevron">'+accommodationIcon('chevronDown')+'</span></section>';
  container.innerHTML = h;
  container.style.display = '';
}

function saveToFile(){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  updateCurrentConferenceData();
  var data = JSON.stringify({appData: appData}, null, 2);
  var orig = document.documentElement.outerHTML;
  var block = '<script>\n' +
    '//__S__\n' +
    'var _d=' + data + ';\n' +
    'appData=_d.appData;\n' +
    '//__E__\n' +
    '</script>';
  var upd;
  if (orig.indexOf('//__S__') !== -1) {
    upd = orig.replace(/<script>\s*\/\/__S__[\s\S]*?\/\/__E__\s*<\/script>/, block);
  } else {
    upd = orig.replace('</body>', block + '\n</body>');
  }
  var blob = new Blob([upd], { type: 'text/html;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'المؤتمر_' + new Date().toISOString().slice(0, 10) + '.html';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('✅ تم حفظ ملف HTML');
}

function switchSettingsTab(tab) {
  var view=tab==='houses'||tab==='people'?tab:'general';
  var routing=window.ApplicationRouting;
  var pathname=routing&&routing.resolveConferenceSettingsRoute
    ?routing.resolveConferenceSettingsRoute(view):null;
  if(!pathname)return false;
  if(window.ConferenceTemplateHousesEditor){
    window.ConferenceTemplateHousesEditor.close();
  }
  var services=window.PlatformIntegration&&typeof window.PlatformIntegration.getModuleServices==='function'
    ?window.PlatformIntegration.getModuleServices():null;
  if(!pathname||!services||typeof services.navigate!=='function')return false;
  services.navigate(pathname);
  resetAdministrativeViewScroll();
  return true;
}

function mountSyncSettingsSection(){
  var target=ge('tab6');
  var navigation=target&&target.querySelector('.settings-nav');
  if(!navigation||!window.SyncSettingsUI||
    typeof window.SyncSettingsUI.renderSection!=='function')return;
  navigation.insertAdjacentHTML(
    'afterend',
    window.SyncSettingsUI.renderSection()
  );
}

function refreshDeviceAuthorizationAdministration(){
  if(ge('device_authorization_administration_root')&&window.DeviceAuthorizationAdministrationUI&&
    typeof window.DeviceAuthorizationAdministrationUI.initialize==='function'){
    window.DeviceAuthorizationAdministrationUI.initialize();
  }
}

function getHouseTemplateRooms(house){
  var rooms=[];
  (house&&house.floors||[]).forEach(function(floor){
    (floor.rooms||[]).forEach(function(room){rooms.push(room)});
  });
  return rooms;
}


// ═══════════════════════════════════════════════════════
// TABS
// ═══════════════════════════════════════════════════════
var LAST_APPLICATION_TAB_KEY = browserStorageNamespace.key(
  'conference_manager_last_tab'
);
var APPLICATION_VIEW_KEY = browserStorageNamespace.key(
  'conference_manager_view'
);
var SETTINGS_INTERNAL_VIEW_KEY = browserStorageNamespace.key(
  'conference_manager_settings_internal_view'
);
var currentApplicationView = 'application';

function getValidApplicationTabIds(){
  return [0, 1, 2, 3, 4, 6];
}

function normalizeLegacyApplicationTabId(tabId){
  var parsedTabId=typeof tabId==='number'?tabId:parseInt(tabId,10);
  if(!isFinite(parsedTabId))return null;
  // Legacy mapping: 2(Restaurant)->2(Accounts), 4(Cards)->4(Cards), 6(Accounts)->2(Accounts), 7(Reports)->3(Reports). The removed Search tab (5) has no mapping.
  if (parsedTabId === 2) return 2; // Restaurant/Accounts -> Accounts
  if (parsedTabId === 4) return 4; // Cards -> Cards
  if (parsedTabId === 6) return 2; // Accounts -> Accounts
  if (parsedTabId === 7) return 3; // Reports -> Reports
  return getValidApplicationTabIds().indexOf(parsedTabId) > -1 ? parsedTabId : null;
}

function isValidApplicationTab(tabId){
  var parsedTabId = typeof tabId === 'number'
    ? tabId
    : parseInt(tabId, 10);

  if(!isFinite(parsedTabId)) return false;
  if (getValidApplicationTabIds().indexOf(parsedTabId) === -1) return false;
  var tabButton = document.querySelector('[data-conference-tab="' + parsedTabId + '"]');
  var tabContent = ge('tab' + parsedTabId);
  return !!(tabButton && tabContent && !tabButton.hidden && tabButton.style.display !== 'none');
}

function getStoredLastTab(){
  try {
    var storedTab = localStorage.getItem(LAST_APPLICATION_TAB_KEY);
    var parsedTabId = parseInt(storedTab, 10);
    if(isValidApplicationTab(parsedTabId))return parsedTabId;
    var normalizedTabId=normalizeLegacyApplicationTabId(storedTab);
    return isValidApplicationTab(normalizedTabId)?normalizedTabId:null;
  } catch (e) {
    return null;
  }
}

function saveLastTab(tabId){
  if (!isValidApplicationTab(tabId)) return;
  try {
    localStorage.setItem(LAST_APPLICATION_TAB_KEY, String(tabId));
  } catch (e) {}
}


function saveApplicationView(view){
  if(view!=='startup'&&view!=='application')return;
  currentApplicationView=view;
  try{
    localStorage.setItem(APPLICATION_VIEW_KEY,view);
  }catch(e){}
}

function restoreLastApplicationTab(options){
  options=options||{};
  var conferenceRoute=getCanonicalConferenceRoute();
  var requestedTab=options.tabId;
  if(requestedTab===undefined||requestedTab===null){
    requestedTab=conferenceRoute&&conferenceRoute.kind==='application'
      ?conferenceRoute.tabId:getStoredLastTab();
  }
  var restoredTab=requestedTab===null?0:requestedTab;
  var settingsTabId=getApplicationTabIdByName('settings');
  if(restoredTab===settingsTabId){
    settingsTab=conferenceRoute&&['houses','people'].includes(conferenceRoute.settingsView)?conferenceRoute.settingsView:'general';
  }
  var restored=switchTab(restoredTab,{preserveRoute:
    !!(conferenceRoute&&conferenceRoute.kind==='application')});
  if(!restored)switchTab(0);
  if(restored&&restoredTab===settingsTabId)resetAdministrativeViewScroll();
  return restored;
}

function resetAdministrativeViewScroll(){
  if(typeof window.scrollTo!=='function')return;
  try{window.scrollTo({top:0,left:0,behavior:'auto'});}catch(error){window.scrollTo(0,0);}
}

// Conference tabs the person has no read capability for are hidden, not entered.
// Capabilities come from the server (list_accessible_conferences); without them (local
// or not yet resolved conferences) nothing is hidden.
var CONFERENCE_TAB_CAPABILITIES={0:['accommodation'],1:['transport'],2:['finance'],3:['reports'],4:['branding'],6:['core']};
function conferenceTabAllowed(tabId){
  var current=getCurrentConference(),decision=currentConferenceRuntimeActivationDecision,caps=decision&&decision.capabilities;
  if(!current||!caps||typeof caps!=='object'||String(decision.conferenceId||'')!==String(current.id||''))return true;
  var needed=CONFERENCE_TAB_CAPABILITIES[tabId];
  return !needed||needed.some(function(name){return caps[name]===true;});
}
function firstAllowedConferenceTab(){
  var ids=getValidApplicationTabIds();
  for(var i=0;i<ids.length;i++)if(conferenceTabAllowed(ids[i]))return ids[i];
  return null;
}
function syncConferenceTabVisibility(){
  document.querySelectorAll('[data-conference-tab]').forEach(function(button){
    var allowed=conferenceTabAllowed(parseInt(button.getAttribute('data-conference-tab'),10));
    button.hidden=!allowed;
    button.style.display=allowed?'':'none';
  });
}
function switchTab(n,options){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  options=options||{};
  var tabId = typeof n === 'number' ? n : parseInt(n, 10);
  if (!isValidApplicationTab(tabId)) return false;
  var settingsTabId=getApplicationTabIdByName('settings');
  if(tabId!==settingsTabId&&window.ConferenceTemplateHousesEditor){
    window.ConferenceTemplateHousesEditor.close();
  }
  if(!getCurrentConference()&&tabId!==settingsTabId){
    showToast('يرجى اختيار مؤتمر أو إنشاء مؤتمر جديد أولًا.','warning');
    return false;
  }
  syncConferenceTabVisibility();
  if(getCurrentConference()&&!conferenceTabAllowed(tabId)){
    var fallbackTab=firstAllowedConferenceTab();
    if(fallbackTab===null||fallbackTab===tabId)return false;
    tabId=fallbackTab;
  }
  var previousTab=currentTab;
  currentTab=tabId;
  document.body.classList.toggle('accommodation-shell-active',tabId===0);
  if(tabId===2&&previousTab!==2)v3AccordionOpenSection='';
  saveApplicationView('application');
  document.querySelectorAll('[data-conference-tab]').forEach(function(button){
    var selected=parseInt(button.getAttribute('data-conference-tab'),10)===tabId;
    button.classList.toggle('active',selected);
    if(selected)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  });
  getValidApplicationTabIds().forEach(function(id){
    var content=ge('tab'+id),visible=id===tabId;
    if(!content)return;
    content.style.display=visible?'':'none';
    content.hidden=!visible;
    if(content.setAttribute)content.setAttribute('aria-hidden',visible?'false':'true');
  });
  renderTab(tabId);
  saveLastTab(tabId);
  // A real tab change must not inherit the previous page's scroll position.
  // Re-rendering the active tab must preserve the user's reading position.
  if(previousTab!==tabId)resetAdministrativeViewScroll();
  if(window.dispatchEvent&&window.CustomEvent)window.dispatchEvent(new CustomEvent('conference-section-change',{detail:{tabId:tabId}}));
  return true;
}

function getApplicationTabIdByName(tabName){
  var tabIds={accommodation:0,transportation:1,accounts:2,reports:3,cards:4,settings:6};
  var tabId=Object.prototype.hasOwnProperty.call(tabIds,tabName)?tabIds[tabName]:null;
  return isValidApplicationTab(tabId)?tabId:null;
}

/*
يفتح الإعدادات من شاشة البداية عند وجود مؤتمر محدد.
لا ينفذ منطق عرض مستقل، ويعتمد على مسار التطبيق المركزي
من خلال setApplicationMode() ثم يفتح التبويب عبر switchTab().
*/
function openSettingsFromHome(){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  var settingsTabId=getApplicationTabIdByName('settings');
  if(settingsTabId===null)return false;
  var routing=window.ApplicationRouting;
  var pathname=routing&&routing.resolveConferenceTabRoute?routing.resolveConferenceTabRoute(settingsTabId):null;
  var services=window.PlatformIntegration&&typeof window.PlatformIntegration.getModuleServices==='function'
    ?window.PlatformIntegration.getModuleServices():null;
  var opened=pathname&&services&&typeof services.navigate==='function'
    ?services.navigate(pathname):false;
  if(opened)resetAdministrativeViewScroll();
  return opened;
}


function showHomePage(){
  if(getPlatformShellPathname()!=='/conference'){
    replacePlatformShellPathname('/conference');
  }
  return openStartupScreen({clearCurrentConference:false,persistView:true});
}
function getPlatformShellPathname(){
  var routing=window.ApplicationRouting;
  var pathname=routing?routing.getLogicalPathname():
    String(window.location&&window.location.pathname||'/');
  if(pathname===null)return '';
  return pathname.length>1?pathname.replace(/\/+$/,''):pathname;
}
function replacePlatformShellPathname(pathname){
  if(!window.history||typeof window.history.replaceState!=='function')return false;
  var routing=window.ApplicationRouting;
  window.history.replaceState(null,'',routing?routing.resolveLogicalRoute(pathname):pathname);
  return true;
}
function pushPlatformShellPathname(pathname){
  if(!window.history||typeof window.history.pushState!=='function')return false;
  var routing=window.ApplicationRouting;
  window.history.pushState(null,'',routing?routing.resolveLogicalRoute(pathname):pathname);
  return true;
}
function getCanonicalConferenceRoute(){
  var routing=window.ApplicationRouting;
  return routing&&typeof routing.getConferenceRoute==='function'
    ?routing.getConferenceRoute(getPlatformShellPathname()):null;
}
function setConferenceApplicationPathname(tabId,options){
  var routing=window.ApplicationRouting;
  var pathname=routing&&typeof routing.resolveConferenceTabRoute==='function'
    ?routing.resolveConferenceTabRoute(tabId):null;
  if(!pathname)return false;
  if(getPlatformShellPathname()===pathname)return true;
  return options&&options.push===true
    ?pushPlatformShellPathname(pathname):replacePlatformShellPathname(pathname);
}
function showPlatformModules(options){
  options=options||{};
  var shell=ge('startupScreen');
  if(!shell)return false;
  if(options.preservePathname!==true&&getPlatformShellPathname()!=='/'){
    replacePlatformShellPathname('/');
  }
  shell.classList.remove('platform-conference-active','platform-warehouse-active','platform-reservations-active','platform-platform-administration-active');
  var dashboard=ge('platformHomeWorkspace');
  if(dashboard){dashboard.hidden=false;dashboard.classList.add('is-active');dashboard.setAttribute('aria-hidden','false');}
  ['conferenceWorkspace','warehouseWorkspace','reservationsWorkspace','platform-administrationWorkspace'].forEach(function(id){var workspace=ge(id);if(workspace){workspace.hidden=true;workspace.setAttribute('aria-hidden','true');}});
  if(dashboard)dashboard.focus();
  if(window.PlatformHomeDashboard&&typeof window.PlatformHomeDashboard.activate==='function')window.PlatformHomeDashboard.activate();
  if(options.fromIntegration!==true&&window.PlatformIntegration&&typeof window.PlatformIntegration.reconcileRoute==='function')window.PlatformIntegration.reconcileRoute();
  return true;
}
function togglePlatformNavigation(){
  var shell=ge('platformShell');
  if(!shell)return false;
  shell.classList.toggle('platform-navigation-open');
  return shell.classList.contains('platform-navigation-open');
}
function closePlatformNavigation(){
  var shell=ge('platformShell');
  if(!shell||!shell.classList.contains('platform-navigation-open'))return false;
  shell.classList.remove('platform-navigation-open');
  return true;
}
if(typeof document!=='undefined'&&document.addEventListener&&typeof window!=='undefined'&&!window.__platformNavigationDismissBound){
  window.__platformNavigationDismissBound=true;
  document.addEventListener('click',function(event){var shell=ge('platformShell');if(shell&&event.target===shell)closePlatformNavigation();});
  document.addEventListener('keydown',function(event){
    if(event.key!=='Escape')return;
    if(closePlatformNavigation())return;
    var roomModal=ge('roomModal');
    if(roomModal&&roomModal.style.display==='flex'&&typeof closeRM==='function')closeRM();
  });
}
function openConferenceWorkspace(options){
  options=options||{};
  var shell=ge('startupScreen');
  var workspace=ge('conferenceWorkspace');
  if(!shell||!workspace)return false;
  shell.classList.remove('platform-warehouse-active');
  shell.classList.add('platform-conference-active');
  var home=ge('platformHomeWorkspace');if(home){home.hidden=true;home.classList.remove('is-active');home.setAttribute('aria-hidden','true');}
  workspace.hidden=false;workspace.setAttribute('aria-hidden','false');
  if(typeof workspace.focus==='function')workspace.focus({preventScroll:true});
  return true;
}
var conferenceTabHydrationFlights=Object.create(null),conferenceTabHydrationStates=Object.create(null),conferenceTabHydrationInvalidations=Object.create(null),conferenceTabHydrationGeneration=0;
if(typeof window.addEventListener==='function'){
  window.addEventListener('platform-session-reset',function(){
    conferenceTabHydrationFlights=Object.create(null);
    conferenceTabHydrationStates=Object.create(null);
    conferenceTabHydrationInvalidations=Object.create(null);
    conferenceTabHydrationGeneration++;
  });
}
function conferenceTabHydrationKey(conferenceId,tabId){return String(conferenceId||'')+':'+String(tabId);}
function getConferenceTabHydrationState(conferenceId,tabId){return conferenceTabHydrationStates[conferenceTabHydrationKey(conferenceId,tabId)]||null;}
function getConferenceTabHydrationInvalidation(conferenceId,tabId){return conferenceTabHydrationInvalidations[conferenceTabHydrationKey(conferenceId,tabId)]||0;}
function invalidateConferenceTabHydration(conferenceId,tabIds){
  var ids=Array.isArray(tabIds)?tabIds:[0,1,2,3,4,6];
  ids.forEach(function(tabId){
    var key=conferenceTabHydrationKey(conferenceId,tabId);
    conferenceTabHydrationInvalidations[key]=getConferenceTabHydrationInvalidation(conferenceId,tabId)+1;
    delete conferenceTabHydrationStates[key];
    delete conferenceTabHydrationFlights[key];
  });
  return ids;
}
function isConferenceHydrationDenied(error){var code=String(error&&error.code||error&&error.message||'');return code==='42501'||/FORBIDDEN|PERMISSION|NOT_ALLOWED|ACCESS_DENIED/.test(code);}
function renderConferenceTabHydrationState(tabId,state){
  var target=ge('tab'+tabId);
  if(!target)return false;
  if(state.status==='loading')target.innerHTML='<div class="ui-state settings-empty-state" role="status" aria-busy="true">جارٍ تحميل البيانات المحدثة...</div>';
  else if(state.status==='denied')target.innerHTML='<div class="ui-state settings-empty-state" role="alert">ليس لديك صلاحية تحميل بيانات هذا القسم.</div>';
  else target.innerHTML='<div class="ui-state settings-empty-state" role="alert">تعذر تحميل البيانات المحدثة. <button type="button" class="btn btn-blue btn-sm" onclick="retryConferenceTabHydration('+Number(tabId)+')">إعادة المحاولة</button></div>';
  return true;
}
function retryConferenceTabHydration(tabId){
  var current=getCurrentConference();
  if(!current)return false;
  invalidateConferenceTabHydration(current.id,[tabId]);
  renderTab(tabId);
  return true;
}
function getConferenceTabHydrators(tabId){
  var hydrators=[hydrateCanonicalConferenceCore];
  if(tabId===0)hydrators.push(hydrateCanonicalConferenceParticipations,hydrateCanonicalConferenceAccommodation);
  else if(tabId===1)hydrators.push(hydrateCanonicalConferenceParticipations,hydrateCanonicalConferenceAccommodation,hydrateCanonicalConferenceTransport);
  else if(tabId===2||tabId===3)hydrators.push(hydrateCanonicalConferenceAccommodation,hydrateCanonicalConferenceRestaurant);
  else if(tabId===4)hydrators.push(hydrateCanonicalConferenceParticipations,hydrateCanonicalConferenceAccommodation,hydrateCanonicalConferenceTransport,hydrateCanonicalConferenceBranding);
  else if(tabId===5)hydrators.push(hydrateCanonicalConferenceParticipations);
  else if(tabId===6)hydrators.push(hydrateCanonicalConferenceParticipations,hydrateCanonicalConferenceBranding,hydrateCanonicalConferenceActivity);
  return hydrators;
}
var conferenceTabDeniedSections=Object.create(null);
function conferenceHydratorSectionLabel(hydrator){
  if(hydrator===hydrateCanonicalConferenceParticipations)return 'الأشخاص';
  if(hydrator===hydrateCanonicalConferenceAccommodation)return 'التسكين';
  if(hydrator===hydrateCanonicalConferenceTransport)return 'النقل';
  if(hydrator===hydrateCanonicalConferenceRestaurant)return 'المطعم';
  if(hydrator===hydrateCanonicalConferenceBranding)return 'البطاقات';
  if(hydrator===hydrateCanonicalConferenceActivity)return 'سجل النشاط';
  return '';
}
// A section the person may not read must not block the rest of the tab.
// The core record is mandatory; every other denied section is reported and skipped.
function runConferenceHydrators(conferenceId,hydrators,tabId){
  var seen=[],denied=[];
  return Promise.all(hydrators.filter(function(hydrator){if(typeof hydrator!=='function'||seen.indexOf(hydrator)>=0)return false;seen.push(hydrator);return true;}).map(function(hydrator){return Promise.resolve().then(function(){return hydrator(conferenceId,{silent:true,deferRender:true});}).catch(function(error){
    if(hydrator!==hydrateCanonicalConferenceCore&&isConferenceHydrationDenied(error)){var label=conferenceHydratorSectionLabel(hydrator);if(label&&denied.indexOf(label)<0)denied.push(label);return null;}
    throw error;
  });})).then(function(results){conferenceTabDeniedSections[String(conferenceId)+':'+tabId]=denied;return results;});
}
function getConferenceTabDeniedSections(conferenceId,tabId){return conferenceTabDeniedSections[String(conferenceId)+':'+tabId]||[];}
function conferenceTabDeniedNotice(conferenceId,tabId){
  var denied=getConferenceTabDeniedSections(conferenceId,tabId);
  return denied.length?'<div class="ui-state settings-empty-state" role="status">بعض بيانات التاب غير متاحة لك ('+denied.join('، ')+'). بتظهر لك باقي الأقسام المسموح بيها.</div>':'';
}
function hydrateConferenceTabDataOnDemand(tabId){
  var current=getCurrentConference();
  if(!current)return Promise.resolve([]);
  var conferenceId=String(current.id||''),key=conferenceTabHydrationKey(conferenceId,tabId),generation=conferenceTabHydrationGeneration,invalidation=getConferenceTabHydrationInvalidation(conferenceId,tabId);
  var ready=conferenceTabHydrationStates[key];
  if(ready&&ready.status==='ready'&&ready.generation===generation&&ready.invalidation===invalidation)return Promise.resolve([]);
  if(conferenceTabHydrationFlights[key])return conferenceTabHydrationFlights[key];
  conferenceTabHydrationStates[key]={status:'loading',conferenceId:conferenceId,tabId:tabId,generation:generation,invalidation:invalidation,error:null};
  var holder={promise:null};
  holder.promise=runConferenceHydrators(conferenceId,getConferenceTabHydrators(tabId),tabId).then(function(results){
    if(generation!==conferenceTabHydrationGeneration)throw {code:'CANONICAL_CONFERENCE_SESSION_CHANGED'};
    if(invalidation!==getConferenceTabHydrationInvalidation(conferenceId,tabId))throw {code:'CANONICAL_CONFERENCE_HYDRATION_STALE'};
    var current=getCurrentConference();
    if(!current||String(current.id)!==conferenceId){delete conferenceTabHydrationStates[key];throw {code:'CANONICAL_CONFERENCE_SCOPE_CHANGED'};}
    conferenceTabHydrationStates[key]={status:'ready',conferenceId:conferenceId,tabId:tabId,generation:generation,invalidation:invalidation,error:null};
    if(currentTab===tabId)renderReadyConferenceTab(tabId,conferenceId,generation,invalidation);
    return results;
  },function(error){
    if(generation===conferenceTabHydrationGeneration&&invalidation===getConferenceTabHydrationInvalidation(conferenceId,tabId)){
      conferenceTabHydrationStates[key]={status:isConferenceHydrationDenied(error)?'denied':'error',conferenceId:conferenceId,tabId:tabId,generation:generation,invalidation:invalidation,error:String(error&&error.code||error&&error.message||'CANONICAL_CONFERENCE_HYDRATION_FAILED')};
      var current=getCurrentConference();
      if(current&&String(current.id)===conferenceId&&currentTab===tabId)renderConferenceTabHydrationState(tabId,conferenceTabHydrationStates[key]);
    }
    throw error;
  }).then(function(value){if(conferenceTabHydrationFlights[key]===holder.promise)delete conferenceTabHydrationFlights[key];return value;},function(error){if(conferenceTabHydrationFlights[key]===holder.promise)delete conferenceTabHydrationFlights[key];throw error;});
  conferenceTabHydrationFlights[key]=holder.promise;
  return holder.promise;
}
function renderConferenceTabContent(n){
  try{
    if (n === 0) {
      var conferenceHeader=ge('globalConferenceHeader');
      if(conferenceHeader){conferenceHeader.innerHTML='';conferenceHeader.style.display='none';}
      renderAccommodation();
    }
    else if (n === 1) renderTransports();
    else if (n === 2) renderAccounts();
    else if (n === 3) renderV3Reports();
    else if (n === 4) renderCards();
    else if (n === 6) renderSettings();
    return true;
  }catch(error){
    var target=ge('tab'+n);
    if(target)target.innerHTML='<div class="ui-state settings-empty-state" role="alert">تعذر تحميل محتوى الصفحة.</div>';
    if(window.console&&typeof window.console.error==='function')window.console.error('CONFERENCE_TAB_RENDER_FAILED',error);
    return false;
  }
}
function renderReadyConferenceTab(tabId,conferenceId,generation,invalidation){
  var current=getCurrentConference(),state=getConferenceTabHydrationState(conferenceId,tabId);
  if(!current||String(current.id)!==String(conferenceId)||generation!==conferenceTabHydrationGeneration||invalidation!==getConferenceTabHydrationInvalidation(conferenceId,tabId)||!state||state.status!=='ready'||state.generation!==generation||state.invalidation!==invalidation)return false;
  var rendered=renderConferenceTabContent(tabId),notice=conferenceTabDeniedNotice(conferenceId,tabId),host=notice&&ge('tab'+tabId);
  if(host)host.innerHTML=notice+host.innerHTML;
  return rendered;
}
function renderTab(n){
  var current=getCurrentConference();
  if(current&&getCanonicalConferenceCoreLink(current.id)){
    var conferenceId=String(current.id||''),generation=conferenceTabHydrationGeneration,invalidation=getConferenceTabHydrationInvalidation(conferenceId,n),state=getConferenceTabHydrationState(conferenceId,n);
    if(state&&state.status==='ready'&&state.generation===generation&&state.invalidation===invalidation)return renderReadyConferenceTab(n,conferenceId,generation,invalidation);
    if(state&&(state.status==='error'||state.status==='denied'))return renderConferenceTabHydrationState(n,state);
    renderConferenceTabHydrationState(n,{status:'loading'});
    hydrateConferenceTabDataOnDemand(n).catch(function(){});
    return true;
  }
  return renderConferenceTabContent(n);
}
function reconcileConferenceRoute(){
  var route=getCanonicalConferenceRoute();
  if(!route)return false;
  if(route.kind==='home')return showHomePage();
  var current=getCurrentConference();
  // The permanent house directory belongs to the platform, not an active event.
  // Its read/write permissions remain enforced by CanonicalConferenceHouses.
  if(route.kind==='application'&&route.tabName==='settings'&&route.settingsView==='houses'){
    setApplicationMode('application');
    settingsTab=route.settingsView;
    return switchTab(route.tabId,{preserveRoute:true});
  }
  var authorization=window.ConferenceActivationAuthorization;
  var routeDecision=currentConferenceRuntimeActivationDecision;
  if(route.kind!=='application'||!current||!authorization||
    !routeDecision||routeDecision.ok!==true||routeDecision.active!==true||
    String(routeDecision.conferenceId||'')!==String(current.id||'')){
    replacePlatformShellPathname('/conference');
    openStartupScreen({clearCurrentConference:false,persistView:false});
    return false;
  }
  setApplicationMode('application');
  if(route.tabName==='settings')settingsTab=route.settingsView==='houses'||route.settingsView==='people'?route.settingsView:'general';
  return switchTab(route.tabId,{preserveRoute:true});
}

function getAccommodationPricingModeLabel(mode){
  var labels={
    per_person_night:'Person Night',
    per_room_night:'Room Night',
    per_person_day:'لكل شخص في اليوم',
    per_room_day:'لكل غرفة في اليوم',
    fixed_package:'باقة ثابتة',
    per_day_package:'باقة يومية',
    room_type:'حسب نوع الغرفة'
  };
  return labels[mode]||'غير محدد';
}

function getAirConditioningPricingModeLabel(mode){
  var labels={
    PER_PERSON:'لكل شخص في اليوم',
    PER_ROOM:'لكل غرفة في اليوم',
    PER_UNIT:'لكل جهاز في اليوم',
    FIXED:'باقة ثابتة',
    INCLUDED:'مشمول',
    per_person_day:'لكل شخص في اليوم',
    per_room_day:'لكل غرفة في اليوم',
    per_unit_day:'لكل جهاز في اليوم',
    fixed_package:'باقة ثابتة',
    per_day_package:'باقة يومية',
    included:'مشمول'
  };
  return labels[mode]||'غير محدد';
}

function getV3ReportsContext(conference){
  conference=conference||getCurrentConference();
  return {
    conference:conference,
    mealSummary:calculateMealSummary(conference),
    accommodationSummary:calculateAccommodationSummary(conference),
    airConditioningSummary:calculateAirConditioningSummary(conference),
    financialSummary:calculateFinancialV3Summary(conference)
  };
}

function renderV3ReportsTopCards(context){
  var financial=context.financialSummary;
  var html='<div class="settings-summary-grid reports-v3-top-grid">';
  [
    ['الإقامة',financial.accommodationTotal,getAccommodationPricingModeLabel(financial.breakdown.accommodation.pricingMode)],
    ['المطعم',financial.restaurantTotal,'حسب الوجبات المجدولة'],
    ['التكييف',financial.airConditioningTotal,getAirConditioningPricingModeLabel(financial.breakdown.airConditioning.pricingBasis)],
    ['الإجمالي النهائي',financial.grandTotal,'بعد الإضافات والخصومات','reports-v3-top-card-final']
  ].forEach(function(card){
    html+='<div class="reports-v3-top-card '+(card[3]||'')+'"><span>'+esc(card[0])+'</span><strong>'+formatAccountMoney(card[1])+'</strong><small>'+esc(card[2])+'</small></div>';
  });
  html+='</div>';
  return html;
}

function renderV3FinancialSummaryReport(context){
  var financial=context.financialSummary;
  var html='<section class="settings-section reports-v3-section reports-v3-financial-summary">';
  html+='<div class="settings-section-title">الملخص المالي</div>';
  html+='<div class="reports-v3-secondary-grid">';
  [
    ['المجموع قبل التعديلات',financial.subtotal],
    ['إجمالي الإضافات',financial.additionsTotal],
    ['إجمالي الخصومات',financial.deductionsTotal]
  ].forEach(function(item){
    html+='<div class="reports-v3-secondary-item"><span>'+esc(item[0])+'</span><strong>'+formatAccountMoney(item[1])+'</strong></div>';
  });
  html+='</div></section>';
  return html;
}

function renderV3AccommodationReport(context){
  var summary=context.accommodationSummary;
  var financial=context.financialSummary;
  var html='<section class="settings-section reports-v3-section">';
  html+='<div class="settings-section-title">تقرير الإقامة</div>';
  html+='<div class="reports-v3-result-card"><span>إجمالي تكلفة الإقامة</span><strong>'+formatAccountMoney(summary.totalCost)+'</strong></div>';
  html+='<div class="reports-v3-metrics-grid">';
  [
    ['عدد الأشخاص',summary.totalPersons],
    ['Person Nights',summary.totalPersonNights],
    ['Person Days',summary.totalPersonDays],
    ['Room Nights',summary.roomNights],
    ['Room Days',summary.roomDays],
    ['نسبة الإشغال',Math.round((summary.occupancyRate||0)*100)/100+'%'],
    ['طريقة التسعير',getAccommodationPricingModeLabel(financial.breakdown.accommodation.pricingMode)]
  ].forEach(function(item){
    html+='<div class="reports-v3-metric"><span>'+esc(item[0])+'</span><strong>'+esc(item[1])+'</strong></div>';
  });
  html+='</div>';
  html+='<div class="card reports-v3-subcard"><div class="card-title">جدول الليالي</div><div class="reports-v3-table-scroll"><table><thead><tr><th>الليلة</th><th>من</th><th>إلى</th><th>الأشخاص</th><th>الغرف المشغولة</th><th>نسبة الإشغال</th><th>التكلفة</th></tr></thead><tbody>';
  if(!(summary.dailySummary||[]).length){
    html+='<tr><td colspan="7" class="ui-state settings-empty-state">لا توجد ليالٍ في جدول المؤتمر.</td></tr>';
  }else{
    summary.dailySummary.forEach(function(item){
      html+='<tr><td>ليلة '+item.night+'</td><td>'+esc(formatConferenceScheduleDate(item.date))+'</td><td>'+esc(formatConferenceScheduleDate(item.nextDate))+'</td><td>'+item.persons+'</td><td>'+item.occupiedRooms+'</td><td>'+Math.round((item.occupancyRate||0)*100)/100+'%</td><td>'+formatAccountMoney(item.cost)+'</td></tr>';
    });
  }
  html+='</tbody></table></div></div>';
  var selectedNight=(summary.dailySummary||[]).filter(function(item){return item.day===accommodationReportNightDay;})[0]||(summary.dailySummary||[])[0]||null;
  if(selectedNight)accommodationReportNightDay=selectedNight.day;
  html+='<div class="card reports-v3-subcard"><div class="card-title">الكشف الليلي التفصيلي</div>';
  if(!selectedNight){
    html+='<div class="ui-state settings-empty-state">لا توجد ليلة متاحة للعرض.</div>';
  }else{
    html+='<div class="row no-print"><button type="button" class="btn btn-gray btn-sm" onclick="changeAccommodationReportNight(-1)">الليلة السابقة</button><select onchange="setAccommodationReportNight(this.value)">';
    (summary.dailySummary||[]).forEach(function(item){html+='<option value="'+item.day+'" '+(item.day===selectedNight.day?'selected':'')+'>ليلة '+item.night+' — '+esc(formatConferenceScheduleDate(item.date))+'</option>';});
    html+='</select><button type="button" class="btn btn-gray btn-sm" onclick="changeAccommodationReportNight(1)">الليلة التالية</button></div>';
    var roomRows=selectedNight.roomRows||[],occupiedRows=roomRows.filter(function(room){return room.persons>0;}),closedRows=roomRows.filter(function(room){return room.closed;}),baseCapacity=0,extraCapacity=0,baseOccupied=0,extraOccupied=0;
    roomRows.forEach(function(room){baseCapacity+=room.baseCapacity;extraCapacity+=room.extraBedCapacity;baseOccupied+=room.baseOccupied;extraOccupied+=room.extraOccupied;});
    html+='<div class="reports-v3-metrics-grid"><div class="reports-v3-metric"><span>الغرف المخصصة</span><strong>'+roomRows.length+'</strong></div><div class="reports-v3-metric"><span>الغرف المشغولة</span><strong>'+occupiedRows.length+'</strong></div><div class="reports-v3-metric"><span>الغرف الفارغة</span><strong>'+Math.max(0,roomRows.length-occupiedRows.length-closedRows.length)+'</strong></div><div class="reports-v3-metric"><span>الغرف المغلقة</span><strong>'+closedRows.length+'</strong></div><div class="reports-v3-metric"><span>النزلاء</span><strong>'+(baseOccupied+extraOccupied)+'</strong></div><div class="reports-v3-metric"><span>المتاح الأساسي</span><strong>'+Math.max(0,baseCapacity-baseOccupied)+'</strong></div><div class="reports-v3-metric"><span>المتاح الإضافي</span><strong>'+Math.max(0,extraCapacity-extraOccupied)+'</strong></div></div>';
    html+='<div class="reports-v3-table-scroll"><table><thead><tr><th>البيت</th><th>الدور</th><th>الغرفة</th><th>السعة الأساسية</th><th>الإضافية</th><th>النزلاء</th><th>المتاح</th></tr></thead><tbody>';
    occupiedRows.forEach(function(room){html+='<tr><td>'+esc(room.houseName)+'</td><td>'+esc(room.floorName)+'</td><td>'+esc(room.roomNumber)+'</td><td>'+room.baseCapacity+'</td><td>'+room.extraBedCapacity+'</td><td>'+room.members.map(function(person){return esc(person.name||'')+(person.bedType==='extra'?' — سرير إضافي':'');}).join('<br>')+'</td><td>'+Math.max(0,room.availableBaseBeds+room.availableExtraBeds)+'</td></tr>';});
    if(!occupiedRows.length)html+='<tr><td colspan="7" class="ui-state settings-empty-state">لا توجد غرف مشغولة في الليلة المختارة.</td></tr>';
    html+='</tbody></table></div>';
  }
  html+='</div>';
  html+='<div class="card reports-v3-subcard"><div class="card-title">جدول الأيام</div><div class="reports-v3-table-scroll"><table><thead><tr><th>اليوم</th><th>التاريخ</th><th>الأشخاص</th><th>الغرف المشغولة</th><th>التكلفة</th></tr></thead><tbody>';
  if(!(summary.daySummary||[]).length){
    html+='<tr><td colspan="5" class="ui-state settings-empty-state">لا توجد أيام في جدول المؤتمر.</td></tr>';
  }else{
    summary.daySummary.forEach(function(item){
      html+='<tr><td>اليوم '+item.dayNumber+'</td><td>'+esc(formatConferenceScheduleDate(item.date))+'</td><td>'+item.persons+'</td><td>'+item.occupiedRooms+'</td><td>'+formatAccountMoney(item.cost)+'</td></tr>';
    });
  }
  html+='</tbody></table></div></div>';
  html+='</section>';
  return html;
}

var accommodationReportNightDay=null;
function setAccommodationReportNight(day){
  day=Math.floor(Number(day));
  if(!isFinite(day)||day<1)return false;
  accommodationReportNightDay=day;
  renderV3Reports();
  return true;
}
function changeAccommodationReportNight(offset){
  var context=getV3ReportsContext(getCurrentConference()),days=(context.accommodationSummary.dailySummary||[]).map(function(item){return item.day;});
  if(!days.length)return false;
  var index=days.indexOf(accommodationReportNightDay);
  if(index<0)index=0;
  index=Math.max(0,Math.min(days.length-1,index+Number(offset||0)));
  return setAccommodationReportNight(days[index]);
}

function renderV3AirConditioningReport(context){
  var summary=context.airConditioningSummary;
  var html='<section class="settings-section reports-v3-section">';
  html+='<div class="settings-section-title">تقرير التكييف</div>';
  html+='<div class="reports-v3-result-card"><span>إجمالي التكييف</span><strong>'+formatAccountMoney(summary.totalCost)+'</strong></div>';
  html+='<div class="reports-v3-metrics-grid">';
  [
    ['Person Days',summary.totalPersonDays],
    ['Room Days',summary.totalRoomDays],
    ['Unit Days',summary.totalUnitDays],
    ['طريقة التسعير',getAirConditioningPricingModeLabel(summary.pricingMode)]
  ].forEach(function(item){
    html+='<div class="reports-v3-metric"><span>'+esc(item[0])+'</span><strong>'+esc(item[1])+'</strong></div>';
  });
  html+='</div>';
  html+='<div class="card reports-v3-subcard"><div class="card-title">جدول الأيام</div><div class="reports-v3-table-scroll"><table><thead><tr><th>اليوم</th><th>التاريخ</th><th>الأشخاص</th><th>الغرف</th><th>الأجهزة</th><th>التكلفة</th></tr></thead><tbody>';
  if(!(summary.daySummary||[]).length){
    html+='<tr><td colspan="6" class="ui-state settings-empty-state">لا توجد أيام في جدول المؤتمر.</td></tr>';
  }else{
    summary.daySummary.forEach(function(item){
      html+='<tr><td>اليوم '+item.dayNumber+'</td><td>'+esc(formatConferenceScheduleDate(item.date))+'</td><td>'+item.persons+'</td><td>'+item.rooms+'</td><td>'+item.units+'</td><td>'+formatAccountMoney(item.cost)+'</td></tr>';
    });
  }
  html+='</tbody></table></div></div>';
  html+='</section>';
  return html;
}

function renderV3RestaurantReport(context){
  var summary=context.mealSummary;
  var financial=context.financialSummary;
  var html='<section class="settings-section reports-v3-section">';
  html+='<div class="settings-section-title">تقرير المطعم</div>';
  html+='<div class="reports-v3-result-card"><span>الإجمالي النهائي</span><strong>'+formatAccountMoney(summary.grandTotal)+'</strong></div>';
  html+='<div class="reports-v3-metrics-grid">';
  [
    ['عدد الوجبات',financial.breakdown.restaurant.totalMeals],
    ['إجمالي الإفطار',formatAccountMoney(summary.mealTotals.breakfast||0)],
    ['إجمالي الغداء',formatAccountMoney(summary.mealTotals.lunch||0)],
    ['إجمالي العشاء',formatAccountMoney(summary.mealTotals.dinner||0)]
  ].forEach(function(item){
    html+='<div class="reports-v3-metric"><span>'+esc(item[0])+'</span><strong>'+esc(item[1])+'</strong></div>';
  });
  html+='</div>';
  html+='<div class="card reports-v3-subcard"><div class="card-title">جدول الوجبات الحالي</div><div class="reports-v3-table-scroll"><table><thead><tr><th>اليوم</th><th>التاريخ</th><th>الإفطار</th><th>الغداء</th><th>العشاء</th><th>إجمالي اليوم</th></tr></thead><tbody>';
  if(!(summary.days||[]).length){
    html+='<tr><td colspan="6" class="ui-state settings-empty-state">لا توجد بيانات وجبات حالية.</td></tr>';
  }else{
    summary.days.forEach(function(day){
      html+='<tr><td>اليوم '+day.day+'</td><td>'+esc(formatConferenceScheduleDate(day.date))+'</td><td>'+formatAccountMoney(day.meals.breakfast.total)+'<div class="reports-v3-cell-note">'+day.meals.breakfast.finalCount+' × '+formatAccountMoney(day.meals.breakfast.price)+'</div></td><td>'+formatAccountMoney(day.meals.lunch.total)+'<div class="reports-v3-cell-note">'+day.meals.lunch.finalCount+' × '+formatAccountMoney(day.meals.lunch.price)+'</div></td><td>'+formatAccountMoney(day.meals.dinner.total)+'<div class="reports-v3-cell-note">'+day.meals.dinner.finalCount+' × '+formatAccountMoney(day.meals.dinner.price)+'</div></td><td>'+formatAccountMoney(day.total)+'</td></tr>';
    });
  }
  html+='</tbody></table></div></div>';
  html+='</section>';
  return html;
}

function renderV3ReportsActions(){
  return '<div class="settings-branding-actions no-print reports-v3-actions">'+
    '<button class="btn btn-green btn-soft" onclick="printV3Reports()">🖨️ طباعة التقرير</button>'+
    '<button class="btn btn-blue btn-soft" onclick="saveV3ReportsPdf()">📄 حفظ PDF</button>'+
    '<button class="btn btn-purple btn-soft" onclick="exportV3ReportsExcel()">📊 تصدير Excel</button>'+
  '</div>';
}

function renderV3Reports(){
  var container=ge('tab3');
  if(!container)return;
  var conference=getCurrentConference();
  if(!conference){
    container.innerHTML='<div class="settings-dashboard"><div class="ui-state settings-empty-state">لا توجد بيانات مؤتمر جاهزة حاليًا.</div></div>';
    return;
  }
  var context=getV3ReportsContext(conference);
  var reportCore=getCanonicalConferenceCoreLink(conference.id)&&window.PlatformIntegration?window.PlatformIntegration.getConferenceCoreState(conference.id):null;
  var conferenceName=reportCore&&reportCore.core?reportCore.core.name:((conference.conf&&conference.conf.name)||conference.name||'المؤتمر');
  var periodText=getV3ReportsPeriodText(conference);
  var html='<div id="v3ReportsPage" class="settings-dashboard reports-v3-dashboard">';
  html+='<section class="settings-section reports-v3-hero"><div class="reports-v3-header"><div><div class="settings-section-title">تقارير الحسابات</div><div class="reports-v3-header-meta"><span>'+esc(conferenceName)+'</span><span>'+esc(periodText)+'</span></div></div>';
  html+=renderV3ReportsActions();
  html+='</div>';
  html+=renderV3ReportsTopCards(context);
  html+='</section>';
  html+=renderV3FinancialSummaryReport(context);
  html+=renderV3AccommodationReport(context);
  html+=renderV3RestaurantReport(context);
  html+=renderV3AirConditioningReport(context);
  html+='</div>';
  container.innerHTML=html;
}

function buildV3ReportsPrintDocument(title){
  var reportPage=ge('v3ReportsPage');
  if(!reportPage)return '';
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>'+esc(title)+'</title><link rel="stylesheet" href="style.css"><style>body{background:#fff;padding:18px} .no-print{display:none!important} .reports-v3-dashboard{gap:12px} .reports-v3-section,.reports-v3-hero,.settings-section{box-shadow:none;border:1px solid #dce7f0} table{page-break-inside:auto} tr{page-break-inside:avoid} .reports-v3-top-grid{grid-template-columns:repeat(4,minmax(120px,1fr))} @media print{body{padding:0} .reports-v3-hero,.reports-v3-section,.settings-section{break-inside:avoid}}</style></head><body>'+reportPage.outerHTML+'</body></html>';
}

function openV3ReportsPrintWindow(title){
  var printHtml=buildV3ReportsPrintDocument(title);
  if(!printHtml)return null;
  var printWindow=window.open('','_blank','width=1200,height=900');
  if(!printWindow){
    showToast('تعذر فتح نافذة الطباعة.','error');
    return null;
  }
  printWindow.document.open();
  printWindow.document.write(printHtml);
  printWindow.document.close();
  return printWindow;
}

function printV3Reports(){
  var printWindow=openV3ReportsPrintWindow('تقارير الحسابات');
  if(!printWindow)return false;
  printWindow.focus();
  printWindow.onload=function(){printWindow.print();};
  return true;
}

function getV3ReportsPeriodText(conference){
  conference=conference||getCurrentConference();
  if(!conference)return '-';
  var coreState=getCanonicalConferenceCoreLink(conference.id)&&window.PlatformIntegration?window.PlatformIntegration.getConferenceCoreState(conference.id):null;
  var startDate=coreState&&coreState.core?coreState.core.startDate:(conference.startDate||(conference.conf&&conference.conf.startDate)||'');
  var endDate=coreState&&coreState.core?coreState.core.endDate:(conference.endDate||(conference.conf&&conference.conf.endDate)||'');
  if(!startDate&&!endDate)return '-';
  return formatConferenceScheduleDate(startDate||'-')+' - '+formatConferenceScheduleDate(endDate||'-');
}

function buildV3ReportsPdfHeaderHtml(conference,generatedAtText){
  var coreState=conference&&getCanonicalConferenceCoreLink(conference.id)&&window.PlatformIntegration?window.PlatformIntegration.getConferenceCoreState(conference.id):null;
  var conferenceName=esc(coreState&&coreState.core?coreState.core.name:((conference&&((conference.conf&&conference.conf.name)||conference.name))||'المؤتمر'));
  var periodText=esc(getV3ReportsPeriodText(conference));
  var generatedAt=esc(generatedAtText||'');
  return '<section class="settings-section reports-v3-section reports-v3-pdf-meta" style="margin-bottom:10px">'+
    '<div class="settings-section-title">تقرير الحسابات</div>'+
    '<div class="settings-summary-grid" style="grid-template-columns:repeat(3,minmax(160px,1fr))">'+
      '<div class="settings-summary-card"><span>اسم المؤتمر</span><strong style="direction:rtl">'+conferenceName+'</strong></div>'+
      '<div class="settings-summary-card"><span>الفترة</span><strong style="direction:rtl">'+periodText+'</strong></div>'+
      '<div class="settings-summary-card"><span>تاريخ إنشاء التقرير</span><strong style="direction:rtl">'+generatedAt+'</strong></div>'+
    '</div>'+
  '</section>';
}

function createV3ReportsPdfStage(){
  var reportPage=ge('v3ReportsPage');
  var conference=getCurrentConference();
  if(!reportPage||!conference)return null;
  var generatedAtText=(new Date()).toLocaleString('ar-EG');
  var stage=document.createElement('div');
  var wrapper=document.createElement('div');
  var clone=reportPage.cloneNode(true);
  stage.setAttribute('aria-hidden','true');
  stage.style.cssText='position:fixed;left:-10000px;top:0;width:1122px;max-width:none;padding:0;margin:0;background:#ffffff;z-index:-1;overflow:visible;';
  wrapper.style.cssText='width:1122px;max-width:none;padding:20px;background:#ffffff;direction:rtl;';
  clone.id='v3ReportsPdfPage';
  clone.style.width='100%';
  clone.style.maxWidth='none';
  clone.style.margin='0';
  clone.querySelectorAll('.no-print').forEach(function(element){element.remove()});
  Array.prototype.forEach.call(clone.children,function(child){
    if(child&&child.classList)child.classList.add('reports-v3-pdf-section');
  });
  var headerHost=document.createElement('div');
  headerHost.innerHTML=buildV3ReportsPdfHeaderHtml(conference,generatedAtText);
  wrapper.appendChild(headerHost.firstChild);
  wrapper.appendChild(clone);
  stage.appendChild(wrapper);
  document.body.appendChild(stage);
  return {
    stage:stage,
    wrapper:wrapper,
    reportNode:clone,
    conference:conference,
    generatedAtText:generatedAtText
  };
}

function removeV3ReportsPdfStage(stageState){
  if(stageState&&stageState.stage&&stageState.stage.parentNode){
    stageState.stage.parentNode.removeChild(stageState.stage);
  }
}

function captureElementAsCanvas(element,options){
  if(typeof html2canvas!=='function')return Promise.reject(new Error('html2canvas unavailable'));
  if(!element)return Promise.reject(new Error('element unavailable'));
  return waitForCardCaptureAssets(element).then(function(){
    return html2canvas(element,{
      scale:2,
      backgroundColor:'#ffffff',
      useCORS:true,
      logging:false,
      scrollX:0,
      scrollY:0,
      windowWidth:element.scrollWidth||1122,
      windowHeight:element.scrollHeight||element.offsetHeight||0
    });
  }).then(function(canvas){
    if(!options||!options.trim)return canvas;
    var bounds=element.getBoundingClientRect();
    var cropWidth=Math.min(canvas.width,Math.ceil((element.scrollWidth||bounds.width||canvas.width)*(canvas.width/Math.max(1,bounds.width||element.scrollWidth||canvas.width))));
    if(cropWidth>=canvas.width)return canvas;
    var cropped=document.createElement('canvas');
    cropped.width=cropWidth;
    cropped.height=canvas.height;
    var context=cropped.getContext('2d');
    if(!context)return canvas;
    context.drawImage(canvas,0,0,cropWidth,canvas.height,0,0,cropWidth,canvas.height);
    return cropped;
  });
}

function captureV3ReportsSectionCanvases(stageState){
  var sections=[];
  if(stageState&&stageState.wrapper){
    stageState.wrapper.querySelectorAll('.reports-v3-pdf-meta,.reports-v3-hero,.reports-v3-section').forEach(function(section){
      sections.push(section);
    });
  }
  return sections.reduce(function(chain,section){
    return chain.then(function(results){
      return captureElementAsCanvas(section,{trim:true}).then(function(canvas){
        results.push(canvas);
        return results;
      });
    });
  },Promise.resolve([]));
}

function createBlankPdfPageCanvas(width,height){
  var canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  var context=canvas.getContext('2d');
  if(context){
    context.fillStyle='#ffffff';
    context.fillRect(0,0,width,height);
  }
  return canvas;
}

function sliceCanvasVertically(sourceCanvas,startY,height){
  var slice=document.createElement('canvas');
  slice.width=sourceCanvas.width;
  slice.height=height;
  var context=slice.getContext('2d');
  if(context){
    context.fillStyle='#ffffff';
    context.fillRect(0,0,slice.width,slice.height);
    context.drawImage(sourceCanvas,0,startY,sourceCanvas.width,height,0,0,sourceCanvas.width,height);
  }
  return slice;
}

function buildV3ReportsPdfPageCanvases(sectionCanvases){
  var pageWidth=1240;
  var pageHeight=1754;
  var pageMargin=48;
  var pageGap=18;
  var contentWidth=pageWidth-pageMargin*2;
  var contentHeight=pageHeight-pageMargin*2;
  var pages=[];
  var currentPage=createBlankPdfPageCanvas(pageWidth,pageHeight);
  var currentContext=currentPage.getContext('2d');
  var currentY=pageMargin;
  function pushCurrentPage(){
    pages.push(currentPage);
    currentPage=createBlankPdfPageCanvas(pageWidth,pageHeight);
    currentContext=currentPage.getContext('2d');
    currentY=pageMargin;
  }
  sectionCanvases.forEach(function(sectionCanvas){
    if(!sectionCanvas||!currentContext)return;
    var sectionScale=contentWidth/Math.max(1,sectionCanvas.width);
    var renderedHeight=sectionCanvas.height*sectionScale;
    if(renderedHeight<=contentHeight){
      if(currentY>pageMargin&&currentY+renderedHeight>pageHeight-pageMargin){
        pushCurrentPage();
      }
      currentContext.drawImage(sectionCanvas,pageMargin,currentY,contentWidth,renderedHeight);
      currentY+=renderedHeight+pageGap;
      return;
    }
    if(currentY>pageMargin)pushCurrentPage();
    var maxSourceSliceHeight=Math.max(1,Math.floor(contentHeight/sectionScale));
    for(var offsetY=0;offsetY<sectionCanvas.height;offsetY+=maxSourceSliceHeight){
      var sliceHeight=Math.min(maxSourceSliceHeight,sectionCanvas.height-offsetY);
      var sliceCanvas=sliceCanvasVertically(sectionCanvas,offsetY,sliceHeight);
      var sliceRenderedHeight=sliceHeight*sectionScale;
      currentContext.drawImage(sliceCanvas,pageMargin,pageMargin,contentWidth,sliceRenderedHeight);
      offsetY+sliceHeight<sectionCanvas.height?pushCurrentPage():currentY=pageMargin+sliceRenderedHeight+pageGap;
    }
  });
  if(currentY>pageMargin||!pages.length)pages.push(currentPage);
  return pages;
}

function canvasToJpegBytes(canvas,quality){
  var dataUrl=canvas.toDataURL('image/jpeg',quality||0.95);
  var base64=dataUrl.split(',')[1]||'';
  var binary=atob(base64);
  var bytes=new Uint8Array(binary.length);
  for(var index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
  return bytes;
}

function concatenatePdfByteParts(parts){
  var totalLength=0;
  parts.forEach(function(part){totalLength+=part.length});
  var combined=new Uint8Array(totalLength);
  var offset=0;
  parts.forEach(function(part){combined.set(part,offset);offset+=part.length});
  return combined;
}

function encodePdfString(value){
  return new TextEncoder().encode(String(value));
}

function buildSimplePdfFromJpegPages(pageImages){
  var pageWidthPt=595.28;
  var pageHeightPt=841.89;
  var objectCount=2+pageImages.length*3;
  var objectBodies=new Array(objectCount+1);
  var catalogId=1;
  var pagesId=2;
  var pageIds=[];
  var contentIds=[];
  var imageIds=[];
  pageImages.forEach(function(pageImage,pageIndex){
    imageIds[pageIndex]=3+pageIndex*3;
    contentIds[pageIndex]=4+pageIndex*3;
    pageIds[pageIndex]=5+pageIndex*3;
  });
  pageImages.forEach(function(pageImage,pageIndex){
    var imageId=imageIds[pageIndex];
    var contentId=contentIds[pageIndex];
    var pageId=pageIds[pageIndex];
    var imageHeader='<< /Type /XObject /Subtype /Image /Width '+pageImage.width+' /Height '+pageImage.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+pageImage.bytes.length+' >>\nstream\n';
    var imageFooter='\nendstream';
    objectBodies[imageId]=concatenatePdfByteParts([encodePdfString(imageHeader),pageImage.bytes,encodePdfString(imageFooter)]);
    var contentStream='q\n'+pageWidthPt+' 0 0 '+pageHeightPt+' 0 0 cm\n/Im'+(pageIndex+1)+' Do\nQ';
    var contentHeader='<< /Length '+contentStream.length+' >>\nstream\n';
    objectBodies[contentId]=encodePdfString(contentHeader+contentStream+'\nendstream');
    objectBodies[pageId]=encodePdfString('<< /Type /Page /Parent '+pagesId+' 0 R /MediaBox [0 0 '+pageWidthPt+' '+pageHeightPt+'] /Resources << /XObject << /Im'+(pageIndex+1)+' '+imageId+' 0 R >> >> /Contents '+contentId+' 0 R >>');
  });
  objectBodies[catalogId]=encodePdfString('<< /Type /Catalog /Pages '+pagesId+' 0 R >>');
  objectBodies[pagesId]=encodePdfString('<< /Type /Pages /Count '+pageIds.length+' /Kids ['+pageIds.map(function(id){return id+' 0 R'}).join(' ')+'] >>');
  var parts=[encodePdfString('%PDF-1.4\n% Generated offline\n')];
  var offsets=new Array(objectCount+1);
  var currentLength=parts[0].length;
  for(var objectId=1;objectId<=objectCount;objectId++){
    offsets[objectId]=currentLength;
    var prefix=encodePdfString(objectId+' 0 obj\n');
    var suffix=encodePdfString('\nendobj\n');
    parts.push(prefix);
    parts.push(objectBodies[objectId]);
    parts.push(suffix);
    currentLength+=prefix.length+objectBodies[objectId].length+suffix.length;
  }
  var xrefOffset=currentLength;
  var xref='xref\n0 '+(objectCount+1)+'\n0000000000 65535 f \n';
  for(var entryIndex=1;entryIndex<=objectCount;entryIndex++){
    xref+=String(offsets[entryIndex]).padStart(10,'0')+' 00000 n \n';
  }
  var trailer='trailer\n<< /Size '+(objectCount+1)+' /Root '+catalogId+' 0 R >>\nstartxref\n'+xrefOffset+'\n%%EOF';
  parts.push(encodePdfString(xref+trailer));
  return concatenatePdfByteParts(parts);
}

function downloadV3ReportsPdfBlob(blob,fileName){
  var url=URL.createObjectURL(blob);
  var anchor=document.createElement('a');
  anchor.href=url;
  anchor.download=fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(function(){URL.revokeObjectURL(url)},1000);
}

function saveV3ReportsPdf(){
  if(typeof html2canvas!=='function'){
    showToast('تعذر إنشاء ملف PDF لأن مكتبة html2canvas غير متاحة محليًا.','error');
    return false;
  }
  var stageState=createV3ReportsPdfStage();
  if(!stageState){
    showToast('تعذر تجهيز التقرير لإنشاء ملف PDF.','error');
    return false;
  }
  showToast('جارٍ إنشاء ملف PDF...','info');
  captureV3ReportsSectionCanvases(stageState).then(function(sectionCanvases){
    var pageCanvases=buildV3ReportsPdfPageCanvases(sectionCanvases);
    var pageImages=pageCanvases.map(function(canvas){
      return {
        width:canvas.width,
        height:canvas.height,
        bytes:canvasToJpegBytes(canvas,0.95)
      };
    });
    var pdfBytes=buildSimplePdfFromJpegPages(pageImages);
    var pdfCore=stageState.conference&&getCanonicalConferenceCoreLink(stageState.conference.id)&&window.PlatformIntegration?window.PlatformIntegration.getConferenceCoreState(stageState.conference.id):null;
    var conferenceName=safeCardPngFilePart(pdfCore&&pdfCore.core?pdfCore.core.name:((stageState.conference&&((stageState.conference.conf&&stageState.conference.conf.name)||stageState.conference.name))||'المؤتمر'),'المؤتمر');
    var fileName='تقرير-الحسابات-'+conferenceName+'.pdf';
    downloadV3ReportsPdfBlob(new Blob([pdfBytes],{type:'application/pdf'}),fileName);
    removeV3ReportsPdfStage(stageState);
    showToast('تم إنشاء ملف PDF.');
  }).catch(function(error){
    removeV3ReportsPdfStage(stageState);
    if(typeof console!=='undefined'&&console.error)console.error('تعذر إنشاء PDF لتقارير الحسابات:',error);
    showToast('تعذر إنشاء ملف PDF.','error');
  });
  return true;
}

function buildV3FinancialSummarySheet(context){
  var financial=context.financialSummary;
  return {
    name:'Financial Summary',
    rows:[
      ['Metric','Value'],
      ['Accommodation Total',financial.accommodationTotal],
      ['Air Conditioning Total',financial.airConditioningTotal],
      ['Restaurant Total',financial.restaurantTotal],
      ['Additions Total',financial.additionsTotal],
      ['Deductions Total',financial.deductionsTotal],
      ['Subtotal',financial.subtotal],
      ['Grand Total',financial.grandTotal]
    ]
  };
}

function buildV3AccommodationSheet(context){
  var summary=context.accommodationSummary;
  var financial=context.financialSummary;
  var rows=[
    ['Metric','Value'],
    ['Total Persons',summary.totalPersons],
    ['Person Nights',summary.totalPersonNights],
    ['Person Days',summary.totalPersonDays],
    ['Room Nights',summary.roomNights],
    ['Room Days',summary.roomDays],
    ['Occupancy Rate',Math.round((summary.occupancyRate||0)*100)/100],
    ['Pricing Mode',getAccommodationPricingModeLabel(financial.breakdown.accommodation.pricingMode)],
    ['Total Cost',summary.totalCost],
    [],
    ['Night','From','To','Persons','Occupied Rooms','Occupancy Rate','Cost']
  ];
  (summary.dailySummary||[]).forEach(function(item){
    rows.push([item.night,item.date,item.nextDate,item.persons,item.occupiedRooms,Math.round((item.occupancyRate||0)*100)/100,item.cost]);
  });
  rows.push([]);
  rows.push(['Day','Date','Persons','Occupied Rooms','Cost']);
  (summary.daySummary||[]).forEach(function(item){
    rows.push([item.dayNumber,item.date,item.persons,item.occupiedRooms,item.cost]);
  });
  return {name:'Accommodation',rows:rows};
}

function buildV3AirConditioningSheet(context){
  var summary=context.airConditioningSummary;
  var rows=[
    ['Metric','Value'],
    ['Person Days',summary.totalPersonDays],
    ['Room Days',summary.totalRoomDays],
    ['Unit Days',summary.totalUnitDays],
    ['Pricing Mode',getAirConditioningPricingModeLabel(summary.pricingMode)],
    ['Total Cost',summary.totalCost],
    [],
    ['Day','Date','Persons','Rooms','Units','Cost']
  ];
  (summary.daySummary||[]).forEach(function(item){
    rows.push([item.dayNumber,item.date,item.persons,item.rooms,item.units,item.cost]);
  });
  return {name:'Air Conditioning',rows:rows};
}

function buildV3RestaurantSheet(context){
  var summary=context.mealSummary;
  var financial=context.financialSummary;
  var rows=[
    ['Metric','Value'],
    ['Total Meals',financial.breakdown.restaurant.totalMeals],
    ['Breakfast Total',summary.mealTotals.breakfast||0],
    ['Lunch Total',summary.mealTotals.lunch||0],
    ['Dinner Total',summary.mealTotals.dinner||0],
    ['Grand Total',summary.grandTotal],
    [],
    ['Day','Date','Breakfast Total','Lunch Total','Dinner Total','Day Total']
  ];
  (summary.days||[]).forEach(function(day){
    rows.push([day.day,day.date,day.meals.breakfast.total,day.meals.lunch.total,day.meals.dinner.total,day.total]);
  });
  return {name:'Restaurant',rows:rows};
}

function exportV3ReportsExcel(){
  if(typeof XLSX==='undefined'||!XLSX.utils){
    loadXlsxLibrary().then(exportV3ReportsExcel).catch(function(){showToast('تعذر تحميل مكتبة Excel. تحقق من الاتصال وأعد المحاولة.','error');});
    return false;
  }
  var conference=getCurrentConference();
  if(!conference)return false;
  var context=getV3ReportsContext(conference);
  var workbook=XLSX.utils.book_new();
  [
    buildV3FinancialSummarySheet(context),
    buildV3AccommodationSheet(context),
    buildV3AirConditioningSheet(context),
    buildV3RestaurantSheet(context)
  ].forEach(function(sheet){
    var worksheet=XLSX.utils.aoa_to_sheet(sheet.rows);
    XLSX.utils.book_append_sheet(workbook,worksheet,sheet.name);
  });
  XLSX.writeFile(workbook,'V3_Reports_'+sanitizeFinancialReportExcelText((conference.name||'conference'))+'.xlsx',{compression:true});
  showToast('تم تصدير Excel.');
  return true;
}

// ═══════════════════════════════════════════════════════
// STATS BAR
// ═══════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════
// TAB 0: ROOMS
// ═══════════════════════════════════════════════════════

function getAccommodationPersonDisplayName(person){
  if(typeof person==='string'){
    var stringPerson=typeof getPersonById==='function'?getPersonById(person):null;
    return stringPerson&&stringPerson.fullName?stringPerson.fullName:person;
  }
  person=person||{};
  var lookupId=person.personId||(!person.name?person.id:null);
  var resolved=lookupId&&typeof getPersonById==='function'
    ?getPersonById(lookupId):null;
  return resolved&&resolved.fullName?resolved.fullName:(person.name||'');
}

var userManagementAccessState={status:'idle',capabilities:null,flight:null};
var modulePermissionAdministrationAccessState={status:'idle',available:false,flight:null};
function ensureUserManagementAccess(){
  if(userManagementAccessState.flight)return userManagementAccessState.flight;
  if(userManagementAccessState.status!=='idle')return Promise.resolve(userManagementAccessState);
  if(!window.UserManagementReadService||
    typeof window.UserManagementReadService.getActorCapabilities!=='function')return Promise.resolve(userManagementAccessState);
  userManagementAccessState.status='loading';
  userManagementAccessState.flight=window.UserManagementReadService.getActorCapabilities().then(function(response){
    userManagementAccessState.status=response&&response.ok?'loaded':'error';
    userManagementAccessState.capabilities=response&&response.ok
      ?response.data.capabilities:null;
    userManagementAccessState.flight=null;
    if(ge('tab6')&&ge('tab6').style.display!=='none')renderSettings();
    return userManagementAccessState;
  }).catch(function(){
    userManagementAccessState.status='error';
    userManagementAccessState.capabilities=null;
    userManagementAccessState.flight=null;
    if(ge('tab6')&&ge('tab6').style.display!=='none')renderSettings();
    return userManagementAccessState;
  });
  return userManagementAccessState.flight;
}
function ensureModulePermissionAdministrationAccess(){
  if(modulePermissionAdministrationAccessState.flight)return modulePermissionAdministrationAccessState.flight;
  if(modulePermissionAdministrationAccessState.status!=='idle')return Promise.resolve(modulePermissionAdministrationAccessState);
  if(!window.ModulePermissionAdministrationService||
    typeof window.ModulePermissionAdministrationService.probeAvailability!=='function')return Promise.resolve(modulePermissionAdministrationAccessState);
  modulePermissionAdministrationAccessState.status='loading';
  modulePermissionAdministrationAccessState.flight=Promise.all([
    window.ModulePermissionAdministrationService.probeAvailability('conference'),
    window.ModulePermissionAdministrationService.probeAvailability('warehouse'),
    window.ModulePermissionAdministrationService.probeAvailability('reservations')
  ]).then(function(responses){
    var available=responses.some(function(response){return response&&response.ok;});
    modulePermissionAdministrationAccessState.status=available?'loaded':'denied';
    modulePermissionAdministrationAccessState.available=available;
    modulePermissionAdministrationAccessState.flight=null;
    if(ge('tab6')&&ge('tab6').style.display!=='none')renderSettings();
    return modulePermissionAdministrationAccessState;
  }).catch(function(){
    modulePermissionAdministrationAccessState.status='denied';
    modulePermissionAdministrationAccessState.available=false;
    modulePermissionAdministrationAccessState.flight=null;
    if(ge('tab6')&&ge('tab6').style.display!=='none')renderSettings();
    return modulePermissionAdministrationAccessState;
  });
  return modulePermissionAdministrationAccessState.flight;
}
function initializePlatformAdministrationContext(){
  return Promise.all([
    ensureUserManagementAccess(),
    ensureModulePermissionAdministrationAccess()
  ]).then(function(){
    var pending=[];
    if(window.UserManagementUI&&typeof window.UserManagementUI.initialize==='function')
      pending.push(window.UserManagementUI.initialize());
    if(window.ModulePermissionAdministrationUI&&typeof window.ModulePermissionAdministrationUI.initialize==='function')
      pending.push(window.ModulePermissionAdministrationUI.initialize());
    return Promise.allSettled(pending).then(function(){
      if(window.PlatformAdministrationUI&&typeof window.PlatformAdministrationUI.syncSidebar==='function')
        window.PlatformAdministrationUI.syncSidebar();
    });
  });
}

function canEditCurrentConferenceData(){
  var current=getCurrentConference();
  if(!current)return false;
  var decision=currentConferenceRuntimeActivationDecision;
  return !!(decision&&decision.ok===true&&decision.active===true&&
    String(decision.conferenceId||'')===String(current.id||'')&&
    decision.capabilities&&decision.capabilities.edit===true);
}

function currentConferenceSectionCapability(name){
  var current=getCurrentConference(),decision=currentConferenceRuntimeActivationDecision;
  return !!(current&&decision&&decision.ok===true&&decision.active===true&&
    String(decision.conferenceId||'')===String(current.id||'')&&
    decision.capabilities&&decision.capabilities[name]===true);
}

function retryCanonicalConferencePeople(){
  var current=getCurrentConference();
  if(!current||!currentConferenceSectionCapability('people'))return false;
  return hydrateCanonicalConferenceParticipations(current.id).catch(function(){return false;});
}

function retryCanonicalConferenceAccommodation(){
  var current=getCurrentConference(),link=current&&getCanonicalConferenceCoreLink(current.id);
  if(!current||!link||!currentConferenceSectionCapability('accommodation'))return false;
  renderAccommodation();
  return window.PlatformIntegration.hydrateConferenceAccommodation(String(current.id),String(link.remoteConferenceId)).then(function(){renderAccommodation();return true;}).catch(function(){renderAccommodation();return false;});
}

function canEditCurrentConferenceAccommodation(){
  return canEditCurrentConferenceData()&&!!(window.ConferenceEditLockManager&&
    window.ConferenceEditLockManager.canMutateAccommodation());
}

function beginAccommodationEditing(){
  if(!window.ConferenceEditLockManager)return Promise.resolve(false);
  return window.ConferenceEditLockManager.beginAccommodationEdit();
}


function requireAccommodationMutation(){
  return !!(window.ConferenceEditLockManager&&
    window.ConferenceEditLockManager.requireAccommodationMutation());
}

function requireLocalOnlyAccommodationMutation(){
  var current=getCurrentConference();
  if(current&&getCanonicalConferenceCoreLink(current.id)){
    throw new Error('LINKED_CONFERENCE_LEGACY_ACCOMMODATION_FORBIDDEN');
  }
  return requireAccommodationMutation();
}

function normalizeAccommodationSearchText(value){
  var arabicDigits='٠١٢٣٤٥٦٧٨٩';
  var persianDigits='۰۱۲۳۴۵۶۷۸۹';
  return String(value===undefined||value===null?'':value)
    .replace(/[٠-٩]/g,function(digit){return String(arabicDigits.indexOf(digit));})
    .replace(/[۰-۹]/g,function(digit){return String(persianDigits.indexOf(digit));})
    .trim()
    .toLowerCase()
    .replace(/\s+/g,' ');
}

function accommodationRoomMatchesSearch(room,normalizedQuery){
  if(!normalizedQuery)return true;
  if(normalizeAccommodationSearchText(room&&room.number).indexOf(normalizedQuery)!==-1)return true;
  var people=getConferenceRoomPeople(room,getCurrentConference());
  return people.some(function(person){
    var name=typeof getAccommodationPersonDisplayName==='function'
      ?getAccommodationPersonDisplayName(person)
      :(typeof gn==='function'?gn(person):(person&&person.name||''));
    return normalizeAccommodationSearchText(name).indexOf(normalizedQuery)!==-1;
  });
}

function getAccommodationOccupants(room){
  return getConferenceRoomPeopleOnDay(room,undefined,getCurrentConference());
}

function getAccommodationPersonIdentity(person){
  return String((person&&(person.personId||person.id))||'');
}

function reconcileAccommodationRoomKeyHolders(conference){
  (conference&&conference.houses||[]).forEach(function(house){
    (house.floors||[]).forEach(function(floor){
      (floor.rooms||[]).forEach(function(room){
        var holderId=String(room.keyHolderPersonId||'');
        if(holderId&&!getAccommodationOccupants(room).some(function(person){
          return getAccommodationPersonIdentity(person)===holderId;
        }))room.keyHolderPersonId='';
      });
    });
  });
}

function getConferenceTotalDays(conference){
  conference=conference||getCurrentConference();
  var start=conference&&new Date(conference.startDate||conference.start_date||''),end=conference&&new Date(conference.endDate||conference.end_date||'');
  if(!start||isNaN(start.getTime())||!end||isNaN(end.getTime()))return getConferenceOperationalDay(conference);
  start.setHours(0,0,0,0);end.setHours(0,0,0,0);
  return Math.max(1,Math.floor((end.getTime()-start.getTime())/86400000)+1);
}
function getAccommodationViewDay(conference){
  conference=conference||getCurrentConference();
  var realDay=getConferenceOperationalDay(conference);
  if(!conference||accommodationViewDayConferenceId!==String(conference.id)||!accommodationViewDay)return realDay;
  return Math.max(1,Math.min(getConferenceTotalDays(conference),Number(accommodationViewDay)||realDay));
}
function isAccommodationViewOnly(conference){
  conference=conference||getCurrentConference();
  return getAccommodationViewDay(conference)!==getConferenceOperationalDay(conference);
}
function shiftAccommodationViewDay(delta){
  var conference=getCurrentConference();if(!conference)return;
  var next=Math.max(1,Math.min(getConferenceTotalDays(conference),getAccommodationViewDay(conference)+Number(delta||0)));
  accommodationViewDayConferenceId=String(conference.id);
  accommodationViewDay=next===getConferenceOperationalDay(conference)?null:next;
  renderAccommodation();
}
function resetAccommodationViewDay(){accommodationViewDay=null;accommodationViewDayConferenceId=null;renderAccommodation();}

function setAccommodationQuickFilter(filter){
  accommodationQuickFilter=filter||'all';
  renderAccommodation();
}


function toggleAccommodationFloor(key,button){
  var open=accommodationOpenFloors[String(key)]!==true,section=button&&button.closest?button.closest('.accommodation-floor-section'):null;
  if(open)accommodationOpenFloors[String(key)]=true;else delete accommodationOpenFloors[String(key)];
  if(!section)return open;
  section.classList.toggle('is-open',open);
  button.setAttribute('aria-expanded',String(open));
  return open;
}

// Reorders a house's floors by dragging the grip. The order is the floor "position" of the shared house directory.
function reorderAccommodationFloors(houseId,orderedIds){
  var state=canonicalAccommodationState(),house=(state&&state.houses||[]).filter(function(item){return String(item.houseId)===String(houseId);})[0];
  if(!house||!window.CanonicalConferenceHouses||!currentConferenceSectionCapability('accommodationManage'))return Promise.resolve(false);
  var floors=(house.floors||[]).slice(),ids=orderedIds.map(String),byId={},slots=[],next=floors.slice(),updates=[];
  floors.forEach(function(floor,index){byId[String(floor.floorId)]=floor;if(ids.indexOf(String(floor.floorId))>=0)slots.push(index);});
  if(slots.length!==ids.length||ids.some(function(id){return !byId[id];}))return Promise.resolve(false);
  slots.forEach(function(slot,index){next[slot]=byId[ids[index]];});
  // Prefer changing one floor (a position between its new neighbours); renumber the house only when there is no gap.
  var positions=next.map(function(floor){return Number(floor.position);});
  function ascending(list){for(var i=1;i<list.length;i++)if(!(list[i]>list[i-1]))return false;return true;}
  for(var k=0;k<next.length&&!updates.length;k++){
    if(!ascending(positions.filter(function(value,index){return index!==k;})))continue;
    var lo=k>0?positions[k-1]:null,hi=k<next.length-1?positions[k+1]:null,target=lo===null?hi-10:hi===null?lo+10:(hi-lo>=2?Math.floor((lo+hi)/2):null);
    if(target!==null&&isFinite(target)&&target!==positions[k])updates.push({floor:next[k],position:target});
  }
  if(!updates.length)next.forEach(function(floor,index){var position=(index+1)*10;if(Number(floor.position)!==position)updates.push({floor:floor,position:position});});
  if(!updates.length)return Promise.resolve(false);
  var chain=Promise.all(updates.map(function(update){
    return window.CanonicalConferenceHouses.mutate('update_floor',{floorId:update.floor.floorId,expectedRevision:update.floor.revision,name:update.floor.name,position:update.position},{skipRefresh:true});
  })).then(function(){return window.CanonicalConferenceHouses.refresh();});
  return canonicalAccommodationMutation(chain,'✅ تم حفظ ترتيب الأدوار','تعذر حفظ ترتيب الأدوار. تأكد من صلاحية بيوت المؤتمرات ثم حاول مرة أخرى.').then(function(saved){
    if(saved===false&&currentTab===0&&typeof renderAccommodation==='function')renderAccommodation();
    return saved!==false;
  });
}

var accommodationFloorDrag=null;
function accommodationFloorSiblings(section){
  return Array.prototype.filter.call(section.parentNode.children,function(node){return node.classList&&node.classList.contains('accommodation-floor-section')&&node.hasAttribute('data-floor-id');});
}
function finishAccommodationFloorDrag(commit){
  var drag=accommodationFloorDrag;if(!drag)return;
  accommodationFloorDrag=null;
  document.removeEventListener('pointermove',drag.move);document.removeEventListener('pointerup',drag.up);document.removeEventListener('pointercancel',drag.cancel);document.removeEventListener('keydown',drag.key);
  drag.section.classList.remove('is-dragging');
  var host=document.getElementById('tab0');if(host)host.classList.remove('is-floor-dragging');
  var order=accommodationFloorSiblings(drag.section).map(function(node){return node.getAttribute('data-floor-id');});
  var changed=order.join('|')!==drag.original.join('|');
  if(!commit||!changed){
    if(changed)drag.original.forEach(function(id){var node=drag.section.parentNode.querySelector('[data-floor-id="'+id+'"]');if(node)drag.section.parentNode.insertBefore(node,drag.anchor);});
    return;
  }
  reorderAccommodationFloors(drag.houseId,order);
}
document.addEventListener('pointerdown',function(event){
  var grip=event.target&&event.target.closest?event.target.closest('.accommodation-floor-grip'):null;
  if(!grip||accommodationFloorDrag||(event.pointerType==='mouse'&&event.button!==0))return;
  var section=grip.closest('.accommodation-floor-section');if(!section||!section.parentNode)return;
  event.preventDefault();
  var siblings=accommodationFloorSiblings(section),last=siblings[siblings.length-1];
  var drag={section:section,houseId:section.getAttribute('data-house-id'),original:siblings.map(function(node){return node.getAttribute('data-floor-id');}),anchor:last?last.nextSibling:null};
  drag.move=function(moveEvent){
    var y=moveEvent.clientY,target=null;
    accommodationFloorSiblings(section).some(function(node){
      if(node===section)return false;
      var rect=node.getBoundingClientRect();
      if(y<rect.top+rect.height/2){target=node;return true;}
      return false;
    });
    if(target){if(section.nextSibling!==target)target.parentNode.insertBefore(section,target);}
    else{var all=accommodationFloorSiblings(section),end=all[all.length-1];if(end&&end!==section)end.parentNode.insertBefore(section,end.nextSibling);}
    if(y<70)window.scrollBy(0,-18);else if(y>window.innerHeight-70)window.scrollBy(0,18);
  };
  drag.up=function(){finishAccommodationFloorDrag(true);};
  drag.cancel=function(){finishAccommodationFloorDrag(false);};
  drag.key=function(keyEvent){if(keyEvent.key==='Escape')finishAccommodationFloorDrag(false);};
  accommodationFloorDrag=drag;
  section.classList.add('is-dragging');
  var host=document.getElementById('tab0');if(host)host.classList.add('is-floor-dragging');
  document.addEventListener('pointermove',drag.move);document.addEventListener('pointerup',drag.up);document.addEventListener('pointercancel',drag.cancel);document.addEventListener('keydown',drag.key);
});



function renderAccommodationQuickFilters(extraClass,counts){
  var items=[['all','الكل'],['occupied','مشغولة'],['empty','فارغة'],['available','متاحة'],['room-extra-bed','بها سرير إضافي'],['bunk','بها أسرّة علوي/أرضي'],['closed','مغلقة'],['children','أطفال'],['arrived','وصلوا'],['key-delivered','مفتاح مُسلَّم'],['key-not-delivered','مفتاح غير مُسلَّم'],['not-arrived','لم يصلوا'],['extra-beds','نزلاء على سرير إضافي'],['accompanied','مرافقون'],['departed','غادروا']];
  counts=counts||{};
  return '<nav class="accommodation-filter-strip '+String(extraClass||'')+'" aria-label="فلترة سريعة">'+items.map(function(item){return '<button type="button" class="ui-chip filter-item'+(accommodationQuickFilter===item[0]?' is-active active':'')+'" onclick="setAccommodationQuickFilter(\''+item[0]+'\')">'+item[1]+(counts[item[0]]!==undefined?'<i>'+counts[item[0]]+'</i>':'')+'</button>';}).join('')+'</nav>';
}

function updateAccommodationSearch(value){
  var previousInput=ge('accommodationSearchInput'),selectionStart=null,selectionEnd=null,selectionDirection='none';
  if(previousInput&&typeof previousInput.selectionStart==='number'){
    selectionStart=previousInput.selectionStart;
    selectionEnd=previousInput.selectionEnd;
    selectionDirection=previousInput.selectionDirection||'none';
  }
  accommodationSearchQuery=String(value===undefined||value===null?'':value);
  renderAccommodation();
  var input=ge('accommodationSearchInput');
  if(input){
    input.focus();
    if(selectionStart!==null&&typeof input.setSelectionRange==='function'){
      var length=input.value.length;
      input.setSelectionRange(Math.min(selectionStart,length),Math.min(selectionEnd,length),selectionDirection);
    }
  }
}

function clearAccommodationSearch(){
  accommodationSearchQuery='';
  renderAccommodation();
  var input=ge('accommodationSearchInput');
  if(input)input.focus();
}

function renderAccommodationSearchControls(matchCount,isFiltering){
  var value=String(accommodationSearchQuery||'');
  var h='<div class="accommodation-search" role="search">';
  h+='<div class="accommodation-search-controls"><span class="accommodation-search-icon" aria-hidden="true">'+accommodationIcon('search')+'</span><input id="accommodationSearchInput" type="search" value="'+esc(value)+'" placeholder="ابحث بالبيت أو الدور أو الغرفة أو النزيل أو الهاتف أو الكنيسة..." aria-label="ابحث بالبيت أو الدور أو الغرفة أو النزيل أو الهاتف أو الكنيسة" oninput="updateAccommodationSearch(this.value)">';
  h+='<button type="button" class="btn accommodation-search-clear" onclick="clearAccommodationSearch()" '+(value?'':'disabled')+'>مسح '+accommodationIcon('close')+'</button></div>';
  h+='</div>';
  if(isFiltering)h+='<div class="accommodation-search-count" aria-live="polite">'+(matchCount===1?'غرفة واحدة مطابقة':matchCount+' غرف مطابقة')+'</div>';
  return h;
}

// One plain-language explanation for any accommodation failure. Screens keep their own specific messages;
// this is what they fall back to, so no failure ends as a bare "failed" without a reason or a next step.
function describeCanonicalAccommodationFailure(error){
  var diagnostic=error&&error.diagnostic||{},code=String(diagnostic.applicationCode||error&&error.code||''),sqlstate=String(diagnostic.sqlstate||''),status=Number(error&&error.status);
  if(sqlstate==='57014'||/TIMEOUT|TIMED_OUT|TEMPORARILY_UNAVAILABLE/.test(code))return 'الخدمة بطيئة وانتهت المهلة. لم نتأكد هل تم الحفظ. افتح الشاشة وراجع النتيجة قبل إعادة المحاولة.';
  if(code==='ACCOMMODATION_CHILD_ARRIVAL_INHERITED')return 'وصول الطفل تابع لوالده ولا يُسجل منفردًا.';
  if(/REVISION|STALE/.test(code))return 'تغيّرت البيانات من جهاز آخر. حدّث الشاشة ثم أعد المحاولة.';
  if(code==='MODULE_PERMISSION_REQUIRED'||code==='INSUFFICIENT_PRIVILEGE'||status===403)return 'لا توجد لديك صلاحية لهذا الإجراء.';
  if(/DEVICE_SESSION|AUTH_REQUIRED/.test(code))return 'انتهت جلسة الجهاز. أعد فتح التطبيق وسجل الدخول.';
  if(/ROOM_CAPACITY_EXCEEDED|CAPACITY/.test(code))return 'اكتملت سعة الغرفة.';
  if(/GUARDIAN_STAY_REQUIRED/.test(code))return 'سكّن ولي الأمر أولًا في نفس الغرفة.';
  if(/OVERLAP|EXCLUSION|CONFLICT/.test(code)||sqlstate==='23P01')return 'توجد إقامة متداخلة أو تغيّرت البيانات. أعد اختيار الفترة والشخص.';
  if(/^[A-Z][A-Z0-9]*(_[A-Z0-9]+){2,}$/.test(code))return 'تعذر حفظ بيانات التسكين. لو اتكرر أرسل للدعم هذا الرمز: '+code;
  return 'تعذر حفظ بيانات التسكين. تأكد من الإنترنت وحاول مرة أخرى.';
}
function canonicalAccommodationMutation(promise,successMessage,failureMessage){
  var conference=getCurrentConference(),conferenceId=conference&&String(conference.id||''),generation=conferenceTabHydrationGeneration;
  return promise.then(function(result){
    return refreshCanonicalConferenceOperationalDependencies(conferenceId,generation,{accommodationFresh:true}).then(function(){
      if(successMessage)showToast(successMessage);
      return result;
    },function(error){
      var code=String(error&&error.code||'');
      if(code==='CANONICAL_CONFERENCE_SESSION_CHANGED'||code==='CANONICAL_CONFERENCE_SCOPE_CHANGED'||code==='CANONICAL_CONFERENCE_HYDRATION_STALE')throw error;
      showToast('تم تنفيذ العملية، لكن تعذر تحديث البيانات المعروضة. أعد تحميل التسكين للتحقق من النتيجة.','error');
      throw error||{code:'CANONICAL_CONFERENCE_REFRESH_FAILED'};
    });
  }).catch(function(error){
    if(window.console&&typeof window.console.error==='function')window.console.error('Canonical accommodation mutation failed',error&&error.diagnostic||error);
    var message=typeof failureMessage==='function'?failureMessage(error):failureMessage;
    showToast(message||describeCanonicalAccommodationFailure(error),'error');return false;
  });
}

// options.accommodationFresh: the caller just applied a fresh accommodation snapshot, so only what depends on it is read again.
function refreshCanonicalConferenceOperationalDependencies(conferenceId,generation,options){
  var accommodationFresh=!!(options&&options.accommodationFresh===true);
  var tabId=currentTab,key,holder={promise:null};
  invalidateConferenceTabHydration(conferenceId);
  key=conferenceTabHydrationKey(conferenceId,tabId);
  var invalidation=getConferenceTabHydrationInvalidation(conferenceId,tabId);
  // The tab keeps showing its current content while the data refreshes underneath; no loading screen replaces it.
  conferenceTabHydrationStates[key]={status:'loading',conferenceId:String(conferenceId),tabId:tabId,generation:generation,invalidation:invalidation,error:null};
  var restoreView=captureCanonicalConferenceTabViewState();
  function validateScope(){
    var selected=getCurrentConference();
    if(generation!==conferenceTabHydrationGeneration)throw {code:'CANONICAL_CONFERENCE_SESSION_CHANGED'};
    if(!selected||String(selected.id)!==String(conferenceId))throw {code:'CANONICAL_CONFERENCE_SCOPE_CHANGED'};
  }
  function awaitActiveTab(){
    validateScope();
    var activeTab=currentTab;
    if(activeTab===tabId)return Promise.resolve();
    return hydrateConferenceTabDataOnDemand(activeTab).then(function(){validateScope();return currentTab===activeTab?null:awaitActiveTab();});
  }
  function hydrateLatest(){
    var attemptInvalidation=getConferenceTabHydrationInvalidation(conferenceId,tabId);
    var hydrators=[hydrateCanonicalConferenceAccommodation].concat(getConferenceTabHydrators(tabId));
    if(accommodationFresh){
      hydrators=getConferenceTabHydrators(tabId).filter(function(hydrator){return hydrator!==hydrateCanonicalConferenceCore&&hydrator!==hydrateCanonicalConferenceParticipations&&hydrator!==hydrateCanonicalConferenceAccommodation;});
      if(tabId===2||tabId===3||tabId===6)hydrators.push(hydrateCanonicalConferenceAccommodationDependents);
    }
    return runConferenceHydrators(conferenceId,hydrators).then(function(results){
      validateScope();
      if(attemptInvalidation!==getConferenceTabHydrationInvalidation(conferenceId,tabId))return hydrateLatest();
      invalidation=attemptInvalidation;
      conferenceTabHydrationStates[key]={status:'ready',conferenceId:String(conferenceId),tabId:tabId,generation:generation,invalidation:invalidation,error:null};
      if(currentTab===tabId){renderReadyConferenceTab(tabId,conferenceId,generation,invalidation);restoreView();}
      return awaitActiveTab().then(function(){return results;});
    });
  }
  var flight=hydrateLatest().catch(function(error){
    if(generation===conferenceTabHydrationGeneration&&invalidation===getConferenceTabHydrationInvalidation(conferenceId,tabId)){
      conferenceTabHydrationStates[key]={status:isConferenceHydrationDenied(error)?'denied':'error',conferenceId:String(conferenceId),tabId:tabId,generation:generation,invalidation:invalidation,error:String(error&&error.code||error&&error.message||'CANONICAL_CONFERENCE_HYDRATION_FAILED')};
      var current=getCurrentConference();
      if(current&&String(current.id)===String(conferenceId)&&currentTab===tabId)renderConferenceTabHydrationState(tabId,conferenceTabHydrationStates[key]);
    }
    throw error;
  });
  holder.promise=flight.then(function(results){if(conferenceTabHydrationFlights[key]===holder.promise)delete conferenceTabHydrationFlights[key];return results;},function(error){if(conferenceTabHydrationFlights[key]===holder.promise)delete conferenceTabHydrationFlights[key];throw error;});
  conferenceTabHydrationFlights[key]=holder.promise;
  return holder.promise;
}

function canonicalAccommodationState(){
  var current=getCurrentConference(),integration=window.PlatformIntegration;
  return current&&getCanonicalConferenceCoreLink(current.id)&&integration&&typeof integration.getConferenceAccommodationState==='function'?integration.getConferenceAccommodationState(current.id):null;
}

function findCanonicalAccommodationEntity(kind,id,state){
  state=state||canonicalAccommodationState();
  var normalizedId=String(id==null?'':id),found=null;
  (state&&state.houses||[]).some(function(house){
    if(kind==='house'&&String(house.houseId)===normalizedId){found=house;return true;}
    return (house.floors||[]).some(function(floor){
      if(kind==='floor'&&String(floor.floorId)===normalizedId){found=floor;return true;}
      return (floor.rooms||[]).some(function(room){
        if(kind==='room'&&String(room.roomId)===normalizedId){found=room;return true;}
        return (room.occupancies||[]).some(function(occupancy){if(kind==='occupancy'&&String(occupancy.occupancyId)===normalizedId){found=occupancy;return true;}return false;});
      });
    });
  });
  return found;
}

function chooseCanonicalConferenceHouse(){
  var current=getCurrentConference(),conferenceId=current&&String(current.id||''),generation=conferenceTabHydrationGeneration,service=window.CanonicalConferenceHouses;
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  if(!current||!service)return false;
  return service.listRoomOptions(current.id).then(function(directory){
    var selectedConference=getCurrentConference();
    if(generation!==conferenceTabHydrationGeneration||!selectedConference||String(selectedConference.id)!==conferenceId)throw {code:'CANONICAL_CONFERENCE_SCOPE_CHANGED'};
    var houses=(directory&&directory.houses||[]).filter(function(house){return (house.floors||[]).some(function(floor){return (floor.rooms||[]).length;});});
    if(!houses.length){showToast('لا توجد غرف في دليل بيوت المؤتمرات.','neutral');return false;}
    conferenceHouseSelectorState={status:'ready',conferenceId:conferenceId,generation:generation,directory:{houses:houses},selectedHouseId:String(houses[0].houseId),selectedRooms:{},floorOpen:{}};
    renderCanonicalConferenceHouseSelector();
    var modal=ge('conferenceHouseSelectorModal');if(modal){modal.style.display='flex';document.body.classList.add('house-selector-open');}
    return true;
  }).catch(function(error){showToast(String(error&&error.code||'')==='ROOM_CONFERENCE_PERIOD_OVERLAP'?'الغرفة مخصصة لمؤتمر آخر خلال فترة متداخلة.':'تعذر تخصيص غرفة المؤتمر.','error');return false;});
}

function closeCanonicalConferenceHouseSelector(){
  var modal=ge('conferenceHouseSelectorModal');if(modal)modal.style.display='none';
  conferenceHouseSelectorState={status:'idle',conferenceId:null,generation:null,directory:null,selectedHouseId:null,selectedRooms:{},floorOpen:{}};document.body.classList.remove('house-selector-open');
}

function selectCanonicalConferenceHouse(houseId){
  if(conferenceHouseSelectorState.status!=='ready')return false;
  conferenceHouseSelectorState.selectedHouseId=String(houseId||'');conferenceHouseSelectorState.selectedRooms={};conferenceHouseSelectorState.floorOpen={};renderCanonicalConferenceHouseSelector();return true;
}

function toggleCanonicalConferenceRoomSelection(roomId,checked){
  if(conferenceHouseSelectorState.status!=='ready')return false;
  if(checked)conferenceHouseSelectorState.selectedRooms[String(roomId)]=true;else delete conferenceHouseSelectorState.selectedRooms[String(roomId)];
  renderCanonicalConferenceHouseSelector();return true;
}

function canonicalConferenceFloorIsOpen(floorId,index){
  var open=(conferenceHouseSelectorState.floorOpen||{})[String(floorId)];
  return open===undefined?index===0:open===true;
}

function toggleCanonicalConferenceFloorOpen(floorId){
  var state=conferenceHouseSelectorState,house=selectedCanonicalConferenceHouse(),index=house?(house.floors||[]).findIndex(function(floor){return String(floor.floorId)===String(floorId);}):-1;
  if(state.status!=='ready'&&state.status!=='saving'||index<0)return false;
  state.floorOpen=state.floorOpen||{};state.floorOpen[String(floorId)]=!canonicalConferenceFloorIsOpen(floorId,index);
  renderCanonicalConferenceHouseSelector();return true;
}

function toggleCanonicalConferenceFloorSelection(floorId){
  var state=conferenceHouseSelectorState,house=selectedCanonicalConferenceHouse();
  if(state.status!=='ready'||!house)return false;
  var floor=(house.floors||[]).find(function(item){return String(item.floorId)===String(floorId);});
  if(!floor)return false;
  var rooms=(floor.rooms||[]).filter(function(room){return room.assigned!==true&&room.available===true;});
  if(!rooms.length)return false;
  var allSelected=rooms.every(function(room){return state.selectedRooms[String(room.roomId)]===true;});
  rooms.forEach(function(room){if(allSelected)delete state.selectedRooms[String(room.roomId)];else state.selectedRooms[String(room.roomId)]=true;});
  renderCanonicalConferenceHouseSelector();return true;
}

function selectedCanonicalConferenceHouse(){
  var state=conferenceHouseSelectorState;
  return (state.directory&&state.directory.houses||[]).find(function(house){return String(house.houseId)===String(state.selectedHouseId);})||null;
}

function renderCanonicalConferenceHouseSelector(){
  var content=ge('conferenceHouseSelectorContent'),confirmButton=ge('conferenceHouseSelectorConfirm'),state=conferenceHouseSelectorState,house=selectedCanonicalConferenceHouse();
  if(!content||!house)return false;
  var selectedCount=Object.keys(state.selectedRooms||{}).length,previousList=typeof content.querySelector==='function'?content.querySelector('.conference-house-selector-floors'):null,previousScroll=previousList?previousList.scrollTop:0;
  var h='<div class="conference-house-selector-houses">';
  (state.directory.houses||[]).forEach(function(item){h+='<button type="button" class="btn conference-house-selector-house '+(String(item.houseId)===String(house.houseId)?'active':'')+'" '+(state.status==='saving'?'disabled ':'')+'onclick="selectCanonicalConferenceHouse(\''+esc(item.houseId)+'\')">'+esc(item.name)+'</button>';});
  h+='</div><div class="conference-house-selector-summary">المحدد: <strong>'+selectedCount+'</strong> — اختر عدة غرف متاحة من البيت نفسه، ثم أكد الاختيار.</div><div class="conference-house-selector-floors">';
  (house.floors||[]).forEach(function(floor,index){
    var open=canonicalConferenceFloorIsOpen(floor.floorId,index),selectable=(floor.rooms||[]).filter(function(room){return room.assigned!==true&&room.available===true;}),chosen=selectable.filter(function(room){return state.selectedRooms[String(room.roomId)]===true;}).length,allChosen=selectable.length>0&&chosen===selectable.length,busy=state.status==='saving';
    h+='<section class="conference-house-selector-floor'+(open?' is-open':'')+'"><div class="conference-house-selector-floor-head"><button type="button" class="conference-house-selector-floor-toggle" aria-expanded="'+open+'" onclick="toggleCanonicalConferenceFloorOpen(\''+esc(floor.floorId)+'\')"><span class="conference-house-selector-floor-chevron">'+accommodationIcon(open?'chevronUp':'chevronDown')+'</span><h3>'+esc(floor.name)+'</h3><small>'+(selectable.length?chosen+' / '+selectable.length+' متاحة':'لا غرف متاحة')+'</small></button>'+(selectable.length?'<button type="button" class="btn btn-gray btn-sm conference-house-selector-floor-all" '+(busy?'disabled ':'')+'onclick="toggleCanonicalConferenceFloorSelection(\''+esc(floor.floorId)+'\')">'+(allChosen?'إلغاء تحديد الدور':'تحديد الدور كله')+'</button>':'')+'</div>';
    if(open){h+='<div class="conference-house-selector-rooms">';(floor.rooms||[]).forEach(function(room){
      var assigned=room.assigned===true,available=room.available===true,selected=state.selectedRooms[String(room.roomId)]===true,status=assigned?'مخصصة بالفعل':available?'متاحة':'غير متاحة — متداخلة';
      h+='<label class="conference-house-selector-room '+(assigned?'assigned':available?(selected?'selected':''):'unavailable')+'"><input type="checkbox" '+(assigned?'checked disabled':available&&state.status!=='saving'?'onchange="toggleCanonicalConferenceRoomSelection(\''+esc(room.roomId)+'\',this.checked)" '+(selected?'checked':''):'disabled '+(selected?'checked':''))+'><span>غرفة '+esc(room.roomNumber)+'<small>'+status+'</small></span></label>';
    });h+='</div>';}
    h+='</section>';
  });
  content.innerHTML=h+'</div>';
  var nextList=typeof content.querySelector==='function'?content.querySelector('.conference-house-selector-floors'):null;if(nextList&&previousScroll)nextList.scrollTop=previousScroll;
  if(confirmButton){confirmButton.disabled=state.status!=='ready'||selectedCount===0;confirmButton.textContent=state.status==='saving'?'جارٍ تخصيص الغرف...':'تأكيد الغرف المحددة ('+selectedCount+')';}
  return true;
}

function formatCanonicalRoomAssignmentFailure(error){
  var code=String(error&&error.code||'');
  if(code==='ROOM_CONFERENCE_PERIOD_OVERLAP')return 'تداخل مع مؤتمر آخر';
  if(code==='MODULE_PERMISSION_REQUIRED'||code==='INSUFFICIENT_PRIVILEGE')return 'لا توجد صلاحية إدارة';
  if(code==='CANONICAL_CONFERENCE_SCOPE_CHANGED'||code==='CANONICAL_CONFERENCE_SESSION_CHANGED')return 'تغير المؤتمر أو الجلسة';
  return describeCanonicalAccommodationFailure(error);
}

function confirmCanonicalConferenceHouseRooms(){
  var state=conferenceHouseSelectorState,house=selectedCanonicalConferenceHouse(),service=window.CanonicalConferenceHouses,current=getCurrentConference();
  if(state.status!=='ready'||!house||!service||!currentConferenceSectionCapability('accommodationManage'))return false;
  if(!current||String(current.id)!==String(state.conferenceId)||state.generation!==conferenceTabHydrationGeneration)return false;
  var rooms=[];(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(room){if(state.selectedRooms[String(room.roomId)]&&room.available===true&&room.assigned!==true)rooms.push(room);});});
  if(!rooms.length)return false;
  state.status='saving';renderCanonicalConferenceHouseSelector();
  function validateHouseSelectorScope(){var active=getCurrentConference();if(state.generation!==conferenceTabHydrationGeneration)throw {code:'CANONICAL_CONFERENCE_SESSION_CHANGED'};if(!active||String(active.id)!==String(state.conferenceId))throw {code:'CANONICAL_CONFERENCE_SCOPE_CHANGED'};}
  var batchResults=[];
  var batch=(house.houseAssigned?Promise.resolve():service.assign(state.conferenceId,house.houseId,true,null)).then(function(){
    return rooms.reduce(function(chain,room){return chain.then(function(){validateHouseSelectorScope();return service.assignRoom(state.conferenceId,room.roomId,true,null).then(function(){batchResults.push({room:room,ok:true});},function(error){batchResults.push({room:room,ok:false,error:error});});});},Promise.resolve()).then(function(){return {requested:rooms.length,results:batchResults};});
  }).catch(function(error){rooms.forEach(function(room){if(!batchResults.some(function(item){return String(item.room.roomId)===String(room.roomId);}))batchResults.push({room:room,ok:false,error:error});});return {requested:rooms.length,results:batchResults};});
  return canonicalAccommodationMutation(batch,null).then(function(summary){
    if(!summary)return false;
    var refreshed=typeof canonicalAccommodationState==='function'?canonicalAccommodationState():null,assignedRooms={};
    (refreshed&&refreshed.houses||[]).forEach(function(refreshedHouse){(refreshedHouse.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(room){assignedRooms[String(room.roomId)]=true;});});});
    if(refreshed)summary.results.forEach(function(item){item.ok=assignedRooms[String(item.room.roomId)]===true;if(item.ok)delete item.error;});
    var successful=summary.results.filter(function(item){return item.ok;}).length,failed=summary.results.filter(function(item){return !item.ok;});
    closeCanonicalConferenceHouseSelector();
    if(!failed.length){showToast('✅ تم تخصيص '+successful+' غرفة للمؤتمر');return summary;}
    var details=failed.map(function(item){return 'غرفة '+item.room.roomNumber+': '+formatCanonicalRoomAssignmentFailure(item.error);}).join('، ');
    showToast('تم تخصيص '+successful+' من '+summary.requested+' غرفة. '+details,'warning');return summary;
  });
}

function unassignCanonicalConferenceRoom(roomId,revision){
  var current=getCurrentConference(),service=window.CanonicalConferenceHouses;
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  if(!current||!service||!confirm('حذف الغرفة من المؤتمر؟'))return false;
  return canonicalAccommodationMutation(service.assignRoom(current.id,roomId,false,revision),'✅ تم حذف الغرفة من المؤتمر',function(error){return String(error&&error.code||'')==='ROOM_ASSIGNMENT_HAS_OCCUPANCIES'?'لا يمكن حذف غرفة بها إشغالات.':'تعذر حذف الغرفة.';});
}

function unassignCanonicalConferenceHouse(houseId,revision){
  var current=getCurrentConference();
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  if(!current||!window.CanonicalConferenceHouses||!confirm('إلغاء إتاحة البيت لهذا المؤتمر؟'))return false;
  return canonicalAccommodationMutation(window.CanonicalConferenceHouses.assign(current.id,houseId,false,revision),'✅ تم إلغاء إتاحة البيت',function(error){return String(error&&error.code||'')==='HOUSE_ASSIGNMENT_HAS_OCCUPANCIES'?'لا يمكن إلغاء البيت مع وجود نزلاء في غرفه.':'تعذر إلغاء إتاحة البيت.';});
}

function assignCanonicalAccommodation(roomId){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var room=findCanonicalAccommodationEntity('room',roomId);
  if(!room||room.isClosed){alert('لا يمكن إضافة نزيل إلى غرفة مغلقة أو غير موجودة.');return false;}
  var current=getCurrentConference(),integration=window.PlatformIntegration,state=integration&&integration.getConferenceParticipationState(current.id),modal=ge('canonicalAccommodationAssignmentModal');
  var operationalDay=typeof getConferenceOperationalDay==='function'?getConferenceOperationalDay(current):1;
  var active=(state&&state.items||[]).filter(function(item){return item.status==='active';});
  if(!active.length){alert('لا توجد مشاركات نشطة متاحة للتسكين.');return false;}
  if(!modal)return false;
  ge('canonicalAccommodationAssignmentTitle').textContent='اختر النزيل';
  canonicalAccommodationAssignmentDraft={mode:'assign',conferenceId:String(current.id),roomId:String(roomId),participations:active,available:[],selectedParticipationId:null};
  ge('canonicalAccommodationArrivalDay').value=String(operationalDay);
  ge('canonicalAccommodationLeaveDay').value='';
  ge('canonicalAccommodationBedType').value='base';
  ge('canonicalAccommodationExtraPersonType').value='adult';
  ge('canonicalAccommodationReplacementDay').value='';
  ge('canonicalAccommodationReplacementDayField').style.display='none';
  ge('canonicalAccommodationAssignmentSearch').value='';
  ['canonicalAccommodationCategoryFilter','canonicalAccommodationChildFilter','canonicalAccommodationBookingTypeFilter','canonicalAccommodationPeriodFilter','canonicalAccommodationIntakeFilter'].forEach(function(id){var field=ge(id);if(field)field.value='all';});
  ge('canonicalAccommodationAssignmentError').textContent='';
  ge('canonicalAccommodationAssignmentConfirm').disabled=true;
  ge('canonicalAccommodationCreatePerson').style.display=currentConferenceSectionCapability('peopleManage')?'':'none';
  modal.style.display='flex';
  renderCanonicalAccommodationAssignmentCandidates();
  ge('canonicalAccommodationAssignmentSearch').focus();
  return true;
}

function openCanonicalAccommodationPersonDialog(){
  var draft=canonicalAccommodationAssignmentDraft,current=getCurrentConference();
  if(!draft||!current||String(current.id)!==String(draft.conferenceId)||!currentConferenceSectionCapability('accommodationManage'))return false;
  if(!currentConferenceSectionCapability('peopleManage')){ge('canonicalAccommodationAssignmentError').textContent='ليس لديك صلاحية إضافة أشخاص إلى المؤتمر.';return false;}
  personDialogContext={guestRowId:null,childRowId:null,targetField:'',accommodationAssignment:true};
  return openPersonDialog();
}

function resumeCanonicalAccommodationAssignmentForPerson(personId){
  var draft=canonicalAccommodationAssignmentDraft,current=getCurrentConference(),integration=window.PlatformIntegration;
  if(!draft||!current||String(current.id)!==String(draft.conferenceId)||!integration)return false;
  var state=integration.getConferenceParticipationState(current.id);
  var participation=state&&(state.items||[]).find(function(item){return item.status==='active'&&String(item.personId)===String(personId||'');});
  if(!participation)return false;
  draft.participations=(state.items||[]).filter(function(item){return item.status==='active';});
  renderCanonicalAccommodationAssignmentCandidates();
  if(!(draft.available||[]).some(function(item){return String(item.participationId)===String(participation.participationId);})){
    ge('canonicalAccommodationAssignmentError').textContent='تمت إضافة الشخص للمؤتمر، لكنه غير متاح لفترة الإقامة المحددة.';
    return false;
  }
  return selectCanonicalAccommodationParticipation(participation.participationId);
}

var canonicalAccommodationAssignmentDraft=null;
function closeCanonicalAccommodationAssignmentDialog(){
  var modal=ge('canonicalAccommodationAssignmentModal');
  if(modal){modal.style.display='none';modal.style.zIndex='';}
  var roomModal=ge('roomModal');
  if(roomModal)roomModal.style.zIndex='';
  canonicalAccommodationAssignmentDraft=null;
}
function canonicalAccommodationIntervalsOverlap(firstArrival,firstLeave,secondArrival,secondLeave){
  var firstEnd=firstLeave===null||firstLeave===undefined||firstLeave===''?Infinity:Number(firstLeave);
  var secondEnd=secondLeave===null||secondLeave===undefined||secondLeave===''?Infinity:Number(secondLeave);
  return Number(firstArrival)<secondEnd&&Number(secondArrival)<firstEnd;
}
function getCanonicalAccommodationIntervalDraft(){
  var arrivalText=String(ge('canonicalAccommodationArrivalDay').value||'').trim();
  var leaveText=String(ge('canonicalAccommodationLeaveDay').value||'').trim();
  if(!/^\d+$/.test(arrivalText)||!Number.isSafeInteger(Number(arrivalText))||Number(arrivalText)<1)return {error:'أدخل يوم وصول صحيحًا.'};
  if(leaveText!==''&&(!/^\d+$/.test(leaveText)||!Number.isSafeInteger(Number(leaveText))||Number(leaveText)<=Number(arrivalText)))return {error:'يوم المغادرة يجب أن يكون بعد يوم الوصول.'};
  return {arrivalDay:Number(arrivalText),leaveDay:leaveText===''?null:Number(leaveText)};
}
function getCanonicalAccommodationAvailableParticipations(participations,state,arrivalDay,leaveDay,excludeOccupancyId){
  var unavailable={};
  (state&&state.houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(room){(room.occupancies||[]).forEach(function(occupancy){
    if(String(occupancy.occupancyId)===String(excludeOccupancyId||''))return;
    if(occupancy.participationId&&canonicalAccommodationIntervalsOverlap(arrivalDay,leaveDay,occupancy.arrivalDay,occupancy.leaveDay))unavailable[String(occupancy.participationId)]=true;
  });});});});
  return (participations||[]).filter(function(item){return item&&item.status==='active'&&!unavailable[String(item.participationId)];});
}
function canonicalAccommodationBookingPeriodKinds(booking){
  var dynamic=(booking&&booking.attendancePeriods||[]).map(function(period){return String(period&&period.kind||'').trim();}).filter(Boolean);
  return dynamic.length?dynamic:(booking&&booking.attendanceSegmentsSnapshot||[]).map(function(segment){return String(segment||'').trim();}).filter(Boolean);
}
function canonicalAccommodationFamilyGroupKey(item){
  item=item||{};return String(item.familyRootParticipationId||item.participationId||'').trim();
}
function canonicalAccommodationParticipationFamilyContext(item,participations){
  item=item||{};participations=participations||[];
  var participationId=String(item.participationId||'').trim(),rootId=String(item.familyRootParticipationId||'').trim();
  var root=rootId?participations.find(function(member){return String(member.participationId||'')===rootId;}):null;
  var isRoot=!rootId&&!!participationId&&participations.some(function(member){return String(member.familyRootParticipationId||'')===participationId;});
  var isMember=!!rootId||isRoot;
  var reference=item.guardianParticipationId?(item.guardianFullName||'غير محدد'):(rootId?(item.familyRootFullName||root&&root.person&&root.person.fullName||'غير محدد'):'');
  return {isFamily:isMember,isRoot:isRoot,rootParticipationId:isRoot?participationId:rootId,rootFullName:isRoot?String(item.person&&item.person.fullName||'').trim():String(item.familyRootFullName||root&&root.person&&root.person.fullName||'').trim(),label:isRoot?'رب الأسرة':(reference?'تابع لـ: '+reference:'')};
}
function canonicalAccommodationFamilyMatchesBookingType(item,bookingType,participations){
  if(!bookingType||bookingType==='all')return true;
  var familyKey=canonicalAccommodationFamilyGroupKey(item),members=(participations||[]).filter(function(member){return canonicalAccommodationFamilyGroupKey(member)===familyKey;}),familyBookings=[];
  members.forEach(function(member){familyBookings=familyBookings.concat(member.bookings||[]);});
  if(bookingType==='none')return !familyBookings.length;
  return familyBookings.some(function(booking){return String(booking.bookingTypeId||'')===String(bookingType);});
}
function canonicalAccommodationParticipationMatchesFilters(item,filters,participations){
  item=item||{};filters=filters||{};
  var person=item.person||{},bookings=item.bookings||[],isChild=!!item.guardianParticipationId,gender=String(person.gender||'').trim().toLowerCase();
  if(!filters.genders&&filters.gender&&filters.gender!=='all')filters.genders=[filters.gender];
  if(!filters.categories){filters.categories=[];if(filters.child&&filters.child!=='all')filters.categories.push(filters.child);if(filters.family&&filters.family!=='all')filters.categories.push(filters.family);}
  if(!filters.bookingTypes&&filters.bookingType&&filters.bookingType!=='all')filters.bookingTypes=[filters.bookingType];
  if(!filters.periods&&filters.period&&filters.period!=='all')filters.periods=[filters.period];
  var normalizedGender=['male','ذكر','m'].indexOf(gender)>=0?'male':['female','أنثى','انثى','f'].indexOf(gender)>=0?'female':'unspecified';
  var familyKey=canonicalAccommodationFamilyGroupKey(item),familyMembers=(participations||[]).filter(function(member){return canonicalAccommodationFamilyGroupKey(member)===familyKey;}),familySearch=familyMembers.map(function(member){var p=member.person||{};return [p.fullName,p.phone,p.church,member.familyRootFullName,member.guardianFullName].join(' ');}).join(' ');
  if(filters.query&&normalizePersonKey(familySearch||[person.fullName,person.phone,person.church,item.familyRootFullName,item.guardianFullName].join(' ')).indexOf(filters.query)<0)return false;
  if(filters.genders&&filters.genders.length&&filters.genders.indexOf(normalizedGender)<0)return false;
  var familyContext=canonicalAccommodationParticipationFamilyContext(item,participations),categories=filters.categories||[];
  if(categories.length){
    var categoryMatch=(categories.indexOf('children')>=0&&isChild)||(categories.indexOf('adults')>=0&&!isChild)||(categories.indexOf('families')>=0&&familyContext.isFamily)||(categories.indexOf('independent')>=0&&!familyContext.isFamily);
    if(!categoryMatch)return false;
  }
  if(filters.bookingTypes&&filters.bookingTypes.length&&!filters.bookingTypes.some(function(value){return canonicalAccommodationFamilyMatchesBookingType(item,value,participations);}))return false;
  if(filters.periods&&filters.periods.length&&!bookings.some(function(booking){var kinds=canonicalAccommodationBookingPeriodKinds(booking);return filters.periods.some(function(value){return kinds.indexOf(String(value))>=0;});}))return false;
  if(filters.intakeClasses&&filters.intakeClasses.length&&filters.intakeClasses.indexOf(canonicalAccommodationParticipationOverLimit(item,participations)?'over_limit':'primary')<0)return false;
  if(filters.governorates&&filters.governorates.length&&filters.governorates.indexOf(String(person.governorate||'').trim())<0)return false;
  if(filters.cities&&filters.cities.length&&filters.cities.indexOf(canonicalAccommodationPlaceKey(person.cityOrVillage))<0)return false;
  if(filters.churches&&filters.churches.length&&filters.churches.indexOf(String(person.church||'').trim())<0)return false;
  if(filters.serviceSectors&&filters.serviceSectors.length&&filters.serviceSectors.indexOf(String(person.serviceSector||'').trim())<0)return false;
  if(filters.ageGroups&&filters.ageGroups.length&&filters.ageGroups.indexOf(canonicalAccommodationAgeGroup(person))<0)return false;
  return true;
}
function resetCanonicalAccommodationAssignmentFilters(){
  var values={canonicalAccommodationCategoryFilter:'all',canonicalAccommodationChildFilter:'all',canonicalAccommodationFamilyFilter:'all',canonicalAccommodationBookingTypeFilter:'all',canonicalAccommodationPeriodFilter:'all',canonicalAccommodationIntakeFilter:'all'};
  Object.keys(values).forEach(function(id){var field=ge(id);if(field)field.value=values[id];});
  var search=ge('canonicalAccommodationAssignmentSearch');if(search)search.value='';
  return renderCanonicalAccommodationAssignmentCandidateList();
}
function canonicalAccommodationRoomCheckedFilterValues(name){
  return Array.from(document.querySelectorAll('#roomModal .canonical-room-filter-check[name="'+name+'"]:checked')).map(function(input){return input.value;});
}
function canonicalAccommodationRoomCandidateFilterState(query){
  return {query:normalizePersonKey(query||''),genders:canonicalAccommodationRoomCheckedFilterValues('roomFilterGender'),categories:canonicalAccommodationRoomCheckedFilterValues('roomFilterCategory'),bookingTypes:canonicalAccommodationRoomCheckedFilterValues('roomFilterBookingType'),periods:canonicalAccommodationRoomCheckedFilterValues('roomFilterPeriod'),intakeClasses:canonicalAccommodationRoomCheckedFilterValues('roomFilterIntake'),governorates:canonicalAccommodationRoomCheckedFilterValues('roomFilterGovernorate'),cities:canonicalAccommodationRoomCheckedFilterValues('roomFilterCity'),churches:canonicalAccommodationRoomCheckedFilterValues('roomFilterChurch'),serviceSectors:canonicalAccommodationRoomCheckedFilterValues('roomFilterServiceSector'),ageGroups:canonicalAccommodationRoomCheckedFilterValues('roomFilterAge')};
}
function refreshCanonicalAccommodationRoomCandidateLists(){
  if(!canonicalAccommodationRoomEditorDraft)return false;
  if(ge('roomAddPanel')){canonicalAccommodationRoomAddState.expanded=false;renderCanonicalAccommodationRoomAddPanel();}
  document.querySelectorAll('#roomModal .canonical-room-slot-candidates.is-open').forEach(function(list){var input=list.parentElement&&list.parentElement.querySelector('input[type="search"]');if(!input)return;var replacement=input.id.match(/^canonicalRoomReplacementSearch_(.+)$/),slot=input.id.match(/^canonicalRoomSlotSearch_(.+)$/);if(replacement)renderCanonicalAccommodationReplacementCandidates(replacement[1]);else if(slot)renderCanonicalAccommodationRoomSlotCandidates(slot[1]);});
  return true;
}
function updateCanonicalAccommodationRoomFilterSummary(){
  updateCanonicalAccommodationRoomFilterSectionCounts();
  var count=document.querySelectorAll('#roomModal .canonical-room-filter-check:checked').length,badge=ge('canonicalRoomFilterCount');
  if(badge){badge.textContent=String(count);badge.hidden=count===0;}
  var button=ge('canonicalRoomFilterToggle');if(button)button.setAttribute('aria-label',count?'فلترة الأشخاص، '+count+' فلاتر نشطة':'فلترة الأشخاص');
}
function resetCanonicalAccommodationRoomCandidateFilters(){
  document.querySelectorAll('#roomModal .canonical-room-filter-check:checked').forEach(function(input){input.checked=false;});
  updateCanonicalAccommodationRoomFilterSummary();
  return refreshCanonicalAccommodationRoomCandidateLists();
}
function canonicalAccommodationRoomFilterOption(name,value,label){
  return '<label class="canonical-room-filter-option"><input class="canonical-room-filter-check" type="checkbox" name="'+name+'" value="'+esc(value)+'" onchange="updateCanonicalAccommodationRoomFilterSummary();refreshCanonicalAccommodationRoomCandidateLists()"><span>'+esc(label)+'</span></label>';
}
function filterCanonicalAccommodationRoomFilterOptions(input){
  var needle=normalizePersonKey(input&&input.value||'');
  Array.from(input.parentElement.querySelectorAll('.canonical-room-filter-option')).forEach(function(option){option.hidden=!!needle&&normalizePersonKey(option.textContent||'').indexOf(needle)<0;});
}
function updateCanonicalAccommodationRoomFilterSectionCounts(){
  Array.from(document.querySelectorAll('#roomModal .canonical-room-filter-section')).forEach(function(section){
    var count=section.querySelectorAll('.canonical-room-filter-check:checked').length,badge=section.querySelector('.canonical-room-filter-section-count');
    if(badge){badge.textContent=String(count);badge.hidden=count===0;}
    if(count)section.open=true;
  });
}
function canonicalAccommodationPlaceKey(value){
  return String(value||'').trim().toLowerCase().replace(/[\u064B-\u0652\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/\s+/g,'').replace(/^ال/,'');
}
function canonicalAccommodationHousedRoomNumbers(){
  var map={};
  (canonicalAccommodationState().houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(room){(room.occupancies||[]).forEach(function(item){if(item.participationStatus==='active'&&!map[String(item.participationId)])map[String(item.participationId)]=room.roomNumber;});});});});
  return map;
}
function populateCanonicalAccommodationRoomCandidateFilters(participations){
  var panel=ge('canonicalRoomCandidateFilterPanel');if(!panel)return false;
  var types={},periods={},governorates={},cities={},citySpellings={},churches={},sectors={},ageGroups={};
  (participations||[]).forEach(function(item){var person=item.person||{},governorate=String(person.governorate||'').trim(),city=String(person.cityOrVillage||'').trim(),church=String(person.church||'').trim();if(governorate)governorates[governorate]=governorate;var sector=String(person.serviceSector||'').trim();if(sector)sectors[sector]=canonicalAccommodationServiceSectorLabels[sector]||sector;ageGroups[canonicalAccommodationAgeGroup(person)]=true;if(city){var cityKey=canonicalAccommodationPlaceKey(city);citySpellings[cityKey]=citySpellings[cityKey]||{};citySpellings[cityKey][city]=(citySpellings[cityKey][city]||0)+1;}if(church)churches[church]=church;(item.bookings||[]).forEach(function(booking){if(booking.bookingTypeId)types[String(booking.bookingTypeId)]=String(booking.bookingTypeNameSnapshot||'نوع اشتراك بدون اسم');(booking.attendancePeriods&&booking.attendancePeriods.length?booking.attendancePeriods:canonicalAccommodationBookingPeriodKinds(booking).map(function(kind){return {kind:kind,label:kind};})).forEach(function(period){var kind=String(period&&period.kind||'');if(kind)periods[kind]=String(period.label||kind);});});});
  Object.keys(citySpellings).forEach(function(key){var spellings=citySpellings[key];cities[key]=Object.keys(spellings).sort(function(a,b){return spellings[b]-spellings[a];})[0];});
  var sections=[],section=null;
  function begin(title,searchable){section={title:title,searchable:!!searchable,options:[]};sections.push(section);}
  function add(name,value,label){section.options.push(canonicalAccommodationRoomFilterOption(name,value,label));}
  begin('النوع');
  add('roomFilterGender','male','ذكر');add('roomFilterGender','female','أنثى');add('roomFilterGender','unspecified','غير محدد');
  begin('الفئة');
  add('roomFilterCategory','children','أطفال');add('roomFilterCategory','adults','بالغون');add('roomFilterCategory','families','أسرة');add('roomFilterCategory','independent','مستقل');
  begin('الفئة العمرية');
  ['under12','12to17','18to29','30to49','50plus','unknown'].filter(function(key){return ageGroups[key];}).forEach(function(key){add('roomFilterAge',key,canonicalAccommodationAgeGroupLabels[key]);});
  begin('قطاع الخدمة');
  Object.keys(sectors).sort(function(a,b){return sectors[a].localeCompare(sectors[b],'ar');}).forEach(function(key){add('roomFilterServiceSector',key,sectors[key]);});
  if((participations||[]).some(function(item){return canonicalAccommodationParticipationOverLimit(item);})){begin('تصنيف الحجز');add('roomFilterIntake','primary','أساسي');add('roomFilterIntake','over_limit','بعد الحد');}
  begin('نوع الاشتراك');
  add('roomFilterBookingType','none','بدون نوع اشتراك');
  Object.keys(types).sort(function(a,b){return types[a].localeCompare(types[b],'ar');}).forEach(function(id){add('roomFilterBookingType',id,types[id]);});
  begin('فترة الإقامة');
  Object.keys(periods).sort(function(a,b){return periods[a].localeCompare(periods[b],'ar');}).forEach(function(kind){add('roomFilterPeriod',kind,periods[kind]);});
  begin('المحافظة',true);
  Object.keys(governorates).sort(function(a,b){return a.localeCompare(b,'ar');}).forEach(function(value){add('roomFilterGovernorate',value,value);});
  begin('القرية / المدينة',true);
  Object.keys(cities).sort(function(a,b){return cities[a].localeCompare(cities[b],'ar');}).forEach(function(key){add('roomFilterCity',key,cities[key]);});
  begin('الكنيسة',true);
  Object.keys(churches).sort(function(a,b){return a.localeCompare(b,'ar');}).forEach(function(value){add('roomFilterChurch',value,value);});
  panel.innerHTML=sections.filter(function(item){return item.options.length;}).map(function(item){return '<details class="canonical-room-filter-section"><summary><span>'+esc(item.title)+'</span><b class="canonical-room-filter-section-count" hidden></b></summary>'+(item.searchable&&item.options.length>6?'<input type="search" class="canonical-room-filter-search" placeholder="بحث في '+esc(item.title)+'" aria-label="بحث في '+esc(item.title)+'" oninput="filterCanonicalAccommodationRoomFilterOptions(this)">':'')+'<div class="canonical-room-filter-options">'+item.options.join('')+'</div></details>';}).join('')+'<div class="canonical-room-filter-footer"<button type="button" class="btn btn-gray btn-sm" onclick="resetCanonicalAccommodationRoomCandidateFilters()">مسح الفلاتر</button></div>';
  updateCanonicalAccommodationRoomFilterSummary();return true;
}
function renderCanonicalAccommodationAssignmentCandidates(){
  var draft=canonicalAccommodationAssignmentDraft,error=ge('canonicalAccommodationAssignmentError'),container=ge('canonicalAccommodationAssignmentCandidates');
  if(!draft||!error||!container)return false;
  var interval=getCanonicalAccommodationIntervalDraft(),bedType=ge('canonicalAccommodationBedType').value;
  ge('canonicalAccommodationExtraPersonTypeField').style.display=bedType==='extra'?'block':'none';
  if(interval.error){error.textContent=interval.error;return false;}
  var current=getCurrentConference(),state=canonicalAccommodationState();
  if(!current||String(current.id)!==draft.conferenceId||!state||!findCanonicalAccommodationEntity('room',draft.roomId,state)){error.textContent='تغيرت بيانات التسكين أو الصلاحيات. أعد فتح عملية التسكين.';return false;}
  draft.arrivalDay=interval.arrivalDay;draft.leaveDay=interval.leaveDay;
  draft.available=getCanonicalAccommodationAvailableParticipations(draft.participations,state,interval.arrivalDay,interval.leaveDay,draft.occupancyId);
  var priorSelection=String(draft.selectedParticipationId||'');
  var originalSelection=draft.mode==='edit'?String(draft.participationId):'';
  var nextSelection=priorSelection||originalSelection;
  if(!draft.available.some(function(item){return String(item.participationId)===nextSelection;}))nextSelection='';
  draft.selectedParticipationId=nextSelection||null;
  populateCanonicalAccommodationCandidateFilters();
  syncCanonicalAccommodationReplacementFields();
  error.textContent='';ge('canonicalAccommodationAssignmentConfirm').disabled=!draft.selectedParticipationId;
  renderCanonicalAccommodationAssignmentCandidateList();return true;
}
function populateCanonicalAccommodationCandidateFilters(){
  var draft=canonicalAccommodationAssignmentDraft,typeSelect=ge('canonicalAccommodationBookingTypeFilter'),periodSelect=ge('canonicalAccommodationPeriodFilter');
  if(!draft||!typeSelect||!periodSelect)return false;
  var intakeSelect=ge('canonicalAccommodationIntakeFilter');if(intakeSelect)intakeSelect.hidden=!(draft.available||[]).some(function(item){return canonicalAccommodationParticipationOverLimit(item);});
  var selectedType=typeSelect.value||'all',selectedPeriod=periodSelect.value||'all',types={},periods={};
  (draft.available||[]).forEach(function(item){(item.bookings||[]).forEach(function(booking){
    if(booking.bookingTypeId)types[booking.bookingTypeId]=booking.bookingTypeNameSnapshot||'نوع اشتراك بدون اسم';
    if((booking.attendancePeriods||[]).length)(booking.attendancePeriods||[]).forEach(function(period){periods[String(period.kind)]=String(period.label||period.kind);});
    else (booking.attendanceSegmentsSnapshot||[]).forEach(function(segment){periods[String(segment)]=String(segment);});
  });});
  typeSelect.innerHTML='<option value="all">كل أنواع الاشتراك</option><option value="none">بدون نوع اشتراك</option>'+Object.keys(types).sort(function(a,b){return types[a].localeCompare(types[b],'ar');}).map(function(id){return '<option value="'+esc(id)+'">'+esc(types[id])+'</option>';}).join('');
  periodSelect.innerHTML='<option value="all">كل فترات الحضور</option>'+Object.keys(periods).sort(function(a,b){return periods[a].localeCompare(periods[b],'ar');}).map(function(code){return '<option value="'+esc(code)+'">'+esc(periods[code])+'</option>';}).join('');
  typeSelect.value=Object.prototype.hasOwnProperty.call(types,selectedType)||selectedType==='all'||selectedType==='none'?selectedType:'all';
  periodSelect.value=Object.prototype.hasOwnProperty.call(periods,selectedPeriod)||selectedPeriod==='all'?selectedPeriod:'all';
  return true;
}
function renderCanonicalAccommodationAssignmentCandidateList(){
  var draft=canonicalAccommodationAssignmentDraft,list=ge('canonicalAccommodationAssignmentList'),input=ge('canonicalAccommodationAssignmentSearch');
  if(!draft||!list)return false;
  var filters={query:normalizePersonKey(input&&input.value||''),gender:ge('canonicalAccommodationCategoryFilter')&&ge('canonicalAccommodationCategoryFilter').value||'all',child:(function(value){return value==='children'||value==='adults'?value:'all';})(ge('canonicalAccommodationChildFilter')&&ge('canonicalAccommodationChildFilter').value||'all'),family:(function(value){return value==='families'||value==='independent'?value:'all';})(ge('canonicalAccommodationChildFilter')&&ge('canonicalAccommodationChildFilter').value||'all'),bookingType:ge('canonicalAccommodationBookingTypeFilter')&&ge('canonicalAccommodationBookingTypeFilter').value||'all',period:ge('canonicalAccommodationPeriodFilter')&&ge('canonicalAccommodationPeriodFilter').value||'all',intakeClasses:(function(value){return value==='primary'||value==='over_limit'?[value]:[];})(ge('canonicalAccommodationIntakeFilter')&&ge('canonicalAccommodationIntakeFilter').value||'all')};list.innerHTML='';
  var candidates=draft.available||[];
  var shown=0;candidates.forEach(function(item){var person=item.person||{},bookings=item.bookings||[],isChild=!!item.guardianParticipationId,gender=String(person.gender||'').toLowerCase();if(!canonicalAccommodationParticipationMatchesFilters(item,filters,draft.participations))return;
    var selected=String(draft.selectedParticipationId)===String(item.participationId);
    var button=document.createElement('button');button.type='button';button.className='canonical-accommodation-person-option'+(selected?' selected':'');button.setAttribute('role','option');button.setAttribute('aria-selected',selected?'true':'false');
    var icon=document.createElement('span');icon.className='canonical-accommodation-person-icon';icon.setAttribute('aria-hidden','true');icon.textContent=selected?'✓':'●';
    var text=document.createElement('span');text.className='canonical-accommodation-person-text';var name=document.createElement('strong');name.textContent=person.fullName||'';text.appendChild(name);if(canonicalAccommodationParticipationOverLimit(item)){var intakeMark=document.createElement('span');intakeMark.className='accommodation-intake-mark';intakeMark.textContent='بعد الحد';text.appendChild(intakeMark);}
    var bookingLabels=bookings.map(function(booking){return booking.bookingTypeNameSnapshot;}).filter(Boolean),familyLabel=canonicalAccommodationParticipationFamilyContext(item,draft.participations).label,secondary=[familyLabel,canonicalAccommodationPersonAgeText(person),person.phone,person.church,isChild?'طفل — ولي الأمر: '+(item.guardianFullName||'غير محدد'):(gender||'الجنس غير محدد'),bookingLabels.length?bookingLabels.join('، '):'بدون نوع اشتراك'].filter(Boolean).join(' • ');if(secondary){var detail=document.createElement('small');detail.textContent=secondary;text.appendChild(detail);}
    var arrow=document.createElement('span');arrow.className='canonical-accommodation-person-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent='‹';
    button.appendChild(icon);button.appendChild(text);button.appendChild(arrow);button.onclick=function(){selectCanonicalAccommodationParticipation(item.participationId);};list.appendChild(button);shown++;
  });
  if(!shown)list.innerHTML='<div class="ui-state modal-empty-state">لا توجد نتائج</div>';
  var count=ge('canonicalAccommodationAssignmentResultCount');if(count)count.textContent='النتائج المطابقة: '+shown+' من '+candidates.length;
  var selectedItem=candidates.find(function(item){return String(item.participationId)===String(draft.selectedParticipationId||'');});
  var selectedLabel=ge('canonicalAccommodationSelectedPerson');if(selectedLabel)selectedLabel.textContent=selectedItem&&selectedItem.person&&selectedItem.person.fullName?selectedItem.person.fullName:'اختر شخصًا أولًا';
  return shown;
}
function selectCanonicalAccommodationParticipation(participationId){
  var draft=canonicalAccommodationAssignmentDraft;
  if(!draft||!(draft.available||[]).some(function(item){return String(item.participationId)===String(participationId);}))return false;
  draft.selectedParticipationId=String(participationId);syncCanonicalAccommodationReplacementFields();ge('canonicalAccommodationAssignmentConfirm').disabled=false;renderCanonicalAccommodationAssignmentCandidateList();return true;
}
function syncCanonicalAccommodationReplacementFields(){
  var draft=canonicalAccommodationAssignmentDraft,field=ge('canonicalAccommodationReplacementDayField'),input=ge('canonicalAccommodationReplacementDay');
  if(!draft||!field||!input)return false;
  var replacing=draft.mode==='edit'&&String(draft.selectedParticipationId||'')!==String(draft.participationId||'');
  field.style.display=replacing?'block':'none';
  if(replacing&&!input.value)input.value=String(draft.originalArrivalDay);
  return replacing;
}
function formatCanonicalAccommodationAssignmentFailure(error){
  var code=String(error&&(error.applicationCode||error.diagnostic&&error.diagnostic.applicationCode)||error&&error.code||'');
  if(code==='PLATFORM_OPERATION_NOT_ALLOWED'||/PLATFORM_OPERATION_NOT_ALLOWED/.test(String(error&&error.message||'')))return 'هذا التعديل على هيكل الغرفة (إغلاق الغرفة أو تعديل بياناتها) غير متاح من قاعدة البيانات حاليًا. السرير الإضافي والتسكين غير متأثرين.';
  if(/CLOSURE_CONFLICT/.test(code)||/CLOSURE_CONFLICT/.test(String(error&&error.message||'')))return 'لا يمكن إغلاق الغرفة لأن بها إقامات نشطة حالية أو قادمة. احذفها أو انقلها أولًا ثم أغلق الغرفة.';
  if(code==='23P01'||/OVERLAP|EXCLUSION|CONFLICT/.test(code))return 'تغيرت بيانات التسكين على جهاز آخر أو توجد إقامة متداخلة. أعد اختيار الفترة والشخص.';
  if(code==='FAMILY_CHILD_GUARDIAN_MISMATCH'||/FAMILY_CHILD_GUARDIAN_MISMATCH/.test(String(error&&error.message||'')))return 'الطفل مرتبط بولي أمر مختلف. اختر ولي الأمر المرتبط به من المشاركين، ولا يمكن تغيير العلاقة من التسكين.';
  if(/SHARED_CHILD_GUARDIAN/.test(code)||/SHARED_CHILD_GUARDIAN/.test(String(error&&error.message||'')))return 'إقامة الطفل مع المرافق تتطلب ربطه بمرافق نشط ومسكن في الغرفة نفسها طوال الفترة.';
  if(/CAPACITY|FULL/.test(code))return 'لا توجد سعة متاحة لهذه الفترة.';
  return describeCanonicalAccommodationFailure(error);
}
function confirmCanonicalAccommodationAssignment(){
  var draft=canonicalAccommodationAssignmentDraft,error=ge('canonicalAccommodationAssignmentError'),button=ge('canonicalAccommodationAssignmentConfirm');
  if(!draft||!error||!draft.selectedParticipationId||button&&button.disabled)return false;
  var interval=getCanonicalAccommodationIntervalDraft(),current=getCurrentConference();
  if(interval.error){error.textContent=interval.error;return false;}
  if(!current||String(current.id)!==draft.conferenceId||!currentConferenceSectionCapability('accommodationManage')){error.textContent='تغيرت بيانات التسكين أو الصلاحيات. أعد فتح عملية التسكين.';return false;}
  var participationState=window.PlatformIntegration&&window.PlatformIntegration.getConferenceParticipationState(current.id);
  var activeParticipations=(participationState&&participationState.items||[]).filter(function(item){return item.status==='active';});
  var available=getCanonicalAccommodationAvailableParticipations(activeParticipations,canonicalAccommodationState(),interval.arrivalDay,interval.leaveDay,draft.occupancyId);
  if(!available.some(function(item){return String(item.participationId)===String(draft.selectedParticipationId);})){
    error.textContent='تغيرت بيانات التسكين على جهاز آخر أو توجد إقامة متداخلة. أعد اختيار الفترة والشخص.';renderCanonicalAccommodationAssignmentCandidates();return false;
  }
  var payload={roomId:draft.roomId,participationId:draft.selectedParticipationId,arrivalDay:interval.arrivalDay,leaveDay:interval.leaveDay,bedType:ge('canonicalAccommodationBedType').value,extraBedPersonType:ge('canonicalAccommodationBedType').value==='extra'?ge('canonicalAccommodationExtraPersonType').value:null};
  if(draft.mode==='edit'){
    var occupancy=findCanonicalAccommodationEntity('occupancy',draft.occupancyId);
    if(!occupancy||String(occupancy.participationId)!==String(draft.participationId)||Number(occupancy.revision)!==Number(draft.revision)){
      error.textContent='تغيرت بيانات التسكين على جهاز آخر. أعد فتح تعديل الإقامة.';return false;
    }
    payload.occupancyId=draft.occupancyId;payload.expectedRevision=draft.revision;
  }
  if(draft.mode==='edit'&&canonicalAccommodationOccupancyFlights[String(current.id)+':'+String(draft.occupancyId)]){
    error.textContent='توجد عملية أخرى قيد التنفيذ لهذا النزيل. انتظر اكتمالها ثم أعد المحاولة.';return false;
  }
  button.disabled=true;
  var isReplacement=draft.mode==='edit'&&String(draft.selectedParticipationId)!==String(draft.participationId);
  var replacementDayText=isReplacement?String(ge('canonicalAccommodationReplacementDay').value||'').trim():'';
  if(isReplacement&&(!/^\d+$/.test(replacementDayText)||Number(replacementDayText)<draft.originalArrivalDay||(draft.originalLeaveDay!==null&&Number(replacementDayText)>=draft.originalLeaveDay))){error.textContent='يوم سريان الاستبدال خارج فترة الإقامة.';button.disabled=false;return false;}
  if(isReplacement&&(interval.arrivalDay!==draft.originalArrivalDay||interval.leaveDay!==draft.originalLeaveDay)){error.textContent='احفظ تعديل فترة الإقامة أولًا، ثم افتح الاستبدال وحدد يوم سريانه.';button.disabled=false;return false;}
  function executeAssignmentMutation(){
    var mutation=draft.mode==='edit'
      ?(isReplacement
        ?window.PlatformIntegration.replaceConferenceAccommodation(current.id,{occupancyId:draft.occupancyId,expectedRevision:draft.revision,replacementParticipationId:draft.selectedParticipationId,effectiveDay:Number(replacementDayText),bedType:payload.bedType,extraBedPersonType:payload.extraBedPersonType})
        :window.PlatformIntegration.moveConferenceAccommodation(current.id,payload))
      :window.PlatformIntegration.assignConferenceAccommodation(current.id,payload);
    return canonicalAccommodationMutation(mutation,'✅ تم حفظ بيانات الغرفة',formatCanonicalAccommodationAssignmentFailure);
  }
  var saved=draft.mode==='edit'
    ?runCanonicalAccommodationOccupancyMutation(current.id,draft.occupancyId,executeAssignmentMutation)
    :Promise.resolve().then(executeAssignmentMutation);
  return Promise.resolve(saved).then(function(result){
    if(result){
      if(canonicalAccommodationAssignmentDraft===draft)closeCanonicalAccommodationAssignmentDialog();
      // Refresh the underlying room after a successful canonical stay mutation.
      var roomEditor=canonicalAccommodationRoomEditorDraft;
      if(roomEditor&&String(roomEditor.roomId)===String(draft.roomId)&&ge('roomModal').style.display!=='none'){
        openCanonicalAccommodationRoomDetails(draft.roomId);
      }
      return result;
    }
    if(canonicalAccommodationAssignmentDraft===draft){button.disabled=false;error.textContent='تعذر حفظ بيانات التسكين.';}
    return false;
  },function(){
    if(canonicalAccommodationAssignmentDraft===draft){button.disabled=false;error.textContent='تعذر حفظ بيانات التسكين.';}
    return false;
  });
}

function editCanonicalAccommodation(occupancyId){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var current=getCurrentConference(),integration=window.PlatformIntegration,occupancy=findCanonicalAccommodationEntity('occupancy',occupancyId),modal=ge('canonicalAccommodationAssignmentModal');
  if(!current||!integration||!occupancy||!modal)return false;
  var participationState=integration.getConferenceParticipationState(current.id),participations=(participationState&&participationState.items||[]).filter(function(item){return item.status==='active';});
  if(!participations.some(function(item){return String(item.participationId)===String(occupancy.participationId);})){showToast('لم تعد مشاركة النزيل نشطة.','error');return false;}
  canonicalAccommodationAssignmentDraft={mode:'edit',conferenceId:String(current.id),roomId:String(occupancy.roomId||canonicalAccommodationOccupancyRoomId(occupancy.occupancyId)),occupancyId:String(occupancy.occupancyId),revision:Number(occupancy.revision),participationId:String(occupancy.participationId),participations:participations,available:[],selectedParticipationId:String(occupancy.participationId),originalArrivalDay:Number(occupancy.arrivalDay),originalLeaveDay:occupancy.leaveDay==null?null:Number(occupancy.leaveDay)};
  ge('canonicalAccommodationAssignmentTitle').textContent='تعديل أو استبدال النزيل';
  ge('canonicalAccommodationArrivalDay').value=String(occupancy.arrivalDay);
  ge('canonicalAccommodationLeaveDay').value=occupancy.leaveDay==null?'':String(occupancy.leaveDay);
  ge('canonicalAccommodationBedType').value=occupancy.bedType;
  ge('canonicalAccommodationExtraPersonType').value=occupancy.extraBedPersonType||'adult';
  ge('canonicalAccommodationReplacementDay').value=String(occupancy.arrivalDay);
  ge('canonicalAccommodationReplacementDayField').style.display='none';
  // Editing an existing stay must display its current person rather than a blank search.
  // Keep the canonical participation id selected; typing another name is an explicit replacement.
  var currentParticipant=participations.find(function(item){return String(item.participationId)===String(occupancy.participationId);});
  ge('canonicalAccommodationAssignmentSearch').value=currentParticipant&&currentParticipant.person&&currentParticipant.person.fullName||occupancy.person&&occupancy.person.fullName||'';
  ['canonicalAccommodationCategoryFilter','canonicalAccommodationChildFilter','canonicalAccommodationBookingTypeFilter','canonicalAccommodationPeriodFilter','canonicalAccommodationIntakeFilter'].forEach(function(id){var field=ge(id);if(field)field.value='all';});
  ge('canonicalAccommodationAssignmentError').textContent='';
  ge('canonicalAccommodationAssignmentCandidates').style.display='block';
  ge('canonicalAccommodationAssignmentConfirm').disabled=false;
  ge('canonicalAccommodationCreatePerson').style.display=currentConferenceSectionCapability('peopleManage')?'':'none';
  renderCanonicalAccommodationAssignmentCandidates();
  modal.style.display='flex';
  ge('canonicalAccommodationAssignmentSearch').focus();
  return true;
}

function getCanonicalAccommodationOccupanciesOnDay(room,day){
  return (room&&room.occupancies||[]).filter(function(occupancy){
    if(occupancy.participationStatus&&occupancy.participationStatus!=='active')return false;
    return isPersonPresentOnDay({arrivalDay:occupancy.arrivalDay,leftDay:occupancy.leaveDay},day);
  });
}

function getCanonicalAccommodationDepartedOnDay(room,day){
  return (room&&room.occupancies||[]).filter(function(occupancy){return getCanonicalAccommodationStayPhase(occupancy,day)==='departed';});
}

function renderCanonicalAccommodationDepartedRows(room,day){
  return getCanonicalAccommodationDepartedOnDay(room,day).map(function(item){return '<div class="accommodation-departed-row"><span class="guest-avatar">'+esc(String(item.person&&item.person.fullName||'?').trim().charAt(0))+'</span><strong>'+esc(item.person&&item.person.fullName||'نزيل')+'</strong><small>غادر يوم '+Number(item.leaveDay)+'</small></div>';}).join('');
}

function getCanonicalAccommodationStayPhase(occupancy,day){
  if(!occupancy||occupancy.participationStatus&&occupancy.participationStatus!=='active')return 'inactive';
  if(Number(occupancy.arrivalDay)>Number(day))return 'upcoming';
  if(occupancy.leaveDay!==null&&occupancy.leaveDay!==undefined&&Number(occupancy.leaveDay)<=Number(day))return 'departed';
  return 'current';
}

function canonicalAccommodationOccupancyRoomId(occupancyId){
  var found='';
  (canonicalAccommodationState().houses||[]).some(function(house){return (house.floors||[]).some(function(floor){return (floor.rooms||[]).some(function(room){if((room.occupancies||[]).some(function(item){return String(item.occupancyId)===String(occupancyId);})){found=String(room.roomId);return true;}return false;});});});
  return found;
}

function moveCanonicalAccommodation(occupancyId){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var current=getCurrentConference(),integration=window.PlatformIntegration,occupancy=findCanonicalAccommodationEntity('occupancy',occupancyId),rooms=[];
  if(!occupancy)return false;
  var sourceRoomId=canonicalAccommodationOccupancyRoomId(occupancyId);
  (canonicalAccommodationState().houses||[]).forEach(function(h){(h.floors||[]).forEach(function(f){(f.rooms||[]).forEach(function(r){var capacity=Number(r.baseCapacity||0)+Number(r.extraBedCapacity||0);if(!r.isClosed&&String(r.roomId)!==sourceRoomId&&capacity>0)rooms.push({house:h,floor:f,room:r});});});});
  if(!rooms.length){alert('لا توجد غرف أخرى مفتوحة وبها أماكن متاحة للنقل.');return false;}
  openSearchableSelectDialog('اختر الغرفة الهدف',rooms.map(function(entry){return {label:entry.house.name+' / '+entry.floor.name+' / غرفة '+entry.room.roomNumber,searchText:entry.house.name+' '+entry.floor.name+' '+entry.room.roomNumber,data:entry.room};}),function(room){
    if(!room)return;
    openCanonicalAccommodationMoveDayDialog(current,occupancy,room,integration);

  });
}

var canonicalAccommodationMoveDraft=null;
function closeCanonicalAccommodationMoveDayDialog(){
  var modal=ge('canonicalAccommodationMoveDayModal');
  if(modal)modal.style.display='none';
  canonicalAccommodationMoveDraft=null;
}
function openCanonicalAccommodationMoveDayDialog(conference,occupancy,room,integration){
  var modal=ge('canonicalAccommodationMoveDayModal'),input=ge('canonicalAccommodationMoveDayInput'),label=ge('canonicalAccommodationMoveDayTarget'),error=ge('canonicalAccommodationMoveDayError');
  if(!modal||!input||!label||!error){showToast('تعذر فتح نافذة النقل.','error');return false;}
  canonicalAccommodationMoveDraft={conferenceId:conference.id,occupancyId:occupancy.occupancyId,revision:occupancy.revision,roomId:room.roomId,leaveDay:occupancy.leaveDay,arrivalDay:occupancy.arrivalDay,bedType:occupancy.bedType,extraBedPersonType:occupancy.extraBedPersonType};
  var confirmButton=ge('canonicalAccommodationMoveDayConfirm');
  if(confirmButton)confirmButton.disabled=false;
  label.textContent='الغرفة المستهدفة: '+String(room.roomNumber);
  var firstDay=Number(occupancy.arrivalDay),lastDay=occupancy.leaveDay==null||occupancy.leaveDay===''?Infinity:Number(occupancy.leaveDay)-1;
  var suggestedDay=Math.max(firstDay,Math.min(Number(getConferenceOperationalDay(conference)),lastDay));
  input.value=String(suggestedDay);
  input.min=String(firstDay);
  input.max=Number.isFinite(lastDay)?String(lastDay):'';
  error.textContent='';
  modal.style.display='flex';
  input.focus();
  return true;
}
function confirmCanonicalAccommodationMoveDay(){
  var draft=canonicalAccommodationMoveDraft,input=ge('canonicalAccommodationMoveDayInput'),error=ge('canonicalAccommodationMoveDayError'),button=ge('canonicalAccommodationMoveDayConfirm');
  if(!draft||!input||!error||button&&button.disabled)return false;
  var textValue=String(input.value||'').trim(),day=Number(textValue);
  if(!/^\d+$/.test(textValue)||!Number.isSafeInteger(day)||day<Number(draft.arrivalDay)||(draft.leaveDay!=null&&draft.leaveDay!==''&&day>=Number(draft.leaveDay))){
    error.textContent='يوم سريان النقل خارج فترة الإقامة.';return false;
  }
  var conference=getCurrentConference(),occupancy=findCanonicalAccommodationEntity('occupancy',draft.occupancyId);
  if(!conference||conference.id!==draft.conferenceId||!occupancy||occupancy.revision!==draft.revision||!currentConferenceSectionCapability('accommodationManage')){
    error.textContent='تغيرت بيانات التسكين أو الصلاحيات. أعد فتح عملية النقل.';return false;
  }
  var targetRoom=findCanonicalAccommodationEntity('room',draft.roomId);
  if(!targetRoom||targetRoom.isClosed||Number(targetRoom.baseCapacity||0)+Number(targetRoom.extraBedCapacity||0)<=0){
    error.textContent='الغرفة المستهدفة لم تعد متاحة للنقل. أعد اختيار الغرفة.';return false;
  }
  var capacity=Number(targetRoom.baseCapacity||0)+Number(targetRoom.extraBedCapacity||0);
  var boundaries=[day];
  if(draft.leaveDay!=null&&draft.leaveDay!=='')boundaries.push(Number(draft.leaveDay));
  (targetRoom.occupancies||[]).forEach(function(item){
    if(item.participationStatus&&item.participationStatus!=='active')return;
    if(canonicalAccommodationIntervalsOverlap(day,draft.leaveDay,item.arrivalDay,item.leaveDay)){
      if(Number(item.arrivalDay)>day)boundaries.push(Number(item.arrivalDay));
    }
  });
  var bedCapacity=draft.bedType==='extra'?Number(targetRoom.extraBedCapacity||0):Number(targetRoom.baseCapacity||0);
  var isFull=boundaries.some(function(checkDay){
    if(draft.leaveDay!=null&&draft.leaveDay!==''&&checkDay>=Number(draft.leaveDay))return false;
    var occupants=getCanonicalAccommodationOccupanciesOnDay(targetRoom,checkDay);
    var bedOccupants=occupants.filter(function(item){return item.bedType!=='shared';});
    return draft.bedType!=='shared'&&(bedOccupants.length>=capacity||bedOccupants.filter(function(item){return (item.bedType==='extra'?'extra':'base')===(draft.bedType==='extra'?'extra':'base');}).length>=bedCapacity);
  });
  if(isFull){error.textContent='الغرفة ممتلئة خلال فترة النقل المطلوبة. اختر غرفة أخرى أو غيّر يوم النقل.';return false;}
  if(canonicalAccommodationOccupancyFlights[String(conference.id)+':'+String(draft.occupancyId)]){
    error.textContent='توجد عملية أخرى قيد التنفيذ لهذا النزيل. انتظر اكتمالها ثم أعد المحاولة.';return false;
  }
  if(button)button.disabled=true;
  var result=runCanonicalAccommodationOccupancyMutation(conference.id,draft.occupancyId,function(){
    return canonicalAccommodationMutation(window.PlatformIntegration.moveConferenceAccommodation(conference.id,{occupancyId:draft.occupancyId,expectedRevision:draft.revision,roomId:draft.roomId,arrivalDay:day,leaveDay:draft.leaveDay,bedType:draft.bedType,extraBedPersonType:draft.extraBedPersonType}),'↔️ تم نقل النزيل');
  });
  return Promise.resolve(result).then(function(saved){
    if(saved){if(canonicalAccommodationMoveDraft===draft)closeCanonicalAccommodationMoveDayDialog();return saved;}
    if(canonicalAccommodationMoveDraft===draft){if(button)button.disabled=false;error.textContent='تعذر إتمام النقل. راجع حالة الغرفة أو أعد المحاولة.';}
    return false;
  },function(){
    if(canonicalAccommodationMoveDraft===draft){if(button)button.disabled=false;error.textContent='تعذر إتمام النقل. أعد المحاولة.';}
    return false;
  });
}

// One in-flight occupancy operation per conference/person on this client.
// The server revision check remains the authority for other devices.
var canonicalAccommodationOccupancyFlights=Object.create(null);
function runCanonicalAccommodationOccupancyMutation(conferenceId,occupancyId,operation){
  var key=String(conferenceId)+':'+String(occupancyId);
  if(canonicalAccommodationOccupancyFlights[key])return false;
  var flight=Promise.resolve().then(operation);
  canonicalAccommodationOccupancyFlights[key]=flight;
  return flight.then(function(result){
    if(canonicalAccommodationOccupancyFlights[key]===flight)delete canonicalAccommodationOccupancyFlights[key];
    return result;
  },function(error){
    if(canonicalAccommodationOccupancyFlights[key]===flight)delete canonicalAccommodationOccupancyFlights[key];
    showToast('تعذر تنفيذ عملية النزيل. أعد المحاولة.','error');
    console.error('Canonical accommodation occupancy mutation failed',error);
    return false;
  });
}

function removeCanonicalAccommodation(occupancyId){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var draft=canonicalAccommodationRoomEditorDraft,current=getCurrentConference(),modal=ge('roomModal');
  var occupancy=findCanonicalAccommodationEntity('occupancy',occupancyId);
  if(!draft||!current||!modal||modal.style.display==='none'||String(draft.conferenceId)!==String(current.id)||!occupancy||!draft.stays[String(occupancyId)]){
    showToast('افتح محرر الغرفة لإزالة النزيل ثم احفظ التعديلات.','error');return false;
  }
  var stay=draft.stays[String(occupancyId)];
  if(stay.removed)return false;
  if(!confirm('إزالة '+(occupancy.person&&occupancy.person.fullName||'النزيل')+' من الغرفة عند الحفظ؟'))return false;
  stageCanonicalAccommodationRoomRemoval(String(occupancyId),false);
  showToast('تم تجهيز الإزالة. اضغط حفظ لتنفيذها، أو إلغاء للتراجع.');
  return true;
}

function canonicalAccommodationRoomDraftActiveStays(draft){
  return Object.keys(draft&&draft.stays||{}).map(function(id){return draft.stays[id];}).filter(function(stay){return !stay.removed&&!stay.cascadeRemoved;});
}

function updateCanonicalAccommodationRoomDraftSummary(){
  var draft=canonicalAccommodationRoomEditorDraft;
  if(!draft)return false;
  var active=canonicalAccommodationRoomDraftActiveStays(draft);
  var guests=active.filter(function(stay){return !stay.isChild;}).length;
  var children=active.filter(function(stay){return stay.isChild;}).length+(draft.children||[]).length;
  if(ge('rmGuestsCount'))ge('rmGuestsCount').textContent=guests;
  if(ge('rmChildrenCount'))ge('rmChildrenCount').textContent=children;
  return {guests:guests,children:children};
}

function stageCanonicalAccommodationRoomRemoval(occupancyId,cascade){
  var draft=canonicalAccommodationRoomEditorDraft,modal=ge('roomModal'),stay=draft&&draft.stays&&draft.stays[String(occupancyId)];
  if(!draft||!modal||!stay||stay.removed||stay.cascadeRemoved)return false;
  if(cascade)stay.cascadeRemoved=true;else stay.removed=true;
  var row=modal.querySelector('[data-canonical-stay="'+String(occupancyId)+'"]');
  if(stay.bedType!=='shared'){
    var slotKey=stay.bedType+'_released_'+String(occupancyId).replace(/[^a-zA-Z0-9_-]/g,'');
    draft.slots[slotKey]={slotKey:slotKey,bedType:stay.bedType,guardianDraftId:null,selectedParticipationId:null,selectedLabel:'',available:[]};
    if(row)row.outerHTML=canonicalAccommodationRoomEmptySlotHtml(slotKey,stay.bedType,stay.slotNumber||1,draft.operationalDay,true);
  }else if(row)row.remove();
  if(!stay.isChild){
    Object.keys(draft.stays).forEach(function(id){
      var child=draft.stays[id];
      if(child.isChild&&String(child.guardianParticipationId||'')===String(stay.participationId||''))stageCanonicalAccommodationRoomRemoval(id,true);
    });
  }
  updateCanonicalAccommodationRoomDraftSummary();
  return true;
}
function setCanonicalAccommodationArrival(occupancyId,arrived){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var current=getCurrentConference(),occupancy=findCanonicalAccommodationEntity('occupancy',occupancyId);
  if(!current||!occupancy)return false;
  if(isCanonicalAccommodationChild(occupancy)){showToast('الوصول تابع للوالد ولا يُسجل للطفل بشكل مستقل.','error');return false;}
  return runCanonicalAccommodationOccupancyMutation(current.id,occupancy.occupancyId,function(){
    return canonicalAccommodationMutation(window.PlatformIntegration.setConferenceAccommodationArrival(current.id,occupancy.occupancyId,occupancy.revision,arrived===true),arrived?'✅ تم تسجيل الوصول':'تم تصحيح حالة الوصول');
  });
}

function setCanonicalAccommodationRoomKey(roomId,presetHolderOccupancyId){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId);
  if(!current||!room)return false;
  var conferenceId=String(current.id),generation=conferenceTabHydrationGeneration,day=getConferenceOperationalDay(current);
  var occupants=getCanonicalAccommodationOccupanciesOnDay(room,day).filter(function(item){return !isCanonicalAccommodationChild(item);});
  var options=[{label:'إلغاء تسجيل تسليم المفتاح',searchText:'إلغاء',data:null}].concat(occupants.map(function(item){var person=item.person||{};return {label:person.fullName||'نزيل بدون اسم',searchText:[person.fullName||'',person.phone||'',person.church||''].join(' '),data:item};}));
  var applyKeyHolder=function(holder){
    var selectedConference=getCurrentConference(),latestRoom=findCanonicalAccommodationEntity('room',roomId);
    if(generation!==conferenceTabHydrationGeneration||!selectedConference||String(selectedConference.id)!==conferenceId||!latestRoom||String(latestRoom.roomAssignmentRevision)!==String(room.roomAssignmentRevision)){
      showToast('تغير المؤتمر أو بيانات الغرفة. أعد فتح اختيار مستلم المفتاح.','error');return false;
    }
    if(!currentConferenceSectionCapability('accommodationManage')){
      showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;
    }
    if(String(getConferenceOperationalDay(selectedConference))!==String(day)){
      showToast('تغير يوم التشغيل. أعد فتح اختيار مستلم المفتاح.','error');return false;
    }
    if(holder&&isCanonicalAccommodationChild(holder)){
      showToast('مستلم المفتاح يجب أن يكون ولي الأمر أو نزيلًا بالغًا.','error');return false;
    }
    if(holder&&!getCanonicalAccommodationOccupanciesOnDay(latestRoom,getConferenceOperationalDay(selectedConference)).some(function(item){return !isCanonicalAccommodationChild(item)&&String(item.occupancyId)===String(holder.occupancyId);})){
      showToast('النزيل لم يعد موجودًا في الغرفة في يوم التشغيل الحالي.','error');return false;
    }
    return canonicalAccommodationMutation(window.PlatformIntegration.setConferenceAccommodationRoomKey(selectedConference.id,latestRoom.roomId,latestRoom.roomAssignmentRevision,holder&&holder.occupancyId),'🔑 تم تحديث تسليم المفتاح');
  };
  if(presetHolderOccupancyId!==undefined){
    var presetHolder=presetHolderOccupancyId===null?null:occupants.filter(function(item){return String(item.occupancyId)===String(presetHolderOccupancyId);})[0];
    if(presetHolderOccupancyId!==null&&!presetHolder){showToast('النزيل لم يعد موجودًا في الغرفة في يوم التشغيل الحالي.','error');return false;}
    return applyKeyHolder(presetHolder);
  }
  openSearchableSelectDialog('اختر مستلم مفتاح الغرفة',options,applyKeyHolder);
}

function canonicalAccommodationActiveKeyHolder(room,day){
  if(!room||!room.keyHolderOccupancyId)return null;
  return getCanonicalAccommodationOccupanciesOnDay(room,day).find(function(item){return String(item.occupancyId)===String(room.keyHolderOccupancyId);})||null;
}

function usableAccommodationOccupancyPercent(occupied,totalBeds){
  return totalBeds>0?Math.round(occupied/totalBeds*100):0;
}

var canonicalAccommodationRoomDetailsOpen=false;
var canonicalAccommodationRoomEditorDraft=null;

function closeCanonicalAccommodationRoomFilter(){var modal=ge('roomModal'),button=ge('canonicalRoomFilterToggle');if(!modal)return false;var wasOpen=modal.classList.contains('show-candidate-filters');modal.classList.remove('show-candidate-filters');if(button)button.setAttribute('aria-expanded','false');return wasOpen;}
function handleCanonicalAccommodationRoomFilterDismiss(event){var modal=ge('roomModal');if(!modal||!modal.classList.contains('show-candidate-filters'))return;if(event.type==='keydown'){if(event.key==='Escape'){closeCanonicalAccommodationRoomFilter();var button=ge('canonicalRoomFilterToggle');if(button)button.focus();}return;}var target=event.target;if(target&&target.closest&&target.closest('#canonicalRoomFilterToggle, .canonical-room-candidate-filters'))return;closeCanonicalAccommodationRoomFilter();}
function resetCanonicalAccommodationRoomDetails(){
  if(!canonicalAccommodationRoomDetailsOpen)return;
  canonicalAccommodationRoomDetailsOpen=false;
  canonicalAccommodationRoomEditorDraft=null;
  closeCanonicalAccommodationRoomFilter();
  ge('roomModal').classList.remove('canonical-room-readonly');
  ['m_num','m_beds','m_extra_beds','m_closed','m_closed_day','m_notes'].forEach(function(id){var input=ge(id);if(input)input.disabled=false;});
  var saveButton=ge('roomModalSaveButton'),moveButton=ge('moveRoomBtn'),childrenSection=ge('roomModalChildrenSection');
  if(saveButton)saveButton.style.display='';
  if(saveButton){saveButton.onclick=null;saveButton.disabled=false;}
  if(moveButton)moveButton.style.display='';
  if(childrenSection)childrenSection.style.display='';
}

function isCanonicalAccommodationChild(occupancy){
  if(!occupancy)return false;
  if(occupancy.bedType==='shared'||occupancy.extraBedPersonType==='child'||!!occupancy.guardianParticipationId)return true;
  var participationId=String(occupancy.participationId||'').trim();
  if(!participationId)return false;
  try{
    var current=typeof getCurrentConference==='function'?getCurrentConference():null,integration=window.PlatformIntegration;
    if(!current||!integration||typeof integration.getConferenceParticipationState!=='function')return false;
    var state=integration.getConferenceParticipationState(current.id),item=(state&&Array.isArray(state.items)?state.items:[]).find(function(participation){return String(participation&&participation.participationId||'')===participationId;});
    return !!(item&&item.guardianParticipationId);
  }catch(error){return false;}
}

function canonicalAccommodationChildBedLabel(occupancy){
  if(!isCanonicalAccommodationChild(occupancy))return '';
  if(occupancy.bedType==='shared')return 'طفل مرافق — بدون سرير';
  if(occupancy.bedType==='extra')return occupancy.extraBedSource==='automatic'?'طفل — سرير إضافي تلقائي':'طفل — سرير إضافي';
  return 'طفل — سرير أساسي';
}

function setCanonicalAccommodationArrivalFromRoomEditor(occupancyId,arrived){
  var draft=canonicalAccommodationRoomEditorDraft,result=setCanonicalAccommodationArrival(occupancyId,arrived);
  if(!result||typeof result.then!=='function')return result;
  return result.then(function(saved){if(saved&&canonicalAccommodationRoomEditorDraft===draft)openCanonicalAccommodationRoomDetails(draft.roomId);return saved;});
}

// One definition of "the family of a child" for every accommodation screen (any conference or event).
// Mirrors platform_private.child_family_adult_ids in the database: the registered guardian, the family head,
// and every adult linked to that head.
function canonicalAccommodationParticipationItems(participations){
  if(Array.isArray(participations)&&participations.length)return participations;
  var current=typeof getCurrentConference==='function'&&getCurrentConference(),integration=typeof window!=='undefined'&&window.PlatformIntegration;
  if(!current||!integration||typeof integration.getConferenceParticipationState!=='function')return [];
  var state=integration.getConferenceParticipationState(current.id);
  return state&&state.items||[];
}
function canonicalAccommodationFindParticipation(participationId,participations){
  var id=String(participationId||'');
  return id?canonicalAccommodationParticipationItems(participations).find(function(item){return String(item&&item.participationId||'')===id;})||null:null;
}
function canonicalAccommodationChildFamilyRootId(child,participations){
  if(!child)return '';
  var own=String(child.familyRootParticipationId||'').trim();
  if(own)return own;
  var guardianId=String(child.guardianParticipationId||'').trim(),guardian=canonicalAccommodationFindParticipation(guardianId,participations);
  return String(guardian&&guardian.familyRootParticipationId||guardianId||'').trim();
}
function canonicalAccommodationIsChildFamilyAdult(adultId,child,participations){
  var id=String(adultId||'').trim();
  if(!id||!child)return false;
  if(String(child.guardianParticipationId||'').trim()===id)return true;
  var root=canonicalAccommodationChildFamilyRootId(child,participations);
  if(!root)return false;
  var adult=canonicalAccommodationFindParticipation(id,participations);
  return id===root||String(adult&&adult.familyRootParticipationId||'').trim()===root;
}
function canonicalAccommodationChildFamilyAdults(child,participations){
  return canonicalAccommodationParticipationItems(participations).filter(function(item){
    return item.status==='active'&&!item.guardianParticipationId&&canonicalAccommodationIsChildFamilyAdult(item.participationId,child,participations);
  });
}
// A person is "after the limit" when their own booking is, or when their guardian's or family head's booking is.
function canonicalAccommodationParticipationOverLimit(item,participations){
  function ownOverLimit(entry){return !!entry&&(entry.bookings||[]).some(function(booking){return booking&&booking.intakeClass==='over_limit';});}
  if(!item)return false;
  if(ownOverLimit(item))return true;
  return [item.guardianParticipationId,item.familyRootParticipationId].some(function(id){return id&&ownOverLimit(canonicalAccommodationFindParticipation(id,participations));});
}
function canonicalAccommodationRoomFamilyAdultId(childOccupancy,guardianId,adultsByParticipation){
  var child=canonicalAccommodationFindParticipation(childOccupancy.participationId)||{participationId:childOccupancy.participationId,guardianParticipationId:guardianId},root=canonicalAccommodationChildFamilyRootId(child);
  var ids=Object.keys(adultsByParticipation).filter(function(id){return canonicalAccommodationIsChildFamilyAdult(id,child);});
  return ids.indexOf(root)>=0?root:(ids[0]||'');
}

function groupCanonicalAccommodationOccupancies(occupancies){
  var rows=[],byParticipation={},linkedChildren={},unlinkedChildren=[];
  (occupancies||[]).forEach(function(occupancy){
    if(!isCanonicalAccommodationChild(occupancy))byParticipation[String(occupancy.participationId||'')]=occupancy;
  });
  (occupancies||[]).forEach(function(occupancy){
    if(!isCanonicalAccommodationChild(occupancy)){rows.push({occupancy:occupancy,children:[]});return;}
    var guardianId=canonicalAccommodationGuardianParticipationId(occupancy);
    // A child without a bed whose guardian is elsewhere is shown under another adult of the same family in this room.
    if((!guardianId||!byParticipation[guardianId])&&occupancy.bedType==='shared')guardianId=canonicalAccommodationRoomFamilyAdultId(occupancy,guardianId,byParticipation)||guardianId;
    if(guardianId&&byParticipation[guardianId]){
      if(!linkedChildren[guardianId])linkedChildren[guardianId]=[];
      linkedChildren[guardianId].push(occupancy);
    }else unlinkedChildren.push(occupancy);
  });
  rows.forEach(function(row){row.children=linkedChildren[String(row.occupancy.participationId||'')]||[];});
  return {rows:rows,unlinkedChildren:unlinkedChildren,childCount:(occupancies||[]).filter(isCanonicalAccommodationChild).length};
}

function canonicalAccommodationGuardianParticipationId(occupancy){
  var direct=String(occupancy&&occupancy.guardianParticipationId||'').trim();
  if(direct)return direct;
  var current=typeof getCurrentConference==='function'&&getCurrentConference(),integration=window.PlatformIntegration,participationId=String(occupancy&&occupancy.participationId||'').trim();
  if(!current||!integration||typeof integration.getConferenceParticipationState!=='function'||!participationId)return '';
  var state=integration.getConferenceParticipationState(current.id),participation=(state&&state.items||[]).find(function(item){return String(item&&item.participationId||'')===participationId;});
  return String(participation&&participation.guardianParticipationId||'').trim();
}

function canonicalAccommodationPersonAgeYears(person){
  var source=person||{};
  if(source.age!==undefined&&source.age!==null&&source.age!==''&&isFinite(Number(source.age)))return Number(source.age);
  var date=String(source.dateOfBirth||'').slice(0,10),match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if(!match)return null;
  var year=Number(match[1]),month=Number(match[2]),day=Number(match[3]),today=new Date(),birth=new Date(year,month-1,day);
  if(birth.getFullYear()!==year||birth.getMonth()!==month-1||birth.getDate()!==day||birth>today)return null;
  var years=today.getFullYear()-year;
  if(today.getMonth()+1<month||(today.getMonth()+1===month&&today.getDate()<day))years--;
  return years>=0?years:null;
}
function canonicalAccommodationAgeGroup(person){
  var years=canonicalAccommodationPersonAgeYears(person);
  if(years===null)return 'unknown';
  return years<12?'under12':years<18?'12to17':years<30?'18to29':years<50?'30to49':'50plus';
}
function canonicalAccommodationPersonAgeText(person){
  var years=canonicalAccommodationPersonAgeYears(person);
  return years===null?'':years+' سنة';
}
var canonicalAccommodationAgeGroupLabels={under12:'أقل من 12 سنة','12to17':'من 12 إلى 17','18to29':'من 18 إلى 29','30to49':'من 30 إلى 49','50plus':'50 سنة فأكثر',unknown:'السن غير مسجل'};
var canonicalAccommodationServiceSectorLabels={widows:'أرملة صرفة','widows-daughters':'البنات','discipleship-primary-prep':'تلمذة ابتدائي وإعدادي','discipleship-secondary-university':'تلمذة ثانوي وجامعة',worship:'تسبيح',media:'إعلام','servant-preparation':'إعداد خدام',administration:'إدارة','house-of-prayer':'بيت الصلاة',other:'أخرى'};
function canonicalAccommodationFamilyContext(occupancy){
  var current=typeof getCurrentConference==='function'&&getCurrentConference(),integration=typeof window!=='undefined'&&window.PlatformIntegration,participationId=String(occupancy&&occupancy.participationId||'').trim();
  if(!current||!integration||typeof integration.getConferenceParticipationState!=='function'||!participationId)return{isRoot:false,rootParticipationId:'',rootFullName:''};
  var state=integration.getConferenceParticipationState(current.id),items=state&&state.items||[],participation=items.find(function(item){return String(item&&item.participationId||'')===participationId;});
  if(!participation)return{isRoot:false,rootParticipationId:'',rootFullName:''};
  var rootId=String(participation.familyRootParticipationId||'').trim();
  if(rootId){
    var root=items.find(function(item){return String(item&&item.participationId||'')===rootId;});
    return{isRoot:false,rootParticipationId:rootId,rootFullName:String(participation.familyRootFullName||root&&root.person&&root.person.fullName||'').trim()};
  }
  var isRoot=items.some(function(item){return String(item&&item.familyRootParticipationId||'').trim()===participationId;});
  return{isRoot:isRoot,rootParticipationId:isRoot?participationId:'',rootFullName:isRoot?String(participation.person&&participation.person.fullName||'').trim():''};
}

function renderCanonicalAccommodationDetailOccupant(occupancy,keyHolder,canManage,isChild,unlinked,slotLabel,hasLinkedChildren){
  var person=occupancy.person||{},id=String(occupancy.occupancyId),bedType=occupancy.bedType==='extra'?'extra':occupancy.bedType==='shared'?'shared':'base',label=slotLabel||(isChild?canonicalAccommodationChildBedLabel(occupancy):(bedType==='extra'?'سرير إضافي':'سرير أساسي'));
  var name=person.fullName||'نزيل بدون اسم',avatar='<span class="guest-avatar">'+esc(String(name).trim().charAt(0))+'</span>',age=esc(canonicalAccommodationPersonAgeText(person));
  var tone=isChild?(bedType==='shared'?'is-child-shared':'is-child-bed'):(bedType==='extra'?'is-extra':'is-adult');
  var family=canonicalAccommodationFamilyContext(occupancy);
  var arrivalState='<span class="canonical-room-arrival-icon '+(occupancy.arrivedAt?'is-arrived':'is-pending')+'" role="img" aria-label="'+(occupancy.arrivedAt?'وصل':'لم يصل')+'" title="'+(occupancy.arrivedAt?'وصل':'لم يصل')+'">'+accommodationIcon(occupancy.arrivedAt?'checkCircle':'circle')+'</span>';
  if(isChild){
    var childBed=canManage?'<label class="canonical-room-child-bed"><span>نوع السرير:</span><select id="canonicalRoomStayBed_'+id+'"><option value="shared"'+(bedType==='shared'?' selected':'')+'>بدون سرير</option><option value="base"'+(bedType==='base'?' selected':'')+'>أساسي</option><option value="extra"'+(bedType==='extra'?' selected':'')+'>إضافي</option></select></label>':'<span class="canonical-room-child-bed-label">نوع السرير: '+(bedType==='shared'?'بدون سرير':bedType==='extra'?'إضافي':'أساسي')+'</span>';
    var childActions=canManage?'<button type="button" class="ui-icon-button canonical-room-action canonical-room-action-remove" title="إزالة من الغرفة" aria-label="إزالة من الغرفة" onclick="removeCanonicalAccommodation(\''+id+'\')">'+accommodationIcon('close')+'</button>':'';
    return '<div class="guest-person-row canonical-room-guest canonical-room-child '+tone+'" data-bed-type="'+bedType+'" data-slot-label="'+esc(label)+'" data-canonical-stay="'+id+'"><div class="canonical-room-person-head"><span class="guest-link" aria-hidden="true">'+accommodationIcon('link')+'</span>'+avatar+'<div class="guest-slot-person"><strong class="canonical-room-person-name">'+esc(name)+(occupancy.intakeOverLimit?'<small class="accommodation-intake-mark">بعد الحد</small>':'')+'</strong><div class="person-meta">'+age+(unlinked?(age?' · ':'')+'ربط ولي الأمر مفقود':'')+'</div></div><span class="accommodation-person-type">'+accommodationIcon('child')+(bedType==='shared'?'طفل مرافق':'طفل')+'</span><div class="canonical-room-guest-actions">'+arrivalState+childActions+'</div></div><details class="canonical-room-stay-details"><summary>خيارات السرير</summary>'+childBed+'<div class="person-meta">'+(family.rootFullName?'رب الأسرة: '+esc(family.rootFullName)+' · ':'')+(bedType==='shared'?'الوصول والمفتاح تابعان لولي الأمر':bedType==='extra'&&occupancy.extraBedSource==='automatic'?'سرير إضافي تلقائي مستقل':'سرير '+(bedType==='extra'?'إضافي':'أساسي')+' مستقل؛ الوصول مستقل عن ولي الأمر')+'</div></details></div>';
  }
  var stayFields=canManage?'<label class="guest-slot-day guest-slot-arrival"><span class="lbl">وصول:</span><input id="canonicalRoomStayArrival_'+id+'" type="number" min="1" step="1" value="'+Number(occupancy.arrivalDay)+'"></label><label class="guest-slot-day guest-slot-left"><span class="lbl">مغادرة:</span><input id="canonicalRoomStayLeave_'+id+'" type="number" min="2" step="1" value="'+(occupancy.leaveDay==null?'':Number(occupancy.leaveDay))+'"></label><label class="canonical-room-stay-bed"><span>نوع السرير:</span><select id="canonicalRoomStayBed_'+id+'"><option value="base"'+(bedType==='base'?' selected':'')+'>أساسي</option><option value="extra"'+(bedType==='extra'?' selected':'')+'>إضافي</option><option value="shared"'+(bedType==='shared'?' selected':'')+'>بدون سرير</option></select></label><label class="canonical-room-stay-extra"><span>التصنيف:</span><select id="canonicalRoomStayExtraType_'+id+'"><option value="adult"'+(occupancy.extraBedPersonType!=='child'?' selected':'')+'>بالغ</option><option value="child"'+(occupancy.extraBedPersonType==='child'?' selected':'')+'>طفل</option></select></label>':'<span class="guest-slot-day">وصول يوم '+Number(occupancy.arrivalDay)+'</span><span class="guest-slot-day">'+(occupancy.leaveDay==null?'لم تُحدد المغادرة':'مغادرة يوم '+Number(occupancy.leaveDay))+'</span>';
  var arrivalButton=canManage?'<button type="button" class="ui-icon-button canonical-room-action canonical-room-action-arrival '+(occupancy.arrivedAt?'is-arrived':'is-pending')+'" title="'+(occupancy.arrivedAt?'وصل — اضغط للتراجع':'تسجيل الوصول')+'" aria-label="'+(occupancy.arrivedAt?'إلغاء تسجيل الوصول':'تسجيل الوصول')+'" onclick="setCanonicalAccommodationArrivalFromRoomEditor(\''+id+'\','+(!occupancy.arrivedAt)+')">'+accommodationIcon(occupancy.arrivedAt?'checkCircle':'circle')+'</button>':arrivalState;
  var actions=canManage?'<div class="canonical-room-guest-actions">'+arrivalButton+'<button type="button" class="ui-icon-button canonical-room-action canonical-room-action-depart" title="تسجيل مغادرة النزيل" aria-label="تسجيل مغادرة النزيل" onclick="departCanonicalAccommodationFromRoomEditor(\''+id+'\')">'+accommodationIcon('door')+'</button><button type="button" class="ui-icon-button canonical-room-action canonical-room-action-move" title="نقل النزيل" aria-label="نقل النزيل" onclick="closeRM();moveCanonicalAccommodation(\''+id+'\')">'+accommodationIcon('transfer')+'</button><button type="button" class="ui-icon-button canonical-room-action canonical-room-action-remove" title="إزالة النزيل" aria-label="إزالة النزيل" onclick="removeCanonicalAccommodation(\''+id+'\')">'+accommodationIcon('close')+'</button></div>':'<div class="canonical-room-guest-actions">'+arrivalState+'</div>';
  var stayChip='<span class="canonical-room-stay-chip">يوم '+Number(occupancy.arrivalDay)+(occupancy.leaveDay==null?'':' → '+Number(occupancy.leaveDay))+'</span>';
  return '<div class="guest-person-row canonical-room-guest '+tone+'" data-bed-type="'+bedType+'" data-slot-label="'+esc(label)+'" data-canonical-stay="'+id+'"><div class="canonical-room-person-head">'+avatar+'<div class="guest-slot-person"><strong class="canonical-room-person-name">'+esc(name)+(occupancy.intakeOverLimit?'<small class="accommodation-intake-mark">بعد الحد</small>':'')+'</strong><div class="person-meta">'+age+(person.church?(age?' · ':'')+esc(person.church):'')+(family.isRoot?' · رب الأسرة':family.rootFullName?' · رب الأسرة: '+esc(family.rootFullName):'')+(unlinked?' · ربط ولي الأمر مفقود':'')+'</div></div>'+stayChip+actions+'</div>'+(canManage?'<details class="canonical-room-stay-details"><summary>تفاصيل الإقامة</summary><details class="canonical-room-replace-panel"><summary>استبدال الشخص</summary><div class="canonical-room-slot-picker"><input type="search" id="canonicalRoomReplacementSearch_'+id+'" value="" placeholder="ابحث عن شخص بديل" aria-label="استبدال النزيل" autocomplete="off" oninput="renderCanonicalAccommodationReplacementCandidates(\''+id+'\')" onfocus="renderCanonicalAccommodationReplacementCandidates(\''+id+'\')"><div class="canonical-room-slot-candidates" id="canonicalRoomReplacementCandidates_'+id+'" role="listbox"></div></div></details><div class="canonical-room-stay-fields">'+stayFields+'</div></details>':'')+'</div>';
}
function closeCanonicalAccommodationCandidateLists(event){
  var modal=ge('roomModal');
  if(!modal||!modal.classList.contains('canonical-room-readonly'))return;
  if(event.type==='keydown'&&event.key!=='Escape')return;
  if(event.type==='pointerdown'&&event.target.closest('.canonical-room-slot-picker'))return;
  modal.querySelectorAll('.canonical-room-slot-candidates.is-open').forEach(function(list){list.classList.remove('is-open');});
}
document.addEventListener('pointerdown',closeCanonicalAccommodationCandidateLists);
document.addEventListener('keydown',closeCanonicalAccommodationCandidateLists);
function renderCanonicalAccommodationReplacementCandidates(occupancyId){
  var draft=canonicalAccommodationRoomEditorDraft,stay=draft&&draft.stays&&draft.stays[occupancyId],input=ge('canonicalRoomReplacementSearch_'+occupancyId),list=ge('canonicalRoomReplacementCandidates_'+occupancyId);
  if(!draft||!stay||stay.isChild||!input||!list)return false;
  if(stay.replacementParticipationId&&input.value!==stay.replacementLabel){stay.replacementParticipationId=null;stay.replacementLabel='';}
  var arrival=ge('canonicalRoomStayArrival_'+occupancyId),leave=ge('canonicalRoomStayLeave_'+occupancyId),start=Number(arrival&&arrival.value),end=leave&&leave.value?Number(leave.value):null;
  if(!Number.isInteger(start)||start<1||end!==null&&end<=start){list.textContent='تحقق من فترة الإقامة';list.classList.remove('is-open');return false;}
  var available=getCanonicalAccommodationAvailableParticipations(draft.participations,canonicalAccommodationState(),start,end);
  var reserved={};Object.keys(draft.slots).forEach(function(key){var id=draft.slots[key].selectedParticipationId;if(id)reserved[id]=true;});
  Object.keys(draft.stays).forEach(function(id){if(id!==occupancyId&&draft.stays[id].replacementParticipationId)reserved[draft.stays[id].replacementParticipationId]=true;});
  var query=normalizePersonKey(input.value||''),filters=canonicalAccommodationRoomCandidateFilterState(query);list.innerHTML='';
  available.filter(function(item){return !reserved[String(item.participationId)]&&canonicalAccommodationParticipationMatchesFilters(item,filters,draft.participations);}).forEach(function(item){
    var button=document.createElement('button');button.type='button';button.className='canonical-room-slot-option';button.setAttribute('role','option');
    button.innerHTML='<strong>'+esc(item.person&&item.person.fullName||'')+'</strong>'+(canonicalAccommodationParticipationOverLimit(item)?'<span class="accommodation-intake-mark">بعد الحد</span>':'')+'<small>'+esc([canonicalAccommodationPersonAgeText(item.person),item.person&&item.person.phone,item.person&&item.person.church].filter(Boolean).join(' • '))+'</small>';
    button.onclick=function(){stay.replacementParticipationId=String(item.participationId);stay.replacementLabel=item.person&&item.person.fullName||'';input.value=stay.replacementLabel;list.classList.remove('is-open');};
    list.appendChild(button);
  });
  if(!list.children.length)list.innerHTML='<div class="ui-state modal-empty-state">لا توجد نتائج</div>';
  list.classList.add('is-open');return true;
}
function canonicalAccommodationRoomEmptySlotHtml(slotKey,bedType,slotNumber,operationalDay,canManage){
  var label=(bedType==='extra'?'سرير إضافي ':'سرير أساسي ')+slotNumber;
  if(!canManage)return '<div class="guest-person-row canonical-room-empty-slot"><span class="guest-slot-label">'+label+'</span><div class="guest-slot-person"><span class="person-meta">السرير فارغ</span></div></div>';
  return '<div class="guest-person-row canonical-room-empty-slot" data-bed-type="'+bedType+'" data-canonical-slot="'+slotKey+'"><span class="guest-slot-label">'+label+'</span><div class="guest-slot-person canonical-room-slot-picker"><input type="search" id="canonicalRoomSlotSearch_'+slotKey+'" placeholder="ابحث أو اكتب اسمًا" autocomplete="off" oninput="renderCanonicalAccommodationRoomSlotCandidates(\''+slotKey+'\')" onfocus="renderCanonicalAccommodationRoomSlotCandidates(\''+slotKey+'\')"><input type="hidden" id="canonicalRoomSlotParticipation_'+slotKey+'"><div class="canonical-room-slot-candidates" id="canonicalRoomSlotCandidates_'+slotKey+'" role="listbox"></div><button type="button" class="ui-icon-button canonical-room-slot-clear" title="إلغاء الإضافة" aria-label="إلغاء الإضافة" onclick="clearCanonicalAccommodationRoomSlot(\''+slotKey+'\')">'+accommodationIcon('close')+'</button><button type="button" class="canonical-room-slot-create" onclick="openCanonicalAccommodationRoomSlotPersonDialog(\''+slotKey+'\')">➕ إضافة شخص جديد</button></div><label class="guest-slot-day guest-slot-arrival"><span class="lbl">وصول:</span><input id="canonicalRoomSlotArrival_'+slotKey+'" type="number" min="1" step="1" value="'+operationalDay+'" onchange="renderCanonicalAccommodationRoomSlotCandidates(\''+slotKey+'\')"></label><label class="guest-slot-day guest-slot-left"><span class="lbl">مغادرة:</span><input id="canonicalRoomSlotLeave_'+slotKey+'" type="number" min="2" step="1" onchange="renderCanonicalAccommodationRoomSlotCandidates(\''+slotKey+'\')"></label>'+(bedType==='extra'?'<label class="extra-bed-type-controls"><span>المستخدم:</span><select id="canonicalRoomSlotExtraType_'+slotKey+'"><option value="adult">بالغ</option><option value="child">طفل</option></select></label>':'')+'<span class="person-meta canonical-room-slot-pending">يُطبّق عند حفظ الغرفة</span></div>';
}

function getCanonicalAccommodationRoomSlotDraft(slotKey){
  var draft=canonicalAccommodationRoomEditorDraft;
  return draft&&draft.slots&&draft.slots[slotKey]||null;
}

function renderCanonicalAccommodationRoomSlotCandidates(slotKey){
  var slot=getCanonicalAccommodationRoomSlotDraft(slotKey),draft=canonicalAccommodationRoomEditorDraft,list=ge('canonicalRoomSlotCandidates_'+slotKey),search=ge('canonicalRoomSlotSearch_'+slotKey);
  if(!slot||!draft||!list||!search)return false;
  if(slot.selectedParticipationId&&String(search.value||'')!==String(slot.selectedLabel||'')){slot.selectedParticipationId=null;slot.selectedLabel='';ge('canonicalRoomSlotParticipation_'+slotKey).value='';renderCanonicalAccommodationRoomSlotGuardianActions(slotKey);}
  var arrivalText=String(ge('canonicalRoomSlotArrival_'+slotKey).value||'').trim(),leaveText=String(ge('canonicalRoomSlotLeave_'+slotKey).value||'').trim();
  if(!/^\d+$/.test(arrivalText)||leaveText&&(!/^\d+$/.test(leaveText)||Number(leaveText)<=Number(arrivalText))){list.innerHTML='<div class="ui-state modal-empty-state">تحقق من فترة الإقامة</div>';list.classList.remove('is-open');return false;}
  var available=getCanonicalAccommodationAvailableParticipations(draft.participations,canonicalAccommodationState(),Number(arrivalText),leaveText?Number(leaveText):null);
  var reserved={};Object.keys(draft.slots).forEach(function(key){var selected=draft.slots[key].selectedParticipationId;if(key!==slotKey&&selected)reserved[String(selected)]=true;});
  var query=normalizePersonKey(search.value||''),filters=canonicalAccommodationRoomCandidateFilterState(query);list.innerHTML='';slot.available=available.filter(function(item){return !reserved[String(item.participationId)]&&canonicalAccommodationParticipationMatchesFilters(item,filters,draft.participations);});
  slot.available.forEach(function(item){var person=item.person||{},button=document.createElement('button');button.type='button';button.setAttribute('role','option');button.className='canonical-room-slot-option';var familyLabel=canonicalAccommodationParticipationFamilyContext(item,draft.participations).label;button.innerHTML='<strong>'+esc(person.fullName||'')+'</strong>'+(canonicalAccommodationParticipationOverLimit(item)?'<span class="accommodation-intake-mark">بعد الحد</span>':'')+'<small>'+esc([familyLabel,canonicalAccommodationPersonAgeText(person),person.phone,person.church].filter(Boolean).join(' • '))+'</small>';button.onclick=function(){selectCanonicalAccommodationRoomSlotParticipation(slotKey,item.participationId);};list.appendChild(button);});
  if(!slot.available.length)list.innerHTML='<div class="ui-state modal-empty-state">لا توجد نتائج</div>';
  list.classList.add('is-open');return slot.available.length;
}

function renderCanonicalAccommodationRoomSlotGuardianActions(slotKey){
  var slot=getCanonicalAccommodationRoomSlotDraft(slotKey),note=ge('canonicalRoomFamilyDraftStatus');
  if(!slot||!note)return false;
  refreshCanonicalAccommodationRoomSlotRows();
  if(slot.guardianDraftId)note.textContent='ولي الأمر الجديد جاهز؛ يمكن إضافة الأطفال وحفظ الأسرة معًا.';
  else if(slot.selectedParticipationId)note.textContent='تم اختيار ولي الأمر؛ يمكن إضافة الأطفال إلى المسودة نفسها.';
  else note.textContent='يمكن إضافة طفل موجود أو جديد، ثم حفظ مسودة الغرفة مرة واحدة.';
  return true;
}

function selectCanonicalAccommodationRoomSlotParticipation(slotKey,participationId){
  var slot=getCanonicalAccommodationRoomSlotDraft(slotKey),item=slot&&(slot.available||[]).find(function(candidate){return String(candidate.participationId)===String(participationId);});
  if(!slot||!item)return false;
  slot.guardianDraftId=null;slot.selectedParticipationId=String(item.participationId);slot.selectedLabel=item.person&&item.person.fullName||'';ge('canonicalRoomSlotParticipation_'+slotKey).value=slot.selectedParticipationId;ge('canonicalRoomSlotSearch_'+slotKey).value=slot.selectedLabel;ge('canonicalRoomSlotCandidates_'+slotKey).classList.remove('is-open');renderCanonicalAccommodationRoomSlotGuardianActions(slotKey);return true;
}

function openCanonicalAccommodationRoomChildFamilyDialog(childParticipationId){
  var draft=canonicalAccommodationRoomEditorDraft,items=draft&&draft.participations||[];
  var child=items.find(function(item){return String(item.participationId)===String(childParticipationId);});
  if(!draft||!child||!child.guardianParticipationId)return false;
  var guardianId=String(child.guardianParticipationId),guardian=items.find(function(item){return String(item.participationId)===guardianId;});
  var pool=canonicalAccommodationRoomAddPool(),inRoom={};
  Object.keys(draft.stays||{}).forEach(function(key){var occupancy=findCanonicalAccommodationEntity('occupancy',key);if(occupancy&&occupancy.participationId)inRoom[String(occupancy.participationId)]=true;});
  Object.keys(draft.slots||{}).forEach(function(key){var selected=draft.slots[key].selectedParticipationId;if(selected)inRoom[String(selected)]=true;});
  var adults=canonicalAccommodationChildFamilyAdults(child,items);
  if(!adults.some(function(item){return String(item.participationId)===guardianId;})&&guardian)adults.unshift(guardian);
  var old=ge('canonicalRoomChildFamilyDialog');if(old)old.remove();
  var dialog=document.createElement('dialog');dialog.id='canonicalRoomChildFamilyDialog';dialog.dir='rtl';dialog.className='canonical-room-child-dialog';
  var rows=adults.map(function(item){
    var id=String(item.participationId),isGuardian=id===guardianId,here=!!inRoom[id],free=!!pool.unhoused[id]||here;
    var note=here?'في هذه الغرفة':(free?'غير مسكّن':'مسكّن في غرفة أخرى');
    return '<label class="canonical-child-family-row"><input type="checkbox" name="adult" value="'+esc(id)+'"'+(isGuardian&&free?' checked disabled':'')+(free?'':' disabled')+'><span><strong>'+esc(item.person&&item.person.fullName||'بالغ')+'</strong><small>'+esc([isGuardian?'ولي أمر الطفل':'من الأسرة',canonicalAccommodationPersonAgeText(item.person),note].filter(Boolean).join(' · '))+'</small></span></label>';
  }).join('');
  var guardianFree=!!(guardian&&(pool.unhoused[guardianId]||inRoom[guardianId])),familyIds=adults.map(function(item){return String(item.participationId);});
  dialog.innerHTML='<div class="canonical-room-child-dialog-header"><h3>إضافة '+esc(child.person&&child.person.fullName||'الطفل')+'</h3><button type="button" class="canonical-room-child-dialog-close" aria-label="إغلاق">×</button></div><form method="dialog" class="canonical-room-child-form"><p>اختر من أسرة الطفل من سيسكن معه في هذه الغرفة. الطفل يُضاف بدون سرير مع ولي أمره.</p><div class="canonical-child-family-list">'+(rows||'<p>لا يوجد أفراد بالغون مسجلون في أسرة هذا الطفل.</p>')+'</div><p role="alert" class="child-error">'+(guardianFree?'':'ولي أمر الطفل مسكّن في غرفة أخرى. استخدم «إضافة طفل» لتحديد سرير للطفل.')+'</p><div class="canonical-room-child-dialog-actions"><button type="button" class="btn btn-gray child-cancel">إلغاء</button><button type="submit" class="btn btn-green child-save">إضافة للغرفة</button></div></form>';
  var form=dialog.querySelector('form');
  dialog.querySelector('.child-cancel').onclick=dialog.querySelector('.canonical-room-child-dialog-close').onclick=function(){dialog.close();};
  dialog.addEventListener('close',function(){dialog.remove();});
  form.onsubmit=function(event){
    event.preventDefault();
    var chosen=(guardianFree?[guardianId]:[]).concat(Array.prototype.map.call(form.querySelectorAll('input[name="adult"]:checked:not(:disabled)'),function(input){return input.value;}));
    var companions=familyIds.filter(function(id){return inRoom[id]||chosen.indexOf(id)>=0;});
    if(!companions.length){dialog.querySelector('.child-error').textContent='اختر فردًا من الأسرة ليسكن معه الطفل في هذه الغرفة.';return;}
    var toStage=chosen.filter(function(id,index){return chosen.indexOf(id)===index&&!inRoom[id];});
    if(toStage.length>canonicalAccommodationRoomFreeSlotKeys().length){dialog.querySelector('.child-error').textContent='لا توجد أماكن كافية في الغرفة لإضافة هؤلاء الأفراد.';return;}
    for(var index=0;index<toStage.length;index++){if(!addCanonicalAccommodationGuestToRoom(toStage[index])){dialog.querySelector('.child-error').textContent='تعذر إضافة أحد أفراد الأسرة إلى الغرفة.';return;}}
    dialog.close();
    addCanonicalAccommodationChildFromRoom(String(draft.roomId),companions.indexOf(guardianId)>=0?guardianId:companions[0],null,String(childParticipationId));
  };
  document.body.appendChild(dialog);dialog.showModal();return true;
}

function stageCanonicalAccommodationRoomGuardian(slotKey,person){
  var draft=canonicalAccommodationRoomEditorDraft,slot=getCanonicalAccommodationRoomSlotDraft(slotKey),search=ge('canonicalRoomSlotSearch_'+slotKey);
  if(!draft||!slot||!search||!person||!String(person.fullName||'').trim())return false;
  // One save carries one new guardian. A second one would replace the first while its slot still points at it, and the whole save would be rejected.
  var heldElsewhere=draft.guardian&&Object.keys(draft.slots).some(function(key){return key!==slotKey&&draft.slots[key].guardianDraftId===draft.guardian.draftId;});
  if(heldElsewhere){showToast('يمكن إضافة اسم جديد واحد فقط في كل حفظ. احفظ الغرفة أولاً ثم أضف الاسم التالي.','warning');return false;}
  var draftId='guardian-'+crypto.randomUUID();
  draft.guardian={draftId:draftId,participationId:null,personId:person.personId||null,fullName:String(person.fullName).trim(),phone:String(person.phone||'').trim(),church:String(person.church||'').trim(),gender:person.gender||null,dateOfBirth:person.dateOfBirth||null};
  slot.guardianDraftId=draftId;slot.selectedParticipationId=null;slot.selectedLabel=draft.guardian.fullName;
  ge('canonicalRoomSlotParticipation_'+slotKey).value='';search.value=slot.selectedLabel;
  renderCanonicalAccommodationRoomSlotGuardianActions(slotKey);
  return true;
}

function openCanonicalAccommodationRoomSlotPersonDialog(slotKey){
  if(!getCanonicalAccommodationRoomSlotDraft(slotKey)||!currentConferenceSectionCapability('peopleManage'))return false;
  canonicalAccommodationRoomEditorDraft.activeSlotKey=slotKey;personDialogContext={guestRowId:null,childRowId:null,targetField:'',accommodationAssignment:false,accommodationRoomSlotKey:slotKey};return openPersonDialog();
}

function resumeCanonicalAccommodationRoomSlotForPerson(personId,slotKey){
  var draft=canonicalAccommodationRoomEditorDraft,current=getCurrentConference(),integration=window.PlatformIntegration;
  if(!draft||!current||String(current.id)!==draft.conferenceId||!getCanonicalAccommodationRoomSlotDraft(slotKey)||!integration||!personId)return false;
  var expectedConferenceId=String(current.id),expectedRoomId=String(draft.roomId);
  return hydrateCanonicalConferenceParticipations(current.id,{silent:true}).then(function(){
    var active=getCurrentConference(),state=integration.getConferenceParticipationState(expectedConferenceId);
    if(canonicalAccommodationRoomEditorDraft!==draft||!active||String(active.id)!==expectedConferenceId||String(draft.roomId)!==expectedRoomId||!getCanonicalAccommodationRoomSlotDraft(slotKey))return false;
    var participation=state&&(state.items||[]).find(function(item){return item.status==='active'&&String(item.personId)===String(personId);});
    if(!participation){showToast('تم حفظ الشخص لكن لم تظهر مشاركته بعد. أعد فتح الغرفة للتحقق.','error');return false;}
    draft.participations=(state.items||[]).filter(function(item){return item.status==='active';});
    var search=ge('canonicalRoomSlotSearch_'+slotKey);
    if(!search)return false;
    search.value=participation.person&&participation.person.fullName||'';
    renderCanonicalAccommodationRoomSlotCandidates(slotKey);
    return selectCanonicalAccommodationRoomSlotParticipation(slotKey,participation.participationId);
  }).catch(function(){showToast('تم حفظ الشخص لكن تعذر تحديث قائمة المشاركين. أعد فتح الغرفة.','error');return false;});
}
var canonicalRoomChildAdditionPending=false;
var ACCOMMODATION_REPORT_CSS='*{box-sizing:border-box}body{margin:0;font:12px/1.4 Tahoma,Arial,sans-serif;color:#13233b}h1{margin:0 0 5px;font-size:18px}h1 small{font-size:11px;font-weight:400;color:#5b6b80;margin-inline-start:10px}h2{margin:8px 0 5px;font-size:15px;break-after:avoid}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;align-items:start}.room{break-inside:avoid;border:1px solid #94a3b3;border-radius:6px;overflow:hidden}.room header{display:flex;justify-content:space-between;align-items:baseline;padding:3px 7px;font-size:11.5px}.room header b{font-size:16px}.room.full header{background:#d8f5e5}.room.partial header{background:#ffe6c2}.room.over header{background:#fbd5d5}.fam{padding:2px 7px;border-top:1px solid #e3e8ef}.p{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 6px}.p .n{font-weight:700}.p .m{color:#5b6b80;font-size:11px}.p.child{margin:2px 14px 0 0;padding-right:6px;border-right:2px solid #7c3aed}.p.child .n{font-weight:400}.tag{margin-inline-start:auto;padding:0 6px;border-radius:8px;font-size:10.5px}.tag.sub{background:#d8f5e5;color:#0c6b3c}.tag.nosub{background:#ffe6c2;color:#9a4a05}.floor{margin-bottom:4px}';
// Builds a real PDF file from the accommodation report (print dialogs do nothing in many phone browsers / installed apps).
// The report is drawn inside a tiny hidden page of its own: html2canvas copies the whole document for every capture, so using the
// real (large) app page froze phones. Sections are captured one at a time and pages are encoded and freed one at a time to keep memory low.
function buildCanonicalAccommodationReportPdf(reportHtml){
  if(typeof html2canvas!=='function')return Promise.reject(new Error('html2canvas unavailable'));
  var frame=document.createElement('iframe');
  frame.setAttribute('aria-hidden','true');
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:1122px;height:900px;border:0;z-index:-1;';
  frame.srcdoc='<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>'+ACCOMMODATION_REPORT_CSS+'body{width:1122px;padding:20px;background:#fff}</style></head><body>'+reportHtml+'</body></html>';
  var pause=function(){return new Promise(function(resolve){setTimeout(resolve,30);});};
  var release=function(canvas){canvas.width=0;canvas.height=0;};
  var loaded=new Promise(function(resolve){frame.onload=resolve;});
  document.body.appendChild(frame);
  return loaded.then(function(){
    var doc=frame.contentDocument;
    return (doc.fonts&&doc.fonts.ready?doc.fonts.ready:Promise.resolve()).then(function(){return doc;});
  }).then(function(doc){
    var sections=Array.prototype.slice.call(doc.querySelectorAll('h1,.floor'));
    return sections.reduce(function(chain,section){
      return chain.then(function(results){
        return pause().then(function(){return html2canvas(section,{scale:1.5,backgroundColor:'#ffffff',logging:false,windowWidth:1122});}).then(function(canvas){results.push(canvas);return results;});
      });
    },Promise.resolve([]));
  }).then(function(canvases){
    var pages=buildV3ReportsPdfPageCanvases(canvases);
    canvases.forEach(release);
    var pageImages=[];
    return pages.reduce(function(chain,page){
      return chain.then(function(){return pause();}).then(function(){
        pageImages.push({width:page.width,height:page.height,bytes:canvasToJpegBytes(page,0.9)});
        release(page);
      });
    },Promise.resolve()).then(function(){return new Blob([buildSimplePdfFromJpegPages(pageImages)],{type:'application/pdf'});});
  }).then(function(blob){frame.remove();return blob;},function(error){frame.remove();throw error;});
}

function exportCanonicalAccommodationReview(){
  var current=getCurrentConference(),integration=window.PlatformIntegration,state=canonicalAccommodationState();
  if(!current||!state||!(state.houses||[]).length){showToast('لا يوجد تسكين لتصديره.','error');return false;}
  var day=getConferenceOperationalDay(current),partState=integration&&typeof integration.getConferenceParticipationState==='function'?integration.getConferenceParticipationState(current.id):null,byParticipation={};
  ((partState&&partState.items)||[]).forEach(function(item){byParticipation[String(item.participationId)]=item;});
  var ageText=function(person){var value=canonicalAccommodationPersonAgeText(person);return value?esc(value):'';};
  var bedLabel=function(type){return type==='shared'?'بدون سرير':type==='extra'?'سرير إضافي':'سرير أساسي';};
  var personLine=function(occupancy,isChild){
    var person=occupancy.person||{},part=byParticipation[String(occupancy.participationId)]||{},subscribed=(part.bookings||[]).length>0;
    var badge=isChild?'<span class="tag '+(subscribed?'sub':'nosub')+'">'+(subscribed?'باشتراك':'بدون اشتراك')+'</span>':'';
    var meta=[ageText(person),isChild?bedLabel(occupancy.bedType):(occupancy.bedType==='extra'?'سرير إضافي':'')].filter(Boolean).join(' · ');
    return '<div class="p'+(isChild?' child':'')+'"><span class="n">'+esc(person.fullName||'نزيل بدون اسم')+'</span>'+(meta?'<span class="m">'+meta+'</span>':'')+badge+'</div>';
  };
  var body='',pages=0;
  state.houses.forEach(function(house){(house.floors||[]).forEach(function(floor){
    var rooms=(floor.rooms||[]).filter(function(room){return room.isClosed!==true;});
    if(!rooms.length)return;
    var cards='';
    rooms.forEach(function(room){
      var occupancies=getCanonicalAccommodationOccupanciesOnDay(room,day),capacity=Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0),beds=occupancies.filter(function(item){return item.bedType!=='shared';}).length;
      if(!occupancies.length)return;
      var status=beds>capacity?'over':beds>=capacity&&capacity>0?'full':'partial',label=status==='over'?'تجاوز السعة':status==='full'?'مكتملة':'مشغولة جزئيًا',groups=groupCanonicalAccommodationOccupancies(occupancies);
      var list=groups.rows.map(function(row){return '<div class="fam">'+personLine(row.occupancy,false)+row.children.map(function(child){return personLine(child,true);}).join('')+'</div>';}).join('')+groups.unlinkedChildren.map(function(child){return '<div class="fam">'+personLine(child,true)+'</div>';}).join('');
      cards+='<section class="room '+status+'"><header><b>غرفة '+esc(room.roomNumber)+'</b><span>'+label+' · '+beds+' من '+capacity+'</span></header>'+list+'</section>';
    });
    if(!cards)return;
    body+='<div class="floor"><h2>'+esc(house.name||'')+' · '+esc(floor.name||'')+'</h2><div class="grid">'+cards+'</div></div>';
    pages++;
  });});
  if(!pages){showToast('لا يوجد تسكين لتصديره.','error');return false;}
  // The report is shown inside the page (not a pop-up window) so it can be printed, saved as PDF or shared from a phone.
  var title='مراجعة الغرف والتسكين',scope='#accommodationReport ';
  var reportCss=ACCOMMODATION_REPORT_CSS.replace(/(^|\})([^@}{][^{}]*)\{/g,function(match,start,selectors){return start+selectors.split(',').map(function(selector){var value=selector.trim();return value==='body'?'#accommodationReport':scope+value;}).join(',')+'{';});
  var oldOverlay=ge('accommodationReportOverlay');if(oldOverlay)oldOverlay.remove();
  var oldStyle=ge('accommodationReportStyle');if(oldStyle)oldStyle.remove();
  var style=document.createElement('style');style.id='accommodationReportStyle';
  style.textContent='@page{size:A4 landscape;margin:8mm}#accommodationReportOverlay{position:fixed;inset:0;z-index:100000;background:#fff;overflow:auto;direction:rtl}#accommodationReportOverlay .ar-toolbar{position:sticky;top:0;z-index:1;display:flex;gap:8px;padding:8px 10px;background:#13233b}#accommodationReportOverlay .ar-toolbar button{min-height:40px;padding:0 16px;border:0;border-radius:8px;font:700 14px Tahoma,Arial,sans-serif;cursor:pointer}#accommodationReportOverlay .ar-pdf,#accommodationReportOverlay .ar-share{background:#16a34a;color:#fff}#accommodationReportOverlay .ar-print{background:#2563eb;color:#fff}#accommodationReportOverlay .ar-toolbar button[hidden]{display:none}#accommodationReportOverlay .ar-toolbar button:disabled{opacity:.6}#accommodationReportOverlay .ar-close{background:#e2e8f0;color:#13233b}#accommodationReport{padding:10px}'+reportCss+'@media screen and (max-width:900px){#accommodationReport .grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media print{body>*:not(#accommodationReportOverlay){display:none!important}#accommodationReportOverlay{position:static;overflow:visible}#accommodationReportOverlay .ar-toolbar{display:none}#accommodationReport{padding:0}#accommodationReport .grid{grid-template-columns:repeat(4,minmax(0,1fr))}}';
  var overlay=document.createElement('div');overlay.id='accommodationReportOverlay';
  overlay.innerHTML='<div class="ar-toolbar"><button type="button" class="ar-pdf">حفظ PDF</button><button type="button" class="ar-share" hidden>مشاركة</button><button type="button" class="ar-print">طباعة</button><button type="button" class="ar-close">إغلاق</button></div><div id="accommodationReport"><h1>'+esc(title)+'<small>'+esc(current.name||'')+' · اليوم '+esc(day)+'</small></h1>'+body+'</div>';
  function closeReport(){overlay.remove();style.remove();}
  overlay.querySelector('.ar-close').onclick=closeReport;
  overlay.querySelector('.ar-print').onclick=function(){window.print();};
  var pdfFileName='مراجعة-التسكين-'+safeCardPngFilePart(current.name||'المؤتمر','المؤتمر')+'-يوم-'+safeCardPngFilePart(String(day),'1')+'.pdf';
  var pdfPromise=null;
  function ensureReportPdf(){
    if(!pdfPromise){showToast('جارٍ إنشاء ملف PDF...','info');var pdfButtons=overlay.querySelectorAll('.ar-pdf,.ar-share');pdfButtons.forEach(function(button){button.disabled=true;});
      var enable=function(){pdfButtons.forEach(function(button){button.disabled=false;});};
      pdfPromise=buildCanonicalAccommodationReportPdf(overlay.querySelector('#accommodationReport').innerHTML).then(function(blob){enable();return blob;},function(error){enable();pdfPromise=null;throw error;});}
    return pdfPromise;
  }
  overlay.querySelector('.ar-pdf').onclick=function(){
    ensureReportPdf().then(function(blob){downloadV3ReportsPdfBlob(blob,pdfFileName);showToast('تم إنشاء ملف PDF.');}).catch(function(){showToast('تعذر إنشاء ملف PDF.','error');});
  };
  var shareButton=overlay.querySelector('.ar-share');
  if(navigator.share&&navigator.canShare&&typeof File==='function'&&navigator.canShare({files:[new File(['%PDF'],'t.pdf',{type:'application/pdf'})]}))shareButton.hidden=false;
  shareButton.onclick=function(){
    ensureReportPdf().then(function(blob){return navigator.share({files:[new File([blob],pdfFileName,{type:'application/pdf'})],title:title});}).catch(function(error){
      if(error&&error.name==='AbortError')return;
      showToast(pdfPromise?'اضغط مشاركة مرة أخرى.':'تعذر إنشاء ملف PDF.','warning');
    });
  };
  document.head.appendChild(style);document.body.appendChild(overlay);
  return true;
}

function addCanonicalAccommodationChildFromRoom(roomId,guardianParticipationId,guardianDraftId,wantedChildId){
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId);
  if(!current||!room||room.isClosed||canonicalRoomChildAdditionPending||!currentConferenceSectionCapability('accommodationManage')||!currentConferenceSectionCapability('peopleManage'))return false;
  var editor=canonicalAccommodationRoomEditorDraft;if(!editor)return false;
  var operationalDay=getConferenceOperationalDay(current),roomGuardians=getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return !isCanonicalAccommodationChild(item);});
  var staged=editor.guardian&&(!guardianDraftId||String(editor.guardian.draftId)===String(guardianDraftId))?editor.guardian:null;
  if(staged){var stagedSlot=Object.keys(editor.slots||{}).map(function(key){return editor.slots[key];}).find(function(slot){return slot.guardianDraftId===staged.draftId;});if(stagedSlot)roomGuardians.push({draftId:staged.draftId,participationId:null,person:{fullName:staged.fullName},arrivalDay:Number(ge('canonicalRoomSlotArrival_'+stagedSlot.slotKey).value),leaveDay:ge('canonicalRoomSlotLeave_'+stagedSlot.slotKey).value?Number(ge('canonicalRoomSlotLeave_'+stagedSlot.slotKey).value):null});}
  var guardians=[],seenGuardianStays={};
  (canonicalAccommodationState().houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(candidateRoom){(candidateRoom.occupancies||[]).filter(function(item){return item.participationStatus==='active'&&!isCanonicalAccommodationChild(item);}).forEach(function(item){var key=String(item.participationId||'')+'|'+String(item.occupancyId||'');if(!seenGuardianStays[key]){seenGuardianStays[key]=true;guardians.push({participationId:String(item.participationId),person:item.person||{},arrivalDay:Number(item.arrivalDay),leaveDay:item.leaveDay==null?null:Number(item.leaveDay),roomId:String(candidateRoom.roomId)});}});});});});
  if(staged){guardians.push({draftId:staged.draftId,participationId:null,person:{fullName:staged.fullName},arrivalDay:roomGuardians[roomGuardians.length-1].arrivalDay,leaveDay:roomGuardians[roomGuardians.length-1].leaveDay,roomId:String(roomId)});}
  Object.keys(editor.slots||{}).forEach(function(slotKey){
    var slot=editor.slots[slotKey],participationId=String(slot&&slot.selectedParticipationId||'');
    if(!participationId||guardians.some(function(item){return String(item.participationId||'')===participationId&&String(item.roomId||'')===String(roomId);}))return;
    var arrivalField=ge('canonicalRoomSlotArrival_'+slotKey),leaveField=ge('canonicalRoomSlotLeave_'+slotKey),arrivalDay=arrivalField&&arrivalField.value?Number(arrivalField.value):operationalDay;
    if(!Number.isInteger(arrivalDay)||arrivalDay<1)return;
    var selected=(slot.available||[]).find(function(item){return String(item.participationId)===participationId;})||(editor.participations||[]).find(function(item){return String(item.participationId)===participationId;});
    if(selected&&selected.guardianParticipationId)return;
    guardians.push({participationId:participationId,person:selected&&selected.person||{fullName:slot.selectedLabel||''},arrivalDay:arrivalDay,leaveDay:leaveField&&leaveField.value?Number(leaveField.value):null,roomId:String(roomId)});
  });
  var old=ge('canonicalRoomChildDialog');if(old)old.remove();
  var dialog=document.createElement('dialog');dialog.id='canonicalRoomChildDialog';dialog.dir='rtl';
  dialog.className='canonical-room-child-dialog';
  var roomOptions=[];(canonicalAccommodationState().houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(item){if(!item.isClosed)roomOptions.push('<option value="'+esc(item.roomId)+'"'+(String(item.roomId)===String(roomId)?' selected':'')+'>غرفة '+esc(item.roomNumber)+'</option>');});});});
  // Existing children: every active child who is not accommodated (or staged) yet. Without a bed the companion must be a family adult in this room; with a bed the registered guardian may stay in any room.
  var accommodatedIds={};
  (canonicalAccommodationState().houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(candidateRoom){(candidateRoom.occupancies||[]).forEach(function(item){if(item.participationStatus==='active')accommodatedIds[String(item.participationId)]=true;});});});});
  (editor.children||[]).forEach(function(child){if(child.participationId)accommodatedIds[String(child.participationId)]=true;});
  var existingChildren=(editor.participations||[]).filter(function(item){return item.status==='active'&&item.guardianParticipationId&&!accommodatedIds[String(item.participationId)];});
  dialog.innerHTML='<div class="canonical-room-child-dialog-header"><h3>إضافة طفل لمسودة الأسرة</h3><button type="button" class="canonical-room-child-dialog-close" aria-label="إغلاق">×</button></div><form method="dialog" class="canonical-room-child-form"><fieldset class="canonical-room-child-source"><legend>مصدر بيانات الطفل</legend><label><input type="radio" name="source" value="existing"'+(existingChildren.length?' checked':' disabled')+'> طفل موجود</label><label><input type="radio" name="source" value="new"'+(existingChildren.length?'':' checked')+'> طفل جديد</label></fieldset><label>ولي الأمر<select name="guardian"></select><small class="guardian-help"></small></label><label class="child-existing-field">الطفل الموجود<select name="existingChild">'+existingChildren.map(function(item){return '<option value="'+esc(item.participationId)+'">'+esc(item.person&&item.person.fullName||'طفل')+'</option>';}).join('')+'</select></label><label class="child-new-field">اسم الطفل الجديد<input name="child" autocomplete="off"></label><label>نوع السرير<select name="bed"><option value="shared">بدون سرير</option><option value="base">سرير أساسي</option><option value="extra">سرير إضافي</option></select></label><label>الغرفة<select name="targetRoom">'+roomOptions.join('')+'</select></label><label>وصول<input name="arrival" type="number" min="1" required></label><label>مغادرة<input name="leave" type="number" min="2"></label><p role="alert" class="child-error"></p><div class="canonical-room-child-dialog-actions"><button type="button" class="btn btn-gray child-cancel">إلغاء</button><button type="submit" class="btn btn-green child-save">إضافة للمسودة</button></div></form>';
  var form=dialog.querySelector('form'),select=form.elements.guardian;
  function sourceMode(){return form.elements.source.value;}
  function selectedExistingChild(){return existingChildren.find(function(item){return String(item.participationId)===String(form.elements.existingChild.value);})||null;}
  function guardianKey(item){return String(item&&item.participationId||item&&item.draftId||'');}
  function stayEnd(value){return value==null?Number.MAX_SAFE_INTEGER:Number(value);}
  function availableGuardians(){var bed=form.elements.bed.value,target=String(form.elements.targetRoom.value||roomId),arrival=Number(form.elements.arrival.value||operationalDay),leave=form.elements.leave.value?Number(form.elements.leave.value):null,options=guardians.filter(function(item){var samePeriod=Number(item.arrivalDay)===arrival&&stayEnd(item.leaveDay)===stayEnd(leave),covers=Number(item.arrivalDay)<=arrival&&stayEnd(item.leaveDay)>=stayEnd(leave);return bed==='shared'?String(item.roomId||roomId)===target&&(samePeriod||sourceMode()==='existing'):covers;}),existingMode=sourceMode()==='existing';return existingMode?options.filter(function(item){return guardianChildren(item).length>0;}):options;}
  function guardianChildren(item){var key=String(item&&item.participationId||'');return key?existingChildren.filter(function(child){return form.elements.bed.value==='shared'?canonicalAccommodationIsChildFamilyAdult(key,child,editor.participations):String(child.guardianParticipationId)===key;}):[];}
  function renderExistingChildOptions(){var picker=form.elements.existingChild,list=guardianChildren({participationId:select.value});picker.innerHTML=list.map(function(item){return '<option value="'+esc(item.participationId)+'">'+esc(item.person&&item.person.fullName||'طفل')+'</option>';}).join('');if(wantedChildId&&list.some(function(item){return String(item.participationId)===String(wantedChildId);}))picker.value=String(wantedChildId);}
  function renderGuardianOptions(preferred){var options=availableGuardians(),previous=preferred||select.value;select.innerHTML='';options.forEach(function(item){var option=document.createElement('option');option.value=guardianKey(item);option.textContent=item.person&&item.person.fullName||'ولي أمر جديد';select.appendChild(option);});if(options.some(function(item){return guardianKey(item)===String(previous);}))select.value=String(previous);select.required=true;if(sourceMode()==='existing')renderExistingChildOptions();var shared=form.elements.bed.value==='shared';dialog.querySelector('.guardian-help').textContent=!options.length?(sourceMode()==='existing'?'لا يوجد ولي أمر في هذه الغرفة له طفل مسجل لم يُسكَّن بعد. اختر «طفل جديد» لإضافة طفل.':!guardians.length?'لا يوجد ولي أمر نشط ومُسكّن فعليًا في المؤتمر. سكّن ولي الأمر أولًا، ثم أضف الطفل.':'يوجد ولي أمر مسكّن، لكن فترة إقامة الطفل أو الغرفة أو نوع السرير لا تتوافق مع إقامته. بدون سرير: نفس الغرفة والفترة؛ بسرير مستقل: إقامة ولي الأمر تغطي فترة الطفل.'):shared?'بدون سرير يتطلب ولي أمر بإقامة مطابقة في هذه الغرفة والفترة.':'يمكن أن يكون ولي الأمر مقيمًا في غرفة أخرى.';}
  function syncSource(){var existing=sourceMode()==='existing';dialog.querySelector('.child-existing-field').hidden=!existing;dialog.querySelector('.child-new-field').hidden=existing;form.elements.child.required=!existing;renderGuardianOptions(guardianParticipationId||guardianDraftId);}
  function refreshGuardians(){renderGuardianOptions();}
  form.elements.source.forEach(function(input){input.addEventListener('change',syncSource);});select.addEventListener('change',function(){if(sourceMode()==='existing')renderExistingChildOptions();});form.elements.bed.addEventListener('change',refreshGuardians);form.elements.targetRoom.addEventListener('change',refreshGuardians);form.elements.arrival.addEventListener('change',refreshGuardians);form.elements.leave.addEventListener('change',refreshGuardians);
  var initialGuardian=guardians.find(function(item){return guardianKey(item)===String(guardianParticipationId||guardianDraftId||'');})||guardians[0];form.elements.arrival.value=initialGuardian?initialGuardian.arrivalDay:operationalDay;form.elements.leave.value=initialGuardian&&initialGuardian.leaveDay||'';renderGuardianOptions(guardianParticipationId||guardianDraftId);syncSource();
  var selectedGuardian=availableGuardians().find(function(item){return guardianKey(item)===String(select.value);})||availableGuardians()[0];form.elements.arrival.value=selectedGuardian?selectedGuardian.arrivalDay:operationalDay;form.elements.leave.value=selectedGuardian&&selectedGuardian.leaveDay||'';
  dialog.querySelector('.child-cancel').onclick=dialog.querySelector('.canonical-room-child-dialog-close').onclick=function(){dialog.close();};
  dialog.addEventListener('close',function(){dialog.remove();});
  form.onsubmit=function(event){
    event.preventDefault();
    var existingChild=sourceMode()==='existing'?selectedExistingChild():null,name=existingChild&&existingChild.person&&existingChild.person.fullName||String(form.elements.child.value||'').trim(),guardian=availableGuardians().find(function(item){return guardianKey(item)===select.value;}),bedType=form.elements.bed.value,arrival=Number(form.elements.arrival.value),leave=form.elements.leave.value?Number(form.elements.leave.value):null,targetRoomId=String(form.elements.targetRoom.value||roomId);
    var fresh=findCanonicalAccommodationEntity('room',roomId);
    if(!name||!guardian||!fresh||fresh.isClosed){dialog.querySelector('.child-error').textContent=!guardian?'لا يوجد ولي أمر مؤهل لهذه الغرفة والفترة. تأكد من تسكين ولي الأمر فعليًا، وتطابق الغرفة والفترة للطفل بدون سرير، أو تغطية فترة الطفل للسرير المستقل.':!name?'أدخل اسم الطفل أو اختر طفلًا موجودًا.':'الغرفة غير متاحة للتسكين.';return;}
    if(existingChild&&existingChild.guardianParticipationId&&String(existingChild.guardianParticipationId)!==String(guardian.participationId||'')&&!(bedType==='shared'&&canonicalAccommodationIsChildFamilyAdult(guardian.participationId,existingChild,editor.participations))){dialog.querySelector('.child-error').textContent='الطفل مرتبط بالفعل بولي أمر آخر. اختر ولي الأمر المرتبط بالطفل، أو صحح العلاقة من إدارة المشاركين قبل التسكين.';return;}
    if(bedType==='extra'){var targetRoom=findCanonicalAccommodationEntity('room',targetRoomId);if(!targetRoom||targetRoom.isClosed){dialog.querySelector('.child-error').textContent='الغرفة المختارة غير متاحة للتسكين.';return;}}
    if(bedType==='shared'){targetRoomId=String(roomId);arrival=Number(guardian.arrivalDay);leave=guardian.leaveDay==null?null:Number(guardian.leaveDay);}
    if(!Number.isInteger(arrival)||arrival<1||leave!==null&&(!Number.isInteger(leave)||leave<=arrival)){dialog.querySelector('.child-error').textContent='تحقق من فترة الإقامة.';return;}
    canonicalRoomChildAdditionPending=true;dialog.querySelector('.child-save').disabled=true;
    var integration=window.PlatformIntegration;
    if(!editor||typeof integration.searchConferencePeople!=='function'){canonicalRoomChildAdditionPending=false;dialog.querySelector('.child-save').disabled=false;dialog.querySelector('.child-error').textContent='تعذر بدء إضافة الطفل.';return;}
    var activeMatches=existingChild?[existingChild]:(editor.participations||[]).filter(function(item){return item.status==='active'&&normalizePersonKey(item.person&&item.person.fullName||'')===normalizePersonKey(name);});
    var lookup=existingChild?Promise.resolve([]):integration.searchConferencePeople(current.id,name,20);
    lookup.then(function(items){var exact=(items||[]).filter(function(item){return normalizePersonKey(item.fullName||'')===normalizePersonKey(name);});if(activeMatches.length>1||!activeMatches.length&&exact.length>1)throw {code:'CANONICAL_CHILD_NAME_AMBIGUOUS'};var draftId=crypto.randomUUID(),child={draftId:draftId,guardianDraftId:guardian.draftId||null,guardianParticipationId:guardian.participationId?String(guardian.participationId):null,participationId:activeMatches.length?String(activeMatches[0].participationId):null,personId:activeMatches.length?String(activeMatches[0].personId||''):(exact.length?String(exact[0].personId):null),fullName:name,targetRoomId:targetRoomId,arrivalDay:arrival,leaveDay:leave,bedType:bedType};editor.children.push(child);var target=findCanonicalAccommodationEntity('room',targetRoomId),rows=ge('m_guests');if(rows)rows.insertAdjacentHTML('afterbegin','<div class="guest-person-row canonical-room-child" data-family-child-draft="'+draftId+'"><div class="guest-slot-person"><strong>↳ '+esc(name)+'</strong><div class="person-meta">'+(bedType==='shared'?'بدون سرير':bedType==='extra'?'سرير إضافي تلقائي':'سرير أساسي')+' • غرفة '+esc(target&&target.roomNumber||'')+' • ولي الأمر: '+esc(guardian.person&&guardian.person.fullName||'')+' • ضمن المسودة</div></div><button type="button" class="btn btn-red btn-sm" onclick="removeCanonicalAccommodationChildDraft(\''+draftId+'\')">إزالة</button></div>');dialog.close();}).catch(function(error){if(dialog.isConnected)dialog.querySelector('.child-error').textContent=formatCanonicalAccommodationAssignmentFailure(error);}).finally(function(){canonicalRoomChildAdditionPending=false;if(dialog.isConnected)dialog.querySelector('.child-save').disabled=false;});
  };
  document.body.appendChild(dialog);dialog.showModal();return true;
}
function removeCanonicalAccommodationChildDraft(draftId){var draft=canonicalAccommodationRoomEditorDraft;if(!draft)return false;draft.children=(draft.children||[]).filter(function(child){return child.draftId!==draftId;});var row=document.querySelector('[data-family-child-draft="'+draftId+'"]');if(row)row.remove();return true;}
function renderCanonicalAccommodationCompactOccupants(occupancies,keyHolder,canManage,availableBeds,isClosed,openAction){
  var groups=groupCanonicalAccommodationOccupancies(occupancies),renderRow=function(occupancy,isChild,unlinked){
    var person=occupancy.person||{},name=person.fullName||'نزيل بدون اسم';
    var tone=isChild?(occupancy.bedType==='shared'?'is-child-shared':'is-child-bed'):(occupancy.bedType==='extra'?'is-extra':'is-adult');
    var avatar='<span class="guest-avatar">'+esc(String(name).trim().charAt(0))+'</span>';
    var arrival=isChild?(occupancy.arrivedAt?'<span class="guest-state arrived" data-tip="وصل">'+accommodationIcon('checkCircle')+'</span>':''):'<button type="button" class="accommodation-arrival '+(occupancy.arrivedAt?'arrived':'not-arrived')+'" '+(canManage?'onclick="setCanonicalAccommodationArrival(\''+occupancy.occupancyId+'\','+(!occupancy.arrivedAt)+')"':'disabled')+' aria-label="'+(occupancy.arrivedAt?'وصل':'لم يصل')+'" data-tip="'+(occupancy.arrivedAt?'وصل':'لم يصل')+'">'+accommodationIcon(occupancy.arrivedAt?'checkCircle':'circle')+'</button>';
    if(isChild)return '<div class="accommodation-compact-person is-child '+tone+'">'+avatar+'<div class="accommodation-compact-person-main"><span class="accommodation-compact-name">'+esc(name)+'</span>'+(occupancy.intakeOverLimit?'<small class="accommodation-intake-mark">بعد الحد</small>':'')+(unlinked?'<small class="accommodation-guardian-missing">'+(canonicalAccommodationGuardianParticipationId(occupancy)?'ولي الأمر خارج الغرفة':'بدون ولي مرتبط')+'</small>':'')+'</div><span class="guest-link" aria-hidden="true">'+accommodationIcon('link')+'</span><small class="accommodation-person-type">'+accommodationIcon('child')+(occupancy.bedType==='shared'?'مرافق':'طفل')+'</small>'+arrival+'</div>';
    var family=canonicalAccommodationFamilyContext(occupancy);
    var holdsKey=!!(keyHolder&&String(keyHolder.occupancyId)===String(occupancy.occupancyId)),keyMark=holdsKey?'<span class="guest-key" data-tip="استلم المفتاح" aria-label="استلم المفتاح">'+accommodationIcon('key')+'</span>':'',dragAttrs=canManage?' draggable="true" data-occupancy-id="'+esc(occupancy.occupancyId)+'"':'';
    return '<div class="accommodation-compact-person '+tone+(holdsKey?' has-key':'')+'"'+dragAttrs+'>'+avatar+'<div class="accommodation-compact-person-main"><span class="accommodation-compact-name">'+esc(name)+'</span>'+(occupancy.intakeOverLimit?'<small class="accommodation-intake-mark">بعد الحد</small>':'')+((unlinked||(!family.isRoot&&family.rootFullName))?'<small class="accommodation-family-root-note">'+(!family.isRoot&&family.rootFullName?'تابع: '+esc(family.rootFullName):'')+'</small>'+(unlinked?'<small class="accommodation-guardian-missing">'+(canonicalAccommodationGuardianParticipationId(occupancy)?'ولي الأمر خارج الغرفة':'بدون ولي مرتبط')+'</small>':''):'')+'</div>'+keyMark+arrival+'</div>';
  };
  var html=groups.rows.map(function(row){return renderRow(row.occupancy,false,false)+row.children.map(function(child){return renderRow(child,true,false);}).join('');}).join('');
  html+=groups.unlinkedChildren.map(function(child){return renderRow(child,true,true);}).join('');
  if(!isClosed&&Number(availableBeds)>0)html+='<button type="button" class="accommodation-compact-person is-available" '+(openAction&&canManage?'onclick="'+openAction+'"':'disabled')+'>'+accommodationIcon('plus')+'متاح '+Number(availableBeds)+'</button>';
  return html||'<div class="accommodation-empty-room">'+(isClosed?'الغرفة مغلقة':'الغرفة فارغة')+'</div>';
}

function accommodationRoomQuickAction(kind,roomId){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var room=findCanonicalAccommodationEntity('room',roomId),day=getConferenceOperationalDay(getCurrentConference());
  if(!room)return false;
  if(kind==='extra-bed')return addCanonicalAccommodationRoomExtraBed(roomId);
  if(kind==='remove-extra-bed')return addCanonicalAccommodationRoomExtraBed(roomId,-1);
  var present=getCanonicalAccommodationOccupanciesOnDay(room,day);
  if(kind==='move')return startCanonicalAccommodationRoomMove(roomId);
  if(kind==='clear')return clearCanonicalAccommodationRoom(roomId);
  return false;
}

function canonicalAccommodationRoomTopLevelStays(room,day){
  var present=getCanonicalAccommodationOccupanciesOnDay(room,day),groups=groupCanonicalAccommodationOccupancies(present);
  return groups.rows.map(function(row){return row.occupancy;}).concat(groups.unlinkedChildren);
}

function clearCanonicalAccommodationRoom(roomId){
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId),day=getConferenceOperationalDay(current);
  if(!current||!room)return false;
  var stays=canonicalAccommodationRoomTopLevelStays(room,day);
  if(!stays.length){showToast('الغرفة فارغة بالفعل.');return false;}
  var count=getCanonicalAccommodationOccupanciesOnDay(room,day).length;
  if(!confirm('مسح '+count+' من نزلاء الغرفة '+(room.roomNumber||'')+' نهائيًا؟'))return false;
  var removals=stays.map(function(item){return {occupancyId:String(item.occupancyId),expectedRevision:Number(item.revision)};});
  var draft={operationId:crypto.randomUUID(),roomId:String(room.roomId),revision:Number(room.revision),assignmentRevision:Number(room.roomAssignmentRevision||0),guardian:null,children:[]};
  return canonicalAccommodationMutation(submitCanonicalAccommodationRoomDraft(current,draft,null,[],[],[],removals),'✅ تم مسح نزلاء الغرفة',formatCanonicalAccommodationAssignmentFailure);
}

function startCanonicalAccommodationRoomMove(roomId){
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId),day=getConferenceOperationalDay(current);
  if(!current||!room)return false;
  var stays=canonicalAccommodationRoomTopLevelStays(room,day);
  if(!stays.length){showToast('لا يوجد نزلاء في الغرفة لنقلهم.','error');return false;}
  if(stays.length===1)return moveCanonicalAccommodationWholeRoom(roomId);
  var items=[{label:'الغرفة كاملة ('+getCanonicalAccommodationOccupanciesOnDay(room,day).length+' نزيل)',searchText:'الغرفة كاملة الكل',data:'__room__'}].concat(stays.map(function(item){return {label:(item.person&&item.person.fullName)||'نزيل',searchText:(item.person&&item.person.fullName)||'',data:String(item.occupancyId)};}));
  openSearchableSelectDialog('نقل: اختر الغرفة كاملة أو نزيلًا',items,function(choice){
    if(!choice)return;
    if(choice==='__room__')return moveCanonicalAccommodationWholeRoom(roomId);
    return moveCanonicalAccommodation(choice);
  });
  return true;
}

function dropCanonicalAccommodationOccupancyOnRoom(occupancyId,targetRoomId){
  var current=getCurrentConference(),integration=window.PlatformIntegration,occupancy=findCanonicalAccommodationEntity('occupancy',occupancyId),target=findCanonicalAccommodationEntity('room',targetRoomId);
  if(!current||!integration||!occupancy||!target||canonicalAccommodationOccupancyRoomId(occupancyId)===String(targetRoomId))return false;
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  if(target.isClosed){showToast('الغرفة المستهدفة مغلقة.','error');return false;}
  var day=getConferenceOperationalDay(current),capacity=Number(target.baseCapacity||0)+Number(target.extraBedCapacity||0),used=getCanonicalAccommodationOccupanciesOnDay(target,day).filter(function(item){return item.bedType!=='shared';}).length;
  if(used>=capacity&&occupancy.bedType!=='shared'){showToast('الغرفة المستهدفة ممتلئة.','error');return false;}
  var name=(occupancy.person&&occupancy.person.fullName)||'النزيل';
  if(!confirm('نقل '+name+' إلى الغرفة '+(target.roomNumber||'')+' ابتداءً من اليوم '+day+'؟'))return false;
  var arrival=Math.max(Number(day),Number(occupancy.arrivalDay));
  return canonicalAccommodationMutation(integration.moveConferenceAccommodation(current.id,{occupancyId:String(occupancy.occupancyId),expectedRevision:Number(occupancy.revision),roomId:String(target.roomId),arrivalDay:arrival,leaveDay:occupancy.leaveDay==null?null:Number(occupancy.leaveDay),bedType:occupancy.bedType,extraBedPersonType:occupancy.extraBedPersonType||null}),'↔️ تم نقل '+name,formatCanonicalAccommodationAssignmentFailure);
}

if(typeof document!=='undefined'&&document.addEventListener&&typeof window!=='undefined'&&!window.__accommodationDragBound){
  window.__accommodationDragBound=true;
  var accommodationDragId='';
  document.addEventListener('dragstart',function(event){var row=event.target&&event.target.closest&&event.target.closest('.accommodation-compact-person[data-occupancy-id]');if(!row)return;accommodationDragId=row.getAttribute('data-occupancy-id');row.classList.add('is-dragging');if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',accommodationDragId);}});
  document.addEventListener('dragend',function(){accommodationDragId='';document.querySelectorAll('.is-dragging,.is-drop-target').forEach(function(node){node.classList.remove('is-dragging','is-drop-target');});});
  document.addEventListener('dragover',function(event){if(!accommodationDragId)return;var card=event.target.closest&&event.target.closest('.accommodation-room-card[data-room-id]');if(!card)return;event.preventDefault();document.querySelectorAll('.is-drop-target').forEach(function(node){if(node!==card)node.classList.remove('is-drop-target');});card.classList.add('is-drop-target');});
  document.addEventListener('drop',function(event){if(!accommodationDragId)return;var card=event.target.closest&&event.target.closest('.accommodation-room-card[data-room-id]');if(!card)return;event.preventDefault();var id=accommodationDragId;accommodationDragId='';document.querySelectorAll('.is-dragging,.is-drop-target').forEach(function(node){node.classList.remove('is-dragging','is-drop-target');});dropCanonicalAccommodationOccupancyOnRoom(id,card.getAttribute('data-room-id'));});
}

function moveCanonicalAccommodationWholeRoom(roomId){
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId),integration=window.PlatformIntegration,day=getConferenceOperationalDay(current);
  if(!current||!room||!integration)return false;
  var stays=canonicalAccommodationRoomTopLevelStays(room,day);
  if(!stays.length){showToast('لا يوجد نزلاء في الغرفة لنقلهم.','error');return false;}
  var needed=getCanonicalAccommodationOccupanciesOnDay(room,day).filter(function(item){return item.bedType!=='shared';}).length,targets=[];
  (canonicalAccommodationState().houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(target){
    if(target.isClosed||String(target.roomId)===String(room.roomId))return;
    var capacity=Number(target.baseCapacity||0)+Number(target.extraBedCapacity||0),used=getCanonicalAccommodationOccupanciesOnDay(target,day).filter(function(item){return item.bedType!=='shared';}).length;
    if(capacity-used>=needed)targets.push({house:house,floor:floor,room:target,free:capacity-used});
  });});});
  if(!targets.length){showToast('لا توجد غرفة أخرى مفتوحة بها أماكن تكفي نزلاء هذه الغرفة.','error');return false;}
  openSearchableSelectDialog('نقل نزلاء الغرفة '+(room.roomNumber||'')+' إلى',targets.map(function(entry){return {label:entry.house.name+' / '+entry.floor.name+' / غرفة '+entry.room.roomNumber+' (متاح '+entry.free+')',searchText:entry.house.name+' '+entry.floor.name+' '+entry.room.roomNumber,data:entry.room};}),function(target){
    if(!target)return;
    if(!confirm('نقل '+stays.length+' من نزلاء الغرفة '+(room.roomNumber||'')+' إلى الغرفة '+(target.roomNumber||'')+' ابتداءً من اليوم '+day+'؟'))return;
    // One atomic request: every stay moves to the target room, or none does.
    var moves=stays.map(function(occupancy){
      var arrival=Math.max(Number(day),Number(occupancy.arrivalDay));
      return {operation:'move',sourceRoomId:String(room.roomId),targetRoomId:String(target.roomId),roomId:String(target.roomId),occupancyId:String(occupancy.occupancyId),expectedRevision:Number(occupancy.revision),arrivalDay:arrival,leaveDay:occupancy.leaveDay==null?null:Number(occupancy.leaveDay),bedType:occupancy.bedType,extraBedPersonType:occupancy.extraBedPersonType||null};
    });
    return canonicalAccommodationMutation(integration.saveConferenceFamilyAccommodationDraft(current.id,{operationId:crypto.randomUUID(),roomDraft:null,guardian:null,children:[],stays:moves}),'↔️ تم نقل نزلاء الغرفة',formatCanonicalAccommodationAssignmentFailure);
  });
  return true;
}

function addCanonicalAccommodationRoomExtraBed(roomId,delta){
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId);
  delta=delta===-1?-1:1;
  if(!current||!room||room.isClosed)return false;
  if(delta<0){
    var extraNow=Number(room.extraBedCapacity||0),day=getConferenceOperationalDay(current);
    if(extraNow<=0){showToast('لا يوجد سرير إضافي لحذفه.','error');return false;}
    var extraUsed=(room.occupancies||[]).filter(function(item){return item.bedType==='extra'&&item.extraBedSource==='manual'&&(item.leaveDay==null||Number(item.leaveDay)>day);}).length;
    if(extraUsed>=extraNow){showToast('كل الأسرّة الإضافية مستخدمة. انقل النزيل أو سجّل مغادرته أولًا.','error');return false;}
  }
  if(!confirm((delta<0?'حذف سرير إضافي من الغرفة ':'إضافة سرير إضافي للغرفة ')+(room.roomNumber||'')+'؟'))return false;
  var integration=window.PlatformIntegration;
  if(!integration||typeof integration.saveConferenceFamilyAccommodationDraft!=='function'){showToast('مسار حفظ الغرفة غير متاح.','error');return false;}
  var structure={roomNumber:String(room.roomNumber||''),baseCapacity:Number(room.baseCapacity||0),extraBedCapacity:Number(room.extraBedCapacity||0)+delta,notes:String(room.notes||''),isClosed:room.isClosed===true,closedDay:room.closedDay==null?null:Number(room.closedDay),position:room.position==null?null:Number(room.position)};
  var draft={operationId:crypto.randomUUID(),roomDraft:{roomId:String(room.roomId),expectedRevision:Number(room.revision),expectedAssignmentRevision:Number(room.roomAssignmentRevision||0),structure:structure},guardian:null,children:[],stays:[]};
  return canonicalAccommodationMutation(integration.saveConferenceFamilyAccommodationDraft(current.id,draft),delta<0?'✅ تم حذف السرير الإضافي':'✅ تمت إضافة سرير إضافي',formatCanonicalAccommodationAssignmentFailure);
}

function departCanonicalAccommodationFromRoomEditor(occupancyId){
  var draft=canonicalAccommodationRoomEditorDraft,id=String(occupancyId),stay=draft&&draft.stays&&draft.stays[id];
  var input=ge('canonicalRoomStayLeave_'+id),row=document.querySelector('#roomModal [data-canonical-stay="'+id+'"]');
  if(!draft||!stay||stay.removed||!input||!row)return false;
  var day=Number(draft.operationalDay||getConferenceOperationalDay(getCurrentConference())),departing=row.classList.contains('is-departing');
  if(departing){
    input.value=stay.leaveDay==null?'':String(stay.leaveDay);
    row.classList.remove('is-departing');
  }else{
    if(Number(stay.arrivalDay)>=day){showToast('لا يمكن تسجيل مغادرة في يوم الوصول نفسه أو قبله. استخدم الإزالة بدلًا منها.','error');return false;}
    input.value=String(day);
    row.classList.add('is-departing');
  }
  var chip=row.querySelector('.canonical-room-stay-chip'),button=row.querySelector('.canonical-room-action-depart');
  var leave=String(input.value||'').trim();
  if(chip)chip.textContent='يوم '+Number(stay.arrivalDay)+(leave?' → '+leave:'');
  if(button){var label=row.classList.contains('is-departing')?'تراجع عن المغادرة':'تسجيل مغادرة النزيل';button.title=label;button.setAttribute('aria-label',label);}
  showToast(row.classList.contains('is-departing')?'تم تجهيز المغادرة. اضغط حفظ لتنفيذها.':'تم التراجع عن المغادرة.');
  return true;
}

// ---- Room air conditioning: switched on and off by hand, per room, per conference ----
function canonicalRoomAcPeriods(room){return Array.isArray(room&&room.acPeriods)?room.acPeriods:[];}
function canonicalRoomAcOpenPeriod(room){return canonicalRoomAcPeriods(room).filter(function(period){return period.endDay==null;})[0]||null;}
function canonicalRoomAcActiveOnDay(room,day){return canonicalRoomAcPeriods(room).some(function(period){return Number(period.startDay)<=day&&(period.endDay==null||Number(period.endDay)>=day);});}
function canonicalRoomAcPeriodText(period){return 'من يوم '+period.startDay+(period.endDay==null?' · مفتوحة لحد نهاية المؤتمر':' إلى يوم '+period.endDay);}
function canonicalRoomAcValidatePeriods(periods){
  var days=getDays(),sorted=periods.slice().sort(function(a,b){return a.startDay-b.startDay;}),previousEnd=0,open=false;
  for(var i=0;i<sorted.length;i++){
    var period=sorted[i];
    if(!Number.isInteger(period.startDay)||period.startDay<1||period.startDay>days)return 'يوم البداية لازم يكون بين 1 و'+days+'.';
    if(period.endDay!=null&&(!Number.isInteger(period.endDay)||period.endDay<period.startDay||period.endDay>days))return 'يوم النهاية لازم يكون بين يوم البداية و'+days+'.';
    if(open||period.startDay<=previousEnd)return 'الفترات لازم متتداخلش، وفترة واحدة بس تبقى مفتوحة وتكون آخر فترة.';
    if(period.endDay==null)open=true;else previousEnd=period.endDay;
  }
  return '';
}
function saveCanonicalAccommodationRoomAcPeriods(roomId,periods,message){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId),integration=window.PlatformIntegration;
  if(!current||!room||!integration||typeof integration.setConferenceAccommodationRoomAirConditioning!=='function'){showToast('مسار حفظ التكييف غير متاح.','error');return false;}
  var problem=canonicalRoomAcValidatePeriods(periods);
  if(problem){showToast(problem,'error');return false;}
  return canonicalAccommodationMutation(integration.setConferenceAccommodationRoomAirConditioning(current.id,room.roomId,room.roomAssignmentRevision,periods),message||'❄️ تم تحديث التكييف',formatCanonicalAccommodationAssignmentFailure);
}
function canonicalRoomAcDayOptions(from,to,selected,emptyLabel){var out=emptyLabel?'<option value="">'+esc(emptyLabel)+'</option>':'',d;for(d=Number(from);d<=Number(to);d++)out+='<option value="'+d+'"'+(String(d)===String(selected)?' selected':'')+'>يوم '+d+'</option>';return out;}
function closeCanonicalAccommodationRoomAc(){var modal=ge('roomAcModal');if(modal)modal.style.display='none';}
function openCanonicalAccommodationRoomAc(roomId){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId);
  if(!current||!room)return false;
  var modal=ge('roomAcModal');
  if(!modal){
    modal=document.createElement('div');modal.id='roomAcModal';modal.className='overlay app-modal';modal.style.display='none';
    modal.addEventListener('click',function(event){if(event.target===modal)closeCanonicalAccommodationRoomAc();});
    document.body.appendChild(modal);
  }
  var day=getConferenceOperationalDay(current),days=getDays(),open=canonicalRoomAcOpenPeriod(room),html;
  if(open){
    var stopDay=Math.max(Number(open.startDay),Math.min(day,days));
    html='<div class="modal room-ac-popover" role="dialog" aria-label="تكييف الغرفة"><div class="mhead"><strong>❄️ تكييف غرفة '+esc(room.roomNumber)+'</strong></div><div class="mbody"><p>التكييف شغال '+esc(canonicalRoomAcPeriodText(open))+'.</p><label class="lbl" for="roomAcStopDay">إيقافه من يوم</label><select id="roomAcStopDay">'+canonicalRoomAcDayOptions(open.startDay,days,stopDay,'')+'</select></div><div class="mfoot"><button type="button" class="btn btn-gray" onclick="closeCanonicalAccommodationRoomAc()">إلغاء</button><button type="button" class="btn btn-blue" onclick="confirmCanonicalAccommodationRoomAc(\''+esc(room.roomId)+'\',\'stop\')">إيقاف التكييف</button></div></div>';
  }else{
    html='<div class="modal room-ac-popover" role="dialog" aria-label="تكييف الغرفة"><div class="mhead"><strong>❄️ تشغيل تكييف غرفة '+esc(room.roomNumber)+'</strong></div><div class="mbody"><label class="lbl" for="roomAcStartDay">يبدأ من يوم</label><select id="roomAcStartDay">'+canonicalRoomAcDayOptions(1,days,Math.min(day,days),'')+'</select><label class="lbl" for="roomAcEndDay">ينتهي في يوم (اختياري)</label><select id="roomAcEndDay">'+canonicalRoomAcDayOptions(1,days,'','مفتوحة')+'</select><small class="person-meta">لو سبتها فاضية بيفضل شغال لحد نهاية المؤتمر، وتقدر تحدد النهاية في أي وقت.</small></div><div class="mfoot"><button type="button" class="btn btn-gray" onclick="closeCanonicalAccommodationRoomAc()">إلغاء</button><button type="button" class="btn btn-blue" onclick="confirmCanonicalAccommodationRoomAc(\''+esc(room.roomId)+'\',\'start\')">تشغيل التكييف</button></div></div>';
  }
  modal.innerHTML=html;modal.style.display='flex';
  var field=ge(open?'roomAcStopDay':'roomAcStartDay');if(field&&field.focus&&window.innerWidth>=640)field.focus();
  return true;
}
function confirmCanonicalAccommodationRoomAc(roomId,mode){
  var room=findCanonicalAccommodationEntity('room',roomId);
  if(!room)return false;
  var periods=canonicalRoomAcPeriods(room).map(function(period){return {startDay:Number(period.startDay),endDay:period.endDay==null?null:Number(period.endDay)};});
  if(mode==='stop'){
    var stopDay=parseInt(ge('roomAcStopDay').value,10);
    periods.forEach(function(period){if(period.endDay==null)period.endDay=stopDay;});
  }else{
    var startDay=parseInt(ge('roomAcStartDay').value,10),endRaw=String(ge('roomAcEndDay').value||'').trim();
    periods.push({startDay:startDay,endDay:endRaw===''?null:parseInt(endRaw,10)});
  }
  var result=saveCanonicalAccommodationRoomAcPeriods(roomId,periods,mode==='stop'?'❄️ تم إيقاف التكييف':'❄️ تم تشغيل التكييف');
  if(result)closeCanonicalAccommodationRoomAc();
  return result;
}
function canonicalRoomAcRowHtml(period,canManage){
  if(!canManage)return '<div class="room-ac-row">'+esc(canonicalRoomAcPeriodText(period))+'</div>';
  return '<div class="room-ac-row" data-ac-row><span>من يوم</span><input type="number" inputmode="numeric" min="1" data-ac-start value="'+(period.startDay==null?'':period.startDay)+'"><span>إلى يوم</span><input type="number" inputmode="numeric" min="1" data-ac-end placeholder="مفتوحة" value="'+(period.endDay==null?'':period.endDay)+'"><button type="button" class="ui-icon-button" aria-label="حذف الفترة" onclick="this.closest(\'[data-ac-row]\').remove()">'+accommodationIcon('close')+'</button></div>';
}
function renderCanonicalAccommodationRoomAcSection(room,canManage){
  var host=ge('roomModalAcSection');
  if(!host)return false;
  host.hidden=room.hasAirConditioning===false;
  if(host.hidden){host.innerHTML='';return true;}
  var rows=canonicalRoomAcPeriods(room).map(function(period){return canonicalRoomAcRowHtml(period,canManage);}).join('');
  host.innerHTML='<div class="room-modal-section-title room-modal-section-heading"><strong>❄️ التكييف</strong><span>فترات تشغيل التكييف في الغرفة</span></div><div class="room-ac-list" id="roomAcList">'+(rows||'<span class="person-meta">التكييف مش مشغّل.</span>')+'</div>'+(canManage?'<div class="room-ac-actions"><button type="button" class="btn btn-gray btn-sm" onclick="addCanonicalAccommodationRoomAcRow()">+ فترة</button><button type="button" class="btn btn-blue btn-sm" onclick="saveCanonicalAccommodationRoomAcFromDialog(\''+esc(room.roomId)+'\')">حفظ التكييف</button></div>':'');
  return true;
}
function addCanonicalAccommodationRoomAcRow(){
  var list=ge('roomAcList');if(!list)return false;
  var empty=list.querySelector('.person-meta');if(empty)empty.remove();
  list.insertAdjacentHTML('beforeend',canonicalRoomAcRowHtml({startDay:null,endDay:null},true));
  return true;
}
function saveCanonicalAccommodationRoomAcFromDialog(roomId){
  var rows=Array.prototype.slice.call(document.querySelectorAll('#roomAcList [data-ac-row]'));
  var periods=rows.map(function(row){
    var start=parseInt(row.querySelector('[data-ac-start]').value,10),endRaw=String(row.querySelector('[data-ac-end]').value||'').trim();
    return {startDay:start,endDay:endRaw===''?null:parseInt(endRaw,10)};
  });
  return saveCanonicalAccommodationRoomAcPeriods(roomId,periods,'❄️ تم حفظ التكييف');
}

function setCanonicalAccommodationRoomClosed(roomId,closed){
  if(!currentConferenceSectionCapability('accommodationManage')){showToast('ليس لديك صلاحية إدارة التسكين.','error');return false;}
  var current=getCurrentConference(),room=findCanonicalAccommodationEntity('room',roomId);
  if(!current||!room||room.isClosed===closed)return false;
  if(closed){
    var closeDay=getConferenceOperationalDay(current),blocking=(room.occupancies||[]).filter(function(item){return (!item.participationStatus||item.participationStatus==='active')&&(Number(item.arrivalDay)>=closeDay||item.leaveDay==null||Number(item.leaveDay)>closeDay);});
    if(blocking.length){showToast('لا يمكن إغلاق الغرفة وبها '+blocking.length+' نزيل إقامتهم مستمرة. سجّل مغادرتهم أو انقلهم أولًا.','error');return false;}
  }
  if(!confirm(closed?'إغلاق الغرفة؟':'فتح الغرفة؟'))return false;
  var integration=window.PlatformIntegration,structure={roomNumber:String(room.roomNumber||''),baseCapacity:Number(room.baseCapacity||0),extraBedCapacity:Number(room.extraBedCapacity||0),notes:String(room.notes||''),isClosed:closed,closedDay:closed?getConferenceOperationalDay(current):null,position:Number(room.position||0)};
  if(!integration||typeof integration.saveConferenceFamilyAccommodationDraft!=='function'){showToast('مسار حفظ الغرفة غير متاح.','error');return false;}
  var draft={operationId:crypto.randomUUID(),roomDraft:{roomId:String(room.roomId),expectedRevision:Number(room.revision),expectedAssignmentRevision:Number(room.roomAssignmentRevision||0),structure:structure},guardian:null,children:[],stays:[]};
  return canonicalAccommodationMutation(integration.saveConferenceFamilyAccommodationDraft(current.id,draft),closed?'✅ تم إغلاق الغرفة':'✅ تم فتح الغرفة',formatCanonicalAccommodationAssignmentFailure);
}

var canonicalAccommodationRoomAddState={filter:'unhoused',query:'',expanded:false};

function refreshCanonicalAccommodationRoomSlotRows(){
  var draft=canonicalAccommodationRoomEditorDraft;
  if(!draft||!draft.slots)return false;
  Object.keys(draft.slots).forEach(function(key){
    var slot=draft.slots[key],row=document.querySelector('#roomModal [data-canonical-slot="'+key+'"]');
    if(row)row.classList.toggle('is-selected',!!(slot.selectedParticipationId||slot.guardianDraftId));
  });
  return true;
}

function canonicalAccommodationRoomFreeSlotKeys(){
  var draft=canonicalAccommodationRoomEditorDraft;
  if(!draft||!draft.slots)return [];
  return Object.keys(draft.slots).filter(function(key){var slot=draft.slots[key];return !slot.selectedParticipationId&&!slot.guardianDraftId;}).sort(function(a,b){var aExtra=a.indexOf('extra')===0?1:0,bExtra=b.indexOf('extra')===0?1:0;return aExtra-bExtra||Number(a.split('_')[1])-Number(b.split('_')[1]);});
}

// Who is already in the room (saved or staged): used to suggest people who fit (same family, village, church, age group).
function canonicalAccommodationRoomSuggestionContext(){
  var draft=canonicalAccommodationRoomEditorDraft,context={families:{},places:{},churches:{},ageGroups:{},count:0};
  if(!draft)return context;
  var ids={};
  Object.keys(draft.stays||{}).forEach(function(key){var occupancy=findCanonicalAccommodationEntity('occupancy',key);if(occupancy&&occupancy.participationId)ids[String(occupancy.participationId)]=true;});
  Object.keys(draft.slots||{}).forEach(function(key){var selected=draft.slots[key].selectedParticipationId;if(selected)ids[String(selected)]=true;});
  Object.keys(ids).forEach(function(id){
    var item=(draft.participations||[]).find(function(candidate){return String(candidate.participationId)===id;});
    if(!item)return;
    var person=item.person||{};context.count++;
    context.families[canonicalAccommodationFamilyGroupKey(item)]=true;
    if(person.cityOrVillage)context.places[canonicalAccommodationPlaceKey(person.cityOrVillage)]=true;
    if(person.church)context.churches[canonicalAccommodationPlaceKey(person.church)]=true;
    context.ageGroups[canonicalAccommodationAgeGroup(person)]=true;
  });
  return context;
}
function canonicalAccommodationRoomSuggestion(item,context){
  var person=item.person||{},reasons=[],score=0;
  if(context.families[canonicalAccommodationFamilyGroupKey(item)]){score+=100;reasons.push('من أسرة نزيل بالغرفة');}
  if(person.cityOrVillage&&context.places[canonicalAccommodationPlaceKey(person.cityOrVillage)]){score+=30;reasons.push('نفس القرية');}
  if(person.church&&context.churches[canonicalAccommodationPlaceKey(person.church)]){score+=30;reasons.push('نفس الكنيسة');}
  if(context.ageGroups[canonicalAccommodationAgeGroup(person)])score+=10;
  return {score:score,reasons:reasons};
}

function canonicalAccommodationRoomAddPool(){
  var draft=canonicalAccommodationRoomEditorDraft;
  if(!draft)return {all:[],unhoused:{},church:{},context:canonicalAccommodationRoomSuggestionContext()};
  var day=Number(draft.operationalDay||1),available=getCanonicalAccommodationAvailableParticipations(draft.participations,canonicalAccommodationState(),day,null),unhoused={};
  available.forEach(function(item){unhoused[String(item.participationId)]=true;});
  var churches={};
  Object.keys(draft.stays||{}).forEach(function(key){var stay=draft.stays[key];var occupancy=findCanonicalAccommodationEntity('occupancy',key);var church=occupancy&&occupancy.person&&String(occupancy.person.church||'').trim();if(church)churches[church]=true;});
  var reserved={};
  Object.keys(draft.slots||{}).forEach(function(key){var selected=draft.slots[key].selectedParticipationId;if(selected)reserved[String(selected)]=true;});
  return {all:(draft.participations||[]).filter(function(item){return !reserved[String(item.participationId)];}),unhoused:unhoused,church:churches,context:canonicalAccommodationRoomSuggestionContext()};
}

function canonicalAccommodationRoomAddMatches(item,filter,pool){
  var person=item.person||{},gender=String(person.gender||'').trim().toLowerCase();
  var isMale=['male','ذكر','m'].indexOf(gender)>=0,isFemale=['female','أنثى','انثى','f'].indexOf(gender)>=0;
  if(filter==='unhoused')return !!pool.unhoused[String(item.participationId)];
  if(filter==='male')return isMale;
  if(filter==='female')return isFemale;
  if(filter==='children')return !!item.guardianParticipationId;
  if(filter==='under5'){var years=canonicalAccommodationPersonAgeYears(person);return !!item.guardianParticipationId&&years!==null&&years<5;}
  if(filter==='church')return !!pool.church[String(person.church||'').trim()];
  if(filter==='families')return !item.guardianParticipationId&&!!pool.unhoused[String(item.participationId)]&&canonicalAccommodationUnhousedFamilyAdults(item,pool).length>0;
  if(filter==='suggested')return canonicalAccommodationRoomSuggestion(item,pool.context).score>=30;
  if(filter==='place')return !!person.cityOrVillage&&!!pool.context.places[canonicalAccommodationPlaceKey(person.cityOrVillage)];
  if(filter==='over_limit')return canonicalAccommodationParticipationOverLimit(item);
  return true;
}

function renderCanonicalAccommodationRoomAddPanel(){
  var host=ge('roomAddPanel'),draft=canonicalAccommodationRoomEditorDraft;
  if(!host||!draft)return false;
  var state=canonicalAccommodationRoomAddState,pool=canonicalAccommodationRoomAddPool(),free=canonicalAccommodationRoomFreeSlotKeys().length;
  var filters=[['unhoused','غير مسكّنين'],['all','الكل'],['male','ذكور'],['female','إناث'],['children','أطفال'],['under5','أقل من 5 سنين'],['church','نفس الكنيسة']];
  if(pool.context.count)filters.splice(1,0,['suggested','مقترح'],['place','نفس القرية']);
  else filters.splice(1,0,['families','أسر كاملة']);
  if(pool.all.some(function(item){return canonicalAccommodationParticipationOverLimit(item);}))filters.splice(6,0,['over_limit','بعد الحد']);
  var query=normalizePersonKey(state.query||'');
  var advanced=canonicalAccommodationRoomCandidateFilterState('');
  // A place filter lists everyone from that place (housed people too, with their room) so nobody disappears.
  var showAllForPlace=(advanced.cities||[]).length>0,housedRooms=showAllForPlace?canonicalAccommodationHousedRoomNumbers():{};
  var base=pool.all.filter(function(item){return showAllForPlace||!!pool.unhoused[String(item.participationId)];});
  var list=base.filter(function(item){
    if(!(showAllForPlace&&state.filter==='unhoused')&&!canonicalAccommodationRoomAddMatches(item,state.filter,pool))return false;
    if(!canonicalAccommodationParticipationMatchesFilters(item,advanced,draft.participations))return false;
    if(!query)return true;
    var person=item.person||{};
    return normalizePersonKey([person.fullName,person.phone,person.church].join(' ')).indexOf(query)>=0;
  });
  if(pool.context.count){
    // Suggestions first: family of someone already in the room, then same village / church / age group.
    var scored=list.map(function(item,index){return {item:item,index:index,score:canonicalAccommodationRoomSuggestion(item,pool.context).score};});
    scored.sort(function(a,b){return b.score-a.score||a.index-b.index;});
    list=scored.map(function(entry){return entry.item;});
  }else{
    // Empty room: whole unhoused families first, then people grouped by village so neighbours are housed together.
    var grouped=list.map(function(item,index){
      var person=item.person||{};
      return {item:item,index:index,mates:(!item.guardianParticipationId&&pool.unhoused[String(item.participationId)])?canonicalAccommodationUnhousedFamilyAdults(item,pool).length>0:false,place:canonicalAccommodationPlaceKey(person.cityOrVillage),family:String(canonicalAccommodationFamilyGroupKey(item))};
    });
    grouped.sort(function(a,b){return (b.mates-a.mates)||a.place.localeCompare(b.place,'ar')||a.family.localeCompare(b.family)||a.index-b.index;});
    list=grouped.map(function(entry){return entry.item;});
  }
  var shown=state.expanded?list:list.slice(0,3);
  var h='<div class="room-add-head"><strong>إضافة نزيل</strong><span class="ui-pill">متاح '+free+'</span><span id="roomAddFilterSlot" class="room-add-filter-slot"></span></div>';
  h+='<label class="room-add-search"><span aria-hidden="true">'+accommodationIcon('search')+'</span><input type="search" id="roomAddSearch" value="'+esc(state.query)+'" placeholder="ابحث بالاسم أو الهاتف أو الكنيسة..." autocomplete="off" oninput="updateCanonicalAccommodationRoomAddSearch(this.value)"></label>';
  h+='<div class="room-add-chips">'+filters.map(function(item){var count=base.filter(function(candidate){return (showAllForPlace&&item[0]==='unhoused')||canonicalAccommodationRoomAddMatches(candidate,item[0],pool);}).length;return '<button type="button" class="ui-chip'+(state.filter===item[0]?' is-active':'')+'" onclick="setCanonicalAccommodationRoomAddFilter(\''+item[0]+'\')">'+item[1]+'<i>'+count+'</i></button>';}).join('')+'</div>';
  h+='<div class="room-add-list">'+(shown.length?shown.map(function(item){
    var person=item.person||{},housed=!pool.unhoused[String(item.participationId)],isChild=!!item.guardianParticipationId;
    var suggestion=pool.context.count?canonicalAccommodationRoomSuggestion(item,pool.context):{reasons:[]};
    var familyMates=(!housed&&!isChild)?canonicalAccommodationUnhousedFamilyAdults(item,pool).length:0;
    return '<div class="room-add-row"><span class="guest-avatar">'+esc(String(person.fullName||'?').trim().charAt(0))+'</span><div class="guest-slot-person"><strong>'+esc(person.fullName||'نزيل بدون اسم')+'</strong><small>'+esc([canonicalAccommodationPersonAgeText(person),person.church].concat(suggestion.reasons).filter(Boolean).join(' · '))+'</small></div>'+(canonicalAccommodationParticipationOverLimit(item)?'<span class="accommodation-intake-mark">بعد الحد</span>':'')+(isChild?'<span class="accommodation-person-type">'+accommodationIcon('child')+'طفل</span>':'')+'<span class="room-add-tag '+(housed?'is-housed':'is-unhoused')+'">'+(housed?'مسكّن'+(housedRooms[String(item.participationId)]?' · غرفة '+esc(housedRooms[String(item.participationId)]):''):'غير مسكّن')+'</span><button type="button" class="btn btn-blue room-add-button" '+(housed?'disabled':'onclick="'+(isChild?'openCanonicalAccommodationRoomChildFamilyDialog':'addCanonicalAccommodationGuestToRoom')+'(\''+esc(item.participationId)+'\')"')+'>إضافة</button>'+(familyMates?'<button type="button" class="btn btn-gray room-add-button" onclick="addCanonicalAccommodationFamilyToRoom(\''+esc(item.participationId)+'\')">الأسرة ('+(familyMates+1)+')</button>':'')+'</div>';
  }).join(''):'<div class="ui-state modal-empty-state">لا توجد نتائج</div>')+'</div>';
  if(!state.expanded&&list.length>3)h+='<button type="button" class="room-add-more" onclick="expandCanonicalAccommodationRoomAddList()">عرض '+(list.length-3)+' أسماء أخرى ⌄</button>';
  h+='<div class="room-add-extra"><button type="button" class="btn btn-gray btn-sm" onclick="addCanonicalAccommodationNewPersonToRoom()">'+accommodationIcon('plus')+' شخص جديد</button></div>';
  var filterAnchor=document.querySelector('#roomModal .canonical-room-filter-anchor');
  if(filterAnchor)filterAnchor.remove();
  var focused=document.activeElement&&document.activeElement.id==='roomAddSearch',selection=focused?document.activeElement.selectionStart:null;
  host.innerHTML=h;
  var filterSlot=ge('roomAddFilterSlot');
  if(filterSlot&&filterAnchor)filterSlot.appendChild(filterAnchor);
  if(focused){var input=ge('roomAddSearch');if(input){input.focus();if(selection!==null)input.setSelectionRange(selection,selection);}}
  return true;
}

function updateCanonicalAccommodationRoomAddSearch(value){canonicalAccommodationRoomAddState.query=String(value||'');canonicalAccommodationRoomAddState.expanded=false;return renderCanonicalAccommodationRoomAddPanel();}
function setCanonicalAccommodationRoomAddFilter(filter){canonicalAccommodationRoomAddState.filter=String(filter||'unhoused');canonicalAccommodationRoomAddState.expanded=false;return renderCanonicalAccommodationRoomAddPanel();}
function expandCanonicalAccommodationRoomAddList(){canonicalAccommodationRoomAddState.expanded=true;return renderCanonicalAccommodationRoomAddPanel();}

function addCanonicalAccommodationGuestToRoom(participationId){
  var draft=canonicalAccommodationRoomEditorDraft;
  if(!draft)return false;
  var slotKey=canonicalAccommodationRoomFreeSlotKeys()[0];
  if(!slotKey){showToast('لا توجد أماكن متاحة في الغرفة. زوّد الأسرّة الإضافية من بيانات وإعدادات الغرفة.','error');return false;}
  var item=(draft.participations||[]).find(function(candidate){return String(candidate.participationId)===String(participationId);});
  if(!item)return false;
  var slot=draft.slots[slotKey];
  slot.available=[item];
  var selected=selectCanonicalAccommodationRoomSlotParticipation(slotKey,participationId);
  renderCanonicalAccommodationRoomAddPanel();
  return selected;
}

function canonicalAccommodationUnhousedFamilyAdults(item,pool){
  var key=canonicalAccommodationFamilyGroupKey(item);
  return (pool.all||[]).filter(function(candidate){
    return candidate.status==='active'&&!candidate.guardianParticipationId&&String(candidate.participationId)!==String(item.participationId)&&canonicalAccommodationFamilyGroupKey(candidate)===key&&!!pool.unhoused[String(candidate.participationId)];
  });
}

// Stages an adult together with the other unhoused adults of the same family, as many as the room has free places.
// Children are added afterwards from their own rows, because each child needs a bed decision.
function addCanonicalAccommodationFamilyToRoom(participationId){
  var draft=canonicalAccommodationRoomEditorDraft;
  if(!draft)return false;
  var pool=canonicalAccommodationRoomAddPool(),item=(draft.participations||[]).find(function(candidate){return String(candidate.participationId)===String(participationId);});
  if(!item||!pool.unhoused[String(item.participationId)])return false;
  var members=[item].concat(canonicalAccommodationUnhousedFamilyAdults(item,pool)),free=canonicalAccommodationRoomFreeSlotKeys().length;
  if(members.length>free)showToast('الغرفة تسع '+free+' فقط. أُضيف أول '+free+' من الأسرة.','error');
  var added=0;
  members.slice(0,free).forEach(function(member){if(addCanonicalAccommodationGuestToRoom(member.participationId))added++;});
  if(added)showToast('أُضيف '+added+' من الأسرة للغرفة. أضف الأطفال من صفوفهم.');
  return added>0;
}

function addCanonicalAccommodationNewPersonToRoom(){
  var slotKey=canonicalAccommodationRoomFreeSlotKeys()[0];
  if(!slotKey){showToast('لا توجد أماكن متاحة في الغرفة. زوّد الأسرّة الإضافية من بيانات وإعدادات الغرفة.','error');return false;}
  return openCanonicalAccommodationRoomSlotPersonDialog(slotKey);
}

function clearCanonicalAccommodationRoomSlot(slotKey){
  var slot=getCanonicalAccommodationRoomSlotDraft(slotKey);
  if(!slot)return false;
  slot.selectedParticipationId=null;slot.guardianDraftId=null;slot.selectedLabel='';
  var search=ge('canonicalRoomSlotSearch_'+slotKey),hidden=ge('canonicalRoomSlotParticipation_'+slotKey);
  if(search)search.value='';
  if(hidden)hidden.value='';
  renderCanonicalAccommodationRoomSlotGuardianActions(slotKey);
  renderCanonicalAccommodationRoomAddPanel();
  return true;
}

function renderCanonicalAccommodationRoomDialogChrome(room,location,occupancies,keyHolder,canManage){
  var bedOccupancies=occupancies.filter(function(item){return item.bedType!=='shared';}),capacity=Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0);
  var state=room.isClosed?['closed','مغلقة']:bedOccupancies.length>capacity?['over','تجاوز السعة']:bedOccupancies.length>=capacity&&capacity>0?['full','مكتملة']:occupancies.length?['partial','مشغولة جزئيًا']:['empty','فارغة'];
  var modal=ge('roomModal');
  ['full','partial','empty','closed','over'].forEach(function(name){modal.classList.remove('room-dialog-'+name);});
  modal.classList.add('room-dialog-'+state[0]);
  ge('rmNumber').textContent=room.roomNumber||'';
  ge('rmTitle').textContent='غرفة '+room.roomNumber+(location?' · '+location.house.name+' · '+location.floor.name:'');
  ge('rmContext').textContent='';
  ge('rmStatusPill').textContent=state[1];
  ge('rmGuestsPill').textContent=occupancies.length+' نزلاء';
  var adults=occupancies.filter(function(item){return !isCanonicalAccommodationChild(item);});
  var h='<div class="room-key-head"><span class="room-key-icon">'+accommodationIcon('key')+'</span><div><strong>المفتاح</strong><small class="'+(keyHolder?'is-delivered':'')+'">'+(keyHolder?'مُسلَّم':'لم يُسلَّم بعد')+'</small></div></div>';
  if(!adults.length)h+='<p class="room-key-hint">أضف نزيلًا بالغًا أولًا ثم اختر مستلم المفتاح.</p>';
  else{
    h+='<p class="room-key-hint">اختر مين استلم المفتاح فعليًا من نزلاء الغرفة:</p><div class="room-key-options" role="radiogroup">';
    adults.forEach(function(item){var person=item.person||{};h+='<label class="room-key-option"><input type="radio" name="roomKeyHolder" value="'+esc(item.occupancyId)+'"'+(keyHolder&&String(keyHolder.occupancyId)===String(item.occupancyId)?' checked':'')+(canManage?'':' disabled')+'><span><strong>'+esc(person.fullName||'نزيل بدون اسم')+'</strong><small>'+(canonicalAccommodationPersonAgeText(person)?esc(canonicalAccommodationPersonAgeText(person))+' · ':'')+(item.arrivedAt?'وصل':'لم يصل')+'</small></span></label>';});
    h+='</div>';
    if(canManage)h+='<button type="button" class="btn btn-blue room-key-confirm" onclick="confirmCanonicalAccommodationRoomKeyFromDialog(\''+esc(room.roomId)+'\')">تأكيد التسليم</button>'+(keyHolder?'<button type="button" class="room-key-clear" onclick="setCanonicalAccommodationRoomKey(\''+esc(room.roomId)+'\',null)">إلغاء تسجيل التسليم</button>':'');
  }
  ge('roomModalKeyCard').innerHTML=h;
}

function markCanonicalAccommodationRoomKeyHolderRows(keyHolder){
  document.querySelectorAll('#roomModal .canonical-room-guest .canonical-room-key-mark').forEach(function(node){node.remove();});
  if(!keyHolder)return false;
  var row=document.querySelector('#roomModal [data-canonical-stay="'+String(keyHolder.occupancyId)+'"] .canonical-room-person-head>.canonical-room-stay-chip');
  if(row)row.insertAdjacentHTML('beforebegin','<span class="guest-key canonical-room-key-mark" title="استلم المفتاح">'+accommodationIcon('key')+'</span>');
  return true;
}

function confirmCanonicalAccommodationRoomKeyFromDialog(roomId){
  var selected=document.querySelector('#roomModalKeyCard input[name="roomKeyHolder"]:checked');
  if(!selected){showToast('اختر مستلم المفتاح أولًا.','error');return false;}
  return setCanonicalAccommodationRoomKey(roomId,selected.value);
}

function openCanonicalAccommodationRoomDetails(roomId){
  var room=findCanonicalAccommodationEntity('room',roomId),current=getCurrentConference();
  if(!room||!current)return false;
  if(isAccommodationViewOnly(current)){showToast('أنت تعرض يومًا آخر للعرض فقط. ارجع لليوم الحالي لفتح الغرفة.','warning');return false;}
  var location=null;
  (canonicalAccommodationState().houses||[]).some(function(house){return (house.floors||[]).some(function(floor){return (floor.rooms||[]).some(function(item){if(String(item.roomId)!==String(roomId))return false;location={house:house,floor:floor};return true;});});});
  var day=getConferenceOperationalDay(current),occupancies=getCanonicalAccommodationOccupanciesOnDay(room,day),keyHolder=canonicalAccommodationActiveKeyHolder(room,day),canManage=currentConferenceSectionCapability('accommodationManage');
  var otherRoomStays=(room.occupancies||[]).filter(function(item){return !occupancies.some(function(active){return String(active.occupancyId)===String(item.occupancyId);});});
  var occupancyGroups=groupCanonicalAccommodationOccupancies(occupancies);
  var childOccupancies=occupancies.filter(isCanonicalAccommodationChild);
  var automaticExtraOccupancies=occupancies.filter(function(item){return item.bedType==='extra'&&item.extraBedSource==='automatic';});
  var guestOccupancies=occupancies.filter(function(item){return !isCanonicalAccommodationChild(item);});
  canonicalAccommodationRoomDetailsOpen=true;
  var participationState=window.PlatformIntegration&&window.PlatformIntegration.getConferenceParticipationState(current.id),participations=(participationState&&participationState.items||[]).filter(function(item){return item.status==='active';});
  var remoteChildrenByGuardian={};
  (canonicalAccommodationState().houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(candidateRoom){
    if(String(candidateRoom.roomId)===String(room.roomId))return;
    getCanonicalAccommodationOccupanciesOnDay(candidateRoom,day).filter(isCanonicalAccommodationChild).forEach(function(child){
      var guardianId=canonicalAccommodationGuardianParticipationId(child);
      if(!guardianId)return;
      if(!remoteChildrenByGuardian[guardianId])remoteChildrenByGuardian[guardianId]=[];
      remoteChildrenByGuardian[guardianId].push({occupancy:child,roomNumber:candidateRoom.roomNumber});
    });
  });});});
  canonicalAccommodationRoomEditorDraft={conferenceId:String(current.id),roomId:String(room.roomId),revision:Number(room.revision),assignmentRevision:Number(room.roomAssignmentRevision||0),operationId:crypto.randomUUID(),position:Number(room.position||0),operationalDay:day,participations:participations,children:[],slots:{},stays:{},original:{roomNumber:String(room.roomNumber||''),baseCapacity:Number(room.baseCapacity||0),extraBedCapacity:Number(room.extraBedCapacity||0),notes:String(room.notes||''),isClosed:room.isClosed===true,closedDay:room.closedDay==null?null:Number(room.closedDay)}};
  ge('rmTitle').textContent='غرفة '+room.roomNumber;
  ge('roomModal').classList.add('canonical-room-readonly');
  ge('rmContext').textContent=(location?location.house.name+' • '+location.floor.name:'');
  renderCanonicalAccommodationRoomDialogChrome(room,location,occupancies,keyHolder,canManage);
  ge('m_num').value=room.roomNumber||'';
  ge('m_beds').value=Number(room.baseCapacity||0);
  ge('m_extra_beds').value=Number(room.extraBedCapacity||0);
  var manualExtraField=ge('m_extra_beds'),manualExtraLabel=manualExtraField&&manualExtraField.closest('.room-modal-field')&&manualExtraField.closest('.room-modal-field').querySelector('label');
  if(manualExtraLabel)manualExtraLabel.textContent='أسرّة إضافية';
  ge('m_closed').checked=room.isClosed===true;
  ge('m_closed_day').value=room.closedDay==null?'':String(room.closedDay);
  ge('m_notes').value=room.notes||'';
  ['m_num','m_beds','m_extra_beds','m_closed','m_closed_day','m_notes'].forEach(function(id){ge(id).disabled=!canManage;});
  renderCanonicalAccommodationRoomAcSection(room,canManage);
  var bedOccupancies=occupancies.filter(function(item){return item.bedType!=='shared';}),baseOccupancies=bedOccupancies.filter(function(item){return item.bedType!=='extra';}),extraOccupancies=bedOccupancies.filter(function(item){return item.bedType==='extra';}),manualExtraOccupancies=extraOccupancies.filter(function(item){return item.extraBedSource!=='automatic';});var roomCapacity=Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0),roomOccupied=bedOccupancies.length,roomAvailable=Math.max(0,roomCapacity-roomOccupied);if(ge('rmCapacitySummary'))ge('rmCapacitySummary').textContent=String(roomCapacity);if(ge('rmOccupiedSummary'))ge('rmOccupiedSummary').textContent=String(roomOccupied);if(ge('rmAvailableSummary'))ge('rmAvailableSummary').textContent=String(roomAvailable);if(ge('rmKeySummary'))ge('rmKeySummary').textContent=keyHolder?'استلمه '+String(keyHolder.person&&keyHolder.person.fullName||'نزيل'):'لم يُسلّم';
  function registerStay(occupancy,slotNumber){canonicalAccommodationRoomEditorDraft.stays[String(occupancy.occupancyId)]={occupancyId:String(occupancy.occupancyId),participationId:String(occupancy.participationId||''),guardianParticipationId:canonicalAccommodationGuardianParticipationId(occupancy),expectedRevision:Number(occupancy.revision),arrivalDay:Number(occupancy.arrivalDay),leaveDay:occupancy.leaveDay==null?null:Number(occupancy.leaveDay),bedType:occupancy.bedType==='extra'?'extra':occupancy.bedType==='shared'?'shared':'base',slotNumber:Number(slotNumber||1),extraBedPersonType:occupancy.extraBedPersonType||null,extraBedSource:occupancy.extraBedSource||null,isChild:isCanonicalAccommodationChild(occupancy),personName:occupancy.person&&occupancy.person.fullName||'',replacementParticipationId:null,replacementLabel:''};}
  function renderExisting(occupancy,label,child,unlinked){var slotNumber=Number(String(label||'').match(/\d+$/)&&String(label||'').match(/\d+$/)[0]||1);registerStay(occupancy,slotNumber);var row=occupancyGroups.rows.find(function(item){return item.occupancy===occupancy;});var hasLinkedChildren=!!(row&&row.children&&row.children.length);canonicalAccommodationRoomEditorDraft.stays[String(occupancy.occupancyId)].hasLinkedChildren=hasLinkedChildren;return renderCanonicalAccommodationDetailOccupant(occupancy,keyHolder,canManage,child,unlinked,label,hasLinkedChildren);}
  function renderGuardian(occupancy,label){
    var guardianId=String(occupancy.participationId||''),guardianName=occupancy.person&&occupancy.person.fullName||'ولي الأمر';
    var localChildren=(occupancyGroups.rows.find(function(row){return row.occupancy===occupancy;})||{children:[]}).children.map(function(child){return renderExisting(child,null,true,false);}).join('');
    var remoteChildren=(remoteChildrenByGuardian[guardianId]||[]).map(function(item){var child=item.occupancy,person=child.person||{};return '<div class="guest-person-row canonical-room-guest canonical-room-child canonical-room-child-remote"><div class="guest-slot-person"><strong>↳ '+esc(person.fullName||'نزيل بدون اسم')+'</strong><div class="person-meta">ولي الأمر: '+esc(guardianName)+' • الغرفة الفعلية: '+esc(item.roomNumber||'')+' • '+canonicalAccommodationChildBedLabel(child)+'</div></div></div>';}).join('');
    return renderExisting(occupancy,label,false,false)+localChildren+remoteChildren;
  }
  function renderEmptySlot(bedType,index){var slotKey=bedType+'_'+index;canonicalAccommodationRoomEditorDraft.slots[slotKey]={slotKey:slotKey,bedType:bedType,guardianDraftId:null,selectedParticipationId:null,selectedLabel:'',available:[]};return canonicalAccommodationRoomEmptySlotHtml(slotKey,bedType,index+1,day,canManage&&!room.isClosed);}
  var baseGuardians=baseOccupancies.filter(function(item){return !isCanonicalAccommodationChild(item);}),extraGuardians=extraOccupancies.filter(function(item){return !isCanonicalAccommodationChild(item);}),slotsHtml='';
  baseGuardians.forEach(function(occupancy,index){slotsHtml+=renderGuardian(occupancy,'سرير أساسي '+(index+1));});
  for(var baseIndex=baseOccupancies.length;baseIndex<Number(room.baseCapacity||0);baseIndex++)slotsHtml+=renderEmptySlot('base',baseIndex);
  extraGuardians.forEach(function(occupancy,index){slotsHtml+=renderGuardian(occupancy,'سرير إضافي '+(index+1));});
  for(var extraIndex=manualExtraOccupancies.length;extraIndex<Number(room.extraBedCapacity||0);extraIndex++)slotsHtml+=renderEmptySlot('extra',extraIndex);
  ge('m_guests').innerHTML=slotsHtml||'<div class="accommodation-empty-room">لا توجد أسرة معرفة</div>';
  (function(){var previous=ge('roomAddPanel');if(previous)previous.remove();if(canManage&&!room.isClosed){ge('m_guests').insertAdjacentHTML('afterend','<div id="roomAddPanel" class="room-add-panel"></div>');canonicalAccommodationRoomAddState={filter:'unhoused',query:'',expanded:false};}})();
  var manualExtraContainer=ge('m_extra_beds').closest('.room-modal-field');
  var extraInfo=ge('canonicalRoomExtraInfo');
  if(!extraInfo){
    extraInfo=document.createElement('details');
    extraInfo.id='canonicalRoomExtraInfo';
    extraInfo.className='canonical-room-extra-info';
    extraInfo.innerHTML='<summary id="canonicalRoomTotalExtraBeds"></summary><div id="canonicalRoomAutomaticExtraCount" class="person-meta"></div>';
    if(manualExtraContainer)manualExtraContainer.appendChild(extraInfo);
  }
  var totalExtraCount=ge('canonicalRoomTotalExtraBeds');
  var automaticExtraNote=ge('canonicalRoomAutomaticExtraCount');
  function updateDisplayedExtraBeds(){var manual=Number(ge('m_extra_beds').value||0),automatic=automaticExtraOccupancies.length;totalExtraCount.textContent='الإجمالي '+(manual+automatic)+' · تلقائي '+automatic;}
  automaticExtraNote.textContent='السرير التلقائي يُضاف مع الطفل ويُزال مع تسكينه؛ تعديل السعة اليدوية لا يغيّره.';
  updateDisplayedExtraBeds();
  if(canManage)ge('m_extra_beds').oninput=function(){
    var desired=Number(this.value),minimum=manualExtraOccupancies.length;
    Object.keys(canonicalAccommodationRoomEditorDraft.slots).forEach(function(key){var slot=canonicalAccommodationRoomEditorDraft.slots[key];if(slot.bedType==='extra'&&(slot.selectedParticipationId||slot.guardianDraftId))minimum++;});
    if(!Number.isInteger(desired)||desired<minimum){this.value=String(Math.max(minimum,Number(room.extraBedCapacity||0)));showToast('لا يمكن تقليل الأسرة الإضافية تحت الإشغال أو الاختيارات الحالية.','error');return;}
    Object.keys(canonicalAccommodationRoomEditorDraft.slots).filter(function(key){return canonicalAccommodationRoomEditorDraft.slots[key].bedType==='extra';}).forEach(function(key){var index=Number(key.split('_')[1]),slot=canonicalAccommodationRoomEditorDraft.slots[key];if(index>=desired&&!slot.selectedParticipationId&&!slot.guardianDraftId){var row=ge('m_guests').querySelector('[data-canonical-slot="'+key+'"]');if(row)row.remove();delete canonicalAccommodationRoomEditorDraft.slots[key];}});
    for(var index=manualExtraOccupancies.length;index<desired;index++){var slotKey='extra_'+index;if(!canonicalAccommodationRoomEditorDraft.slots[slotKey])ge('m_guests').insertAdjacentHTML('beforeend',renderEmptySlot('extra',index));}
    updateDisplayedExtraBeds();
  };
  if(canManage){
    var guestsSection=ge('m_guests').closest('.room-guests-section');
    var guestsHeading=guestsSection&&guestsSection.querySelector('.room-modal-section-title');
    guestsSection&&guestsSection.querySelectorAll('.canonical-room-candidate-filters').forEach(function(previous){previous.remove();});
    var candidateFilters=document.createElement('div');candidateFilters.className='canonical-room-candidate-filters';candidateFilters.setAttribute('aria-label','فلاتر اختيار النزلاء');candidateFilters.innerHTML='<div id="canonicalRoomCandidateFilterPanel" class="canonical-room-filter-panel"></div>';
    var roomKeyAction=document.createElement('div');
    roomKeyAction.className='canonical-room-shared-actions canonical-room-family-draft-actions';
    var addFamilyChildButton=document.createElement('button');
    addFamilyChildButton.type='button';
    addFamilyChildButton.className='btn btn-blue btn-sm';
    addFamilyChildButton.textContent='+ إضافة طفل';
    addFamilyChildButton.addEventListener('click',function(){addCanonicalAccommodationChildFromRoom(room.roomId,null,null);});
    roomKeyAction.appendChild(addFamilyChildButton);
    var filterAnchor=document.createElement('div');filterAnchor.className='canonical-room-filter-anchor';
    var filterPeopleButton=document.createElement('button');filterPeopleButton.type='button';filterPeopleButton.id='canonicalRoomFilterToggle';filterPeopleButton.className='btn btn-gray btn-sm canonical-room-filter-toggle';filterPeopleButton.setAttribute('aria-haspopup','true');filterPeopleButton.setAttribute('aria-expanded','false');filterPeopleButton.innerHTML='☷ فلترة الأشخاص <span id="canonicalRoomFilterCount" class="canonical-room-filter-count" hidden>0</span>';function placeCandidateFilters(){var panel=ge('roomModal').querySelector('.canonical-room-candidate-filters');if(!panel)return;var rect=filterPeopleButton.getBoundingClientRect(),panelWidth=Math.min(290,Math.max(220,window.innerWidth-24)),left=Math.max(12,Math.min(window.innerWidth-panelWidth-12,rect.right-panelWidth)),below=rect.bottom+6;panel.style.width=panelWidth+'px';panel.style.left=left+'px';panel.style.right='auto';panel.style.top=below+'px';requestAnimationFrame(function(){var panelRect=panel.getBoundingClientRect();if(panelRect.bottom>window.innerHeight-12)panel.style.top=Math.max(12,rect.top-panelRect.height-6)+'px';});}filterPeopleButton.addEventListener('click',function(event){event.stopPropagation();var modal=ge('roomModal'),open=!modal.classList.contains('show-candidate-filters');if(open){modal.classList.add('show-candidate-filters');filterPeopleButton.setAttribute('aria-expanded','true');requestAnimationFrame(placeCandidateFilters);}else closeCanonicalAccommodationRoomFilter();});filterAnchor.appendChild(filterPeopleButton);roomKeyAction.appendChild(filterAnchor);ge('roomModal').appendChild(candidateFilters);
    populateCanonicalAccommodationRoomCandidateFilters(canonicalAccommodationRoomEditorDraft.participations);
    var familyStatus=document.createElement('span');
    familyStatus.id='canonicalRoomFamilyDraftStatus';
    familyStatus.className='person-meta';
    familyStatus.textContent='يمكن إضافة طفل موجود أو جديد، ثم حفظ مسودة الغرفة مرة واحدة.';
    roomKeyAction.appendChild(familyStatus);
    if(guestsHeading){
      guestsHeading.querySelectorAll('.canonical-room-shared-actions').forEach(function(previous){previous.remove();});
      guestsHeading.appendChild(roomKeyAction);
    }else ge('m_guests').prepend(roomKeyAction);
  }
  var unlinkedChildren=occupancyGroups.unlinkedChildren;
  ge('m_children').innerHTML=unlinkedChildren.map(function(occupancy){return renderExisting(occupancy,null,true,true);}).join('');
  if(otherRoomStays.length){
    var historyHost=ge('roomStayHistory');if(historyHost){historyHost.hidden=false;historyHost.innerHTML='<div class="canonical-room-stay-history"><strong>سجل الإقامات الأخرى</strong>'+otherRoomStays.map(function(occupancy){var person=occupancy.person||{},phase=getCanonicalAccommodationStayPhase(occupancy,day),phaseLabel=phase==='upcoming'?'قادمة':phase==='departed'?'منتهية':'غير نشطة';return '<div class="guest-person-row canonical-room-guest"><div class="guest-slot-person"><strong>'+esc(person.fullName||'نزيل بدون اسم')+'</strong><div class="person-meta">'+phaseLabel+' • وصول يوم '+Number(occupancy.arrivalDay)+(occupancy.leaveDay==null?'':' • مغادرة يوم '+Number(occupancy.leaveDay))+'</div></div></div>';}).join('')+'</div>';}
  }
  if(!otherRoomStays.length){var emptyHistory=ge('roomStayHistory');if(emptyHistory){emptyHistory.hidden=true;emptyHistory.innerHTML='';}}
  updateCanonicalAccommodationRoomDraftSummary();
  refreshCanonicalAccommodationRoomSlotRows();
  renderCanonicalAccommodationRoomAddPanel();
  markCanonicalAccommodationRoomKeyHolderRows(keyHolder);
  var saveButton=ge('roomModalSaveButton'),moveButton=ge('moveRoomBtn'),childrenSection=ge('roomModalChildrenSection');
  if(saveButton){saveButton.disabled=false;saveButton.style.display=canManage?'':'none';saveButton.onclick=saveCanonicalAccommodationRoomData;}
  if(moveButton)moveButton.style.display='none';
  if(childrenSection)childrenSection.style.display=unlinkedChildren.length?'':'none';
  var roomBody=ge('roomModal').querySelector('.room-command-center>.mbody'),settingsPanel=ge('roomModal').querySelector('.room-settings-panel');
  if(roomBody)roomBody.scrollTop=0;
  if(settingsPanel){var guestsSectionHost=ge('m_guests_sec'),guestsTitleHost=guestsSectionHost&&guestsSectionHost.querySelector('.room-modal-section-title');if(guestsTitleHost&&settingsPanel.parentNode!==guestsTitleHost)guestsTitleHost.appendChild(settingsPanel);var roomSettingsScrollTop=0;settingsPanel.open=true;settingsPanel.onpointerdown=function(event){if(roomBody&&event.target.closest('.room-settings-summary'))roomSettingsScrollTop=roomBody.scrollTop;};settingsPanel.onkeydown=function(event){if(roomBody&&event.target.closest('.room-settings-summary')&&(event.key==='Enter'||event.key===' '))roomSettingsScrollTop=roomBody.scrollTop;};settingsPanel.ontoggle=function(){if(!roomBody)return;requestAnimationFrame(function(){requestAnimationFrame(function(){roomBody.scrollTop=roomSettingsScrollTop;});});};}
  document.removeEventListener('pointerdown',handleCanonicalAccommodationRoomFilterDismiss,true);document.removeEventListener('keydown',handleCanonicalAccommodationRoomFilterDismiss,true);document.addEventListener('pointerdown',handleCanonicalAccommodationRoomFilterDismiss,true);document.addEventListener('keydown',handleCanonicalAccommodationRoomFilterDismiss,true);
  ge('roomModal').style.display='flex';bindRoomSheetSwipeToClose();
  if(roomBody)roomBody.scrollTop=0;
  return true;
}

function submitCanonicalAccommodationRoomDraft(current,draft,structure,assignments,updates,replacements,removals){
  var integration=window.PlatformIntegration,startedAt=Date.now(),stages={};
  function mark(stage){stages[stage]=Date.now()-startedAt;}
  function report(status){mark('total');if(console&&typeof console.info==='function')console.info('[accommodation-room-save-timing]',{operation:'save_conference_accommodation_room_draft',status:status,elapsedMs:stages});}
  if(!integration||typeof integration.saveConferenceFamilyAccommodationDraft!=='function')return Promise.reject({code:'CANONICAL_FAMILY_ACCOMMODATION_UNAVAILABLE'});
  var stays=[];
  (removals||[]).forEach(function(item){stays.push(Object.assign({operation:'remove',sourceRoomId:draft.roomId,targetRoomId:null,roomId:draft.roomId},item));});
  (updates||[]).forEach(function(item){stays.push(Object.assign({operation:'move',sourceRoomId:draft.roomId,targetRoomId:draft.roomId,roomId:draft.roomId},item));});
  (replacements||[]).forEach(function(item){stays.push(Object.assign({operation:'replace',sourceRoomId:draft.roomId,targetRoomId:draft.roomId,roomId:draft.roomId},item));});
  (assignments||[]).forEach(function(item){stays.push(Object.assign({operation:'assign',sourceRoomId:null,targetRoomId:draft.roomId,roomId:draft.roomId},item));});
  return integration.saveConferenceFamilyAccommodationDraft(current.id,{operationId:draft.operationId,roomDraft:{roomId:draft.roomId,expectedRevision:draft.revision,expectedAssignmentRevision:draft.assignmentRevision,structure:structure},guardian:draft.guardian||null,children:draft.children||[],stays:stays}).then(function(result){mark('mutationCommitted');report('success');return result;},function(error){report('failed');throw error;});
}

function verifyCanonicalAccommodationRoomDraftResult(draft,assignments,replacements,removals){
  var state=canonicalAccommodationState(),room=findCanonicalAccommodationEntity('room',draft.roomId,state);
  if(!state||!room)return false;
  var occupancies=room.occupancies||[];
  if((removals||[]).some(function(item){return occupancies.some(function(stay){return String(stay.occupancyId)===String(item.occupancyId);});}))return false;
  if((assignments||[]).some(function(item){return item.participationId&&!occupancies.some(function(stay){return String(stay.participationId)===String(item.participationId);});}))return false;
  if((replacements||[]).some(function(item){return !occupancies.some(function(stay){return String(stay.participationId)===String(item.participationId);});}))return false;
  return true;
}

function saveCanonicalAccommodationRoomData(){
  // Reject repeated clicks while the same central mutation is in flight.
  if(ge('roomModalSaveButton').disabled)return false;
  var draft=canonicalAccommodationRoomEditorDraft,current=getCurrentConference(),room=draft&&findCanonicalAccommodationEntity('room',draft.roomId);
  if(!draft||!current||String(current.id)!==draft.conferenceId||!room||Number(room.revision)!==draft.revision||!currentConferenceSectionCapability('accommodationManage')){
    showToast('تغيرت بيانات الغرفة أو الصلاحيات. أعد فتح محرر الغرفة.','error');return false;
  }
  var baseCapacity=Number(ge('m_beds').value),extraCapacity=Number(ge('m_extra_beds').value),closedDay=String(ge('m_closed_day').value||'').trim();
  if(!Number.isInteger(baseCapacity)||baseCapacity<1||!Number.isInteger(extraCapacity)||extraCapacity<0||closedDay&&!/^\d+$/.test(closedDay)){
    showToast('تحقق من سعة الغرفة ويوم الإغلاق.','error');return false;
  }
  var structure={roomNumber:String(ge('m_num').value||'').trim(),baseCapacity:baseCapacity,extraBedCapacity:extraCapacity,notes:String(ge('m_notes').value||'').trim(),isClosed:ge('m_closed').checked===true,closedDay:ge('m_closed').checked===true&&closedDay?Number(closedDay):null,position:draft.position};
  if(!structure.roomNumber){showToast('رقم الغرفة مطلوب.','error');return false;}
  var structureChanged=Object.keys(draft.original).some(function(key){return draft.original[key]!==structure[key];});
  var assignments=[],invalid=false;
  Object.keys(draft.slots).forEach(function(slotKey){
    var slot=draft.slots[slotKey];if(!slot.selectedParticipationId&&!slot.guardianDraftId)return;
    var arrivalText=String(ge('canonicalRoomSlotArrival_'+slotKey).value||'').trim(),leaveText=String(ge('canonicalRoomSlotLeave_'+slotKey).value||'').trim();
    if(!/^\d+$/.test(arrivalText)||Number(arrivalText)<1||leaveText&&(!/^\d+$/.test(leaveText)||Number(leaveText)<=Number(arrivalText))){invalid=true;return;}
    assignments.push({participationId:slot.selectedParticipationId||null,guardianDraftId:slot.guardianDraftId||null,arrivalDay:Number(arrivalText),leaveDay:leaveText?Number(leaveText):null,bedType:slot.bedType,extraBedPersonType:slot.bedType==='extra'?ge('canonicalRoomSlotExtraType_'+slotKey).value:null});
  });
  var updates=[],replacements=[],removals=[];
  Object.keys(draft.stays||{}).forEach(function(occupancyId){
    var original=draft.stays[occupancyId];
    if(original.removed){removals.push({occupancyId:occupancyId,expectedRevision:original.expectedRevision});return;}
    var bedType=ge('canonicalRoomStayBed_'+occupancyId).value;
    if(original.isChild){
      if(['base','extra','shared'].indexOf(bedType)<0){invalid=true;return;}
      if(bedType!==original.bedType)updates.push({occupancyId:occupancyId,expectedRevision:original.expectedRevision,arrivalDay:original.arrivalDay,leaveDay:original.leaveDay,bedType:bedType,extraBedPersonType:bedType==='extra'?'child':null});
      return;
    }
    var arrivalText=String(ge('canonicalRoomStayArrival_'+occupancyId).value||'').trim(),leaveText=String(ge('canonicalRoomStayLeave_'+occupancyId).value||'').trim(),extraType=bedType==='extra'?ge('canonicalRoomStayExtraType_'+occupancyId).value:null;
    if(!/^\d+$/.test(arrivalText)||Number(arrivalText)<1||leaveText&&(!/^\d+$/.test(leaveText)||Number(leaveText)<=Number(arrivalText))||['base','extra','shared'].indexOf(bedType)<0){invalid=true;return;}
    var replacementInput=ge('canonicalRoomReplacementSearch_'+occupancyId);
    if(replacementInput&&String(replacementInput.value||'').trim()&&replacementInput.value!==original.personName&&!original.replacementParticipationId){invalid=true;return;}
    if(original.replacementParticipationId){
      if(original.hasLinkedChildren){invalid=true;return;}
      if(Number(arrivalText)!==original.arrivalDay||(leaveText?Number(leaveText):null)!==original.leaveDay){invalid=true;return;}
      replacements.push({occupancyId:occupancyId,expectedRevision:original.expectedRevision,participationId:original.replacementParticipationId,effectiveDay:original.arrivalDay,bedType:bedType,extraBedPersonType:extraType});
      return;
    }
    var changed=Number(arrivalText)!==original.arrivalDay||(leaveText?Number(leaveText):null)!==original.leaveDay||bedType!==original.bedType||extraType!==original.extraBedPersonType;
    if(changed)updates.push({occupancyId:occupancyId,expectedRevision:original.expectedRevision,arrivalDay:Number(arrivalText),leaveDay:leaveText?Number(leaveText):null,bedType:bedType,extraBedPersonType:extraType});
  });
  if(invalid){showToast('تحقق من بيانات الإقامة والاسم البديل. استبدال ولي الأمر المرتبط بأطفال غير متاح من هذا الحقل.','error');return false;}
  if(!structureChanged&&!assignments.length&&!updates.length&&!replacements.length&&!removals.length&&!(draft.children||[]).length){closeRM();return true;}
  ge('roomModalSaveButton').disabled=true;
  return Promise.resolve().then(function(){
    return canonicalAccommodationMutation(submitCanonicalAccommodationRoomDraft(current,draft,structureChanged?structure:null,assignments,updates,replacements,removals),null,formatCanonicalAccommodationAssignmentFailure);
  }).then(function(result){
    if(!result)return false;
    if(!verifyCanonicalAccommodationRoomDraftResult(draft,assignments,replacements,removals)){
      showToast('تم إرسال الحفظ، لكن تعذر تأكيد الحالة المحدثة. أعد تحميل التسكين قبل المتابعة.','error');
      return false;
    }
    showToast('✅ تم حفظ بيانات الغرفة والتسكين');
    return result;
  }).then(function(result){
    if(canonicalAccommodationRoomEditorDraft===draft){
      ge('roomModalSaveButton').disabled=false;
      if(result)closeRM();
    }
    return result;
  },function(error){
    if(canonicalAccommodationRoomEditorDraft===draft){
      ge('roomModalSaveButton').disabled=false;
      showToast('تعذر حفظ بيانات الغرفة. أعد المحاولة.','error');
    }
    console.error('Canonical accommodation room save failed',error);
    return false;
  });
}

function renderCanonicalAccommodation(state){
  var h='<main class="accommodation-dashboard">';
  if(!state){
    var loadState=typeof window.getConferenceAccommodationLoadState==='function'?window.getConferenceAccommodationLoadState(getCurrentConference().id):{status:'idle'};
    if(loadState.status==='loading')h+='<div class="ui-state ui-state--loading" role="status">جارٍ تحميل بيانات التسكين المركزية...</div>';
    else h+='<div class="ui-state ui-state--error" role="alert">تعذر تحميل بيانات التسكين. <button type="button" class="btn btn-blue btn-sm" onclick="retryCanonicalConferenceAccommodation()">إعادة المحاولة</button></div>';
    h+='</main>';ge('tab0').innerHTML=h;return;
  }
  var viewOnly=isAccommodationViewOnly(getCurrentConference());
  var canManage=currentConferenceSectionCapability('accommodationManage')&&!viewOnly;
  var operationalDay=getAccommodationViewDay(getCurrentConference());
  var canReorderFloors=false;
  var houses=state.houses||[],rooms=[],roomSearchLocations={};houses.forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(room){rooms.push(room);roomSearchLocations[String(room.roomId)]={house:house.name||'',floor:floor.name||''};});});});
  var occupied=rooms.reduce(function(n,room){return n+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).length;},0);
  var guestBreakdown=rooms.reduce(function(total,room){getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).forEach(function(item){if(item.bedType==='shared')total.childNoBed+=1;else if(item.extraBedPersonType==='child')total.childWithBed+=1;else total.adults+=1;});return total;},{adults:0,childWithBed:0,childNoBed:0});
  var occupiedRooms=rooms.filter(function(room){return getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).length>0;}).length;
  var closedRooms=rooms.filter(function(room){return room.isClosed===true;}).length;
  var emptyOpenRooms=rooms.filter(function(room){return !room.isClosed&&!getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).length;}).length;
  var extraBedsUsed=rooms.reduce(function(total,room){return total+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return item.bedType==='extra';}).length;},0);
  var totalBaseBeds=rooms.reduce(function(total,room){return total+Number(room.baseCapacity||0);},0);
  var totalExtraBeds=rooms.reduce(function(total,room){return total+Number(room.extraBedCapacity||0);},0);
  var totalBeds=totalBaseBeds+totalExtraBeds;
  var occupiedBeds=rooms.reduce(function(total,room){return total+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return item.bedType!=='shared';}).length;},0);
  var occupancyPercent=usableAccommodationOccupancyPercent(occupiedBeds,totalBeds);
  var childrenCount=rooms.reduce(function(total,room){return total+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return item.bedType==='shared'||item.extraBedPersonType==='child';}).length;},0);
  var accompaniedGuests=rooms.reduce(function(total,room){return total+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return !!item.guardianParticipationId;}).length;},0);
  var arrivedCount=rooms.reduce(function(total,room){return total+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return !!item.arrivedAt;}).length;},0);
  var deliveredKeys=rooms.filter(function(room){return !!canonicalAccommodationActiveKeyHolder(room,operationalDay);}).length;
  var openRooms=rooms.filter(function(room){return room.isClosed!==true;});
  var usableCapacity=openRooms.reduce(function(total,room){return total+Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0);},0);
  var openOccupancies=openRooms.reduce(function(total,room){return total+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return item.bedType!=='shared';}).length;},0);
  var query=normalizeAccommodationSearchText(accommodationSearchQuery||'');
  var filter=accommodationQuickFilter||'all';
  var renderRoomCard=function(room,floor){
    var roomOccupancies=room.occupancies?getCanonicalAccommodationOccupanciesOnDay(room,operationalDay):[];
    var activeKeyHolder=canonicalAccommodationActiveKeyHolder(room,operationalDay);
    var baseBeds=Number(room.baseCapacity||0),extraBeds=Number(room.extraBedCapacity||0),capacity=baseBeds+extraBeds,bedOccupancies=roomOccupancies.filter(function(item){return item.bedType!=='shared';});
    var extraUsed=roomOccupancies.filter(function(item){return item.bedType==='extra';}).length;
    var isOverCapacity=bedOccupancies.length>capacity;
    var roomStatus=room.isClosed?'مغلقة':isOverCapacity?'تجاوز السعة':bedOccupancies.length>=capacity&&capacity>0?'مكتملة':roomOccupancies.length?'مشغولة جزئيًا':'فارغة';
    var roomStatusClass=room.isClosed?'room-status-closed':isOverCapacity?'room-status-over':bedOccupancies.length>=capacity&&capacity>0?'room-status-full':roomOccupancies.length?'room-status-partial':'room-status-empty';
    var openAction='openCanonicalAccommodationRoomDetails(\''+room.roomId+'\')';
    var roomIcons=(extraBeds?'<span class="room-icon room-icon-extra" data-tip="أسرّة إضافية '+extraUsed+'/'+extraBeds+'">'+accommodationIcon('bed')+'<b>'+extraBeds+'</b></span>':'')+(room.bathroomType?'<span class="room-icon room-icon-bath" tabindex="0" data-tip="'+(room.bathroomType==='internal'?'حمام داخلي':'حمام خارجي')+'">'+accommodationIcon('bath')+'<b>'+(room.bathroomType==='internal'?'داخلي':'خارجي')+'</b></span>':'')+(Number(room.upperBedCount||0)>0?'<span class="room-icon room-icon-bunk" tabindex="0" data-tip="أسرّة علوية '+Number(room.upperBedCount)+'">'+accommodationIcon('bunk')+'<b>'+Number(room.upperBedCount)+'</b></span>':'')+(Number(room.floorBedCount||0)>0?'<span class="room-icon room-icon-pull" tabindex="0" data-tip="أسرّة سحب أرضي '+Number(room.floorBedCount)+'">'+accommodationIcon('pullBed')+'<b>'+Number(room.floorBedCount)+'</b></span>':'')+(room.hasAirConditioning!==false&&canonicalRoomAcActiveOnDay(room,operationalDay)?'<span class="room-icon room-icon-ac" data-tip="التكييف شغال">'+accommodationIcon('snowflake')+'</span>':'')+(room.notes?'<span class="room-icon room-icon-note" tabindex="0" data-tip="'+esc(room.notes)+'">'+accommodationIcon('note')+'</span>':'');
    var keyTip=activeKeyHolder?'المفتاح مع '+esc(activeKeyHolder.person&&activeKeyHolder.person.fullName||'نزيل'):'المفتاح لم يُسلَّم بعد';
    var keyButton=!room.isClosed?(canManage&&(roomOccupancies.length||room.keyHolderOccupancyId)?'<button type="button" class="room-icon-key'+(activeKeyHolder?' is-delivered':'')+'" data-tip="'+keyTip+'" aria-label="'+keyTip+'" onclick="setCanonicalAccommodationRoomKey(\''+room.roomId+'\')">'+accommodationIcon('key')+'</button>':'<span class="room-icon-key'+(activeKeyHolder?' is-delivered':'')+'" data-tip="'+keyTip+'">'+accommodationIcon('key')+'</span>'):'';
    var h='<article class="accommodation-room-card accommodation-room-ops-card '+roomStatusClass+'" data-room-id="'+esc(room.roomId)+'"><div class="accommodation-room-card-head"><button type="button" class="accommodation-room-card-open" aria-label="إدارة الغرفة '+esc(room.roomNumber)+'" onclick="'+openAction+'"><span class="accommodation-room-number"><b>'+esc(room.roomNumber)+'</b></span></button><span class="room-icons">'+roomIcons+'</span><span class="room-head-end">'+keyButton+'<span class="accommodation-room-status-badge">'+roomStatus+'</span></span></div>';
    h+='<div class="accommodation-room-card-body"><div class="accommodation-compact-occupants">'+renderCanonicalAccommodationCompactOccupants(roomOccupancies,activeKeyHolder,canManage,Math.max(0,capacity-bedOccupancies.length),room.isClosed,openAction)+'</div>'+(filter==='departed'?renderCanonicalAccommodationDepartedRows(room,operationalDay):'')+'</div>';
    h+='<div class="accommodation-room-actions"><span class="room-meter-count">'+bedOccupancies.length+'/'+capacity+'</span><progress class="room-meter-bar" max="'+Math.max(1,capacity)+'" value="'+Math.min(bedOccupancies.length,Math.max(1,capacity))+'" aria-label="الإشغال '+bedOccupancies.length+' من '+capacity+'"></progress><button type="button" class="btn btn-blue accommodation-room-manage" onclick="'+openAction+'">إدارة</button>'+(canManage?'<button type="button" class="room-action room-action-extra" data-tip="إضافة سرير إضافي" data-label="سرير" aria-label="إضافة سرير إضافي" onclick="accommodationRoomQuickAction(\'extra-bed\',\''+room.roomId+'\')">'+accommodationIcon('bed')+'</button>'+(Number(room.extraBedCapacity||0)>0?'<button type="button" class="room-action room-action-extra" data-tip="حذف سرير إضافي" data-label="− سرير" aria-label="حذف سرير إضافي" onclick="accommodationRoomQuickAction(\'remove-extra-bed\',\''+room.roomId+'\')">'+accommodationIcon('minus')+'</button>':'')+'<button type="button" class="room-action" data-tip="مسح نزلاء الغرفة" data-label="مسح" aria-label="مسح نزلاء الغرفة" onclick="accommodationRoomQuickAction(\'clear\',\''+room.roomId+'\')">'+accommodationIcon('userx')+'</button><button type="button" class="room-action" data-tip="'+(room.isClosed?'فتح الغرفة':'إغلاق الغرفة')+'" data-label="'+(room.isClosed?'فتح':'إغلاق')+'" aria-label="'+(room.isClosed?'فتح الغرفة':'إغلاق الغرفة')+'" onclick="setCanonicalAccommodationRoomClosed(\''+room.roomId+'\','+(!room.isClosed)+')">'+accommodationIcon('lock')+'</button>'+(room.hasAirConditioning!==false?'<button type="button" class="room-action room-action-ac'+(canonicalRoomAcActiveOnDay(room,operationalDay)?' is-on':'')+'" data-tip="'+(canonicalRoomAcOpenPeriod(room)?'إيقاف التكييف':'تشغيل التكييف')+'" data-label="تكييف" aria-label="تكييف الغرفة" onclick="openCanonicalAccommodationRoomAc(\''+room.roomId+'\')">'+accommodationIcon('snowflake')+'</button>':'')+'<button type="button" class="room-action" data-tip="نقل نزلاء الغرفة" data-label="نقل" aria-label="نقل نزلاء الغرفة" onclick="accommodationRoomQuickAction(\'move\',\''+room.roomId+'\')">'+accommodationIcon('transfer')+'</button><button type="button" class="room-action room-action-danger" data-tip="حذف الغرفة من المؤتمر" data-label="حذف" aria-label="حذف الغرفة '+esc(room.roomNumber)+'" onclick="unassignCanonicalConferenceRoom(\''+room.roomId+'\','+Number(room.roomAssignmentRevision||1)+')">'+accommodationIcon('door')+'</button>':'')+'</div></article>';
    return h;
  };
  var roomMatches=function(room,filter,useQuery){
    var guests=getCanonicalAccommodationOccupanciesOnDay(room,operationalDay);
    var location=roomSearchLocations[String(room.roomId)]||{};
    var searchable=[room.roomNumber,location.house||'',location.floor||'',room.notes||''].concat(guests.map(function(item){var person=item.person||{};return [person.fullName||'',person.phone||'',person.church||''].join(' ');})).join(' ');
    if(useQuery&&query&&normalizeAccommodationSearchText(searchable).indexOf(query)<0)return false;
    if(filter==='occupied'&&!guests.length)return false;
    if(filter==='extra-beds'&&!guests.some(function(item){return item.bedType==='extra';}))return false;
    if(filter==='room-extra-bed'&&!(Number(room.extraBedCapacity||0)>0))return false;
    if(filter==='bunk'&&!/علوي|أرضي|ارضي|دور|bunk/i.test(String(room.notes||'')))return false;
    if(filter==='children'&&!guests.some(function(item){return item.bedType==='shared'||item.extraBedPersonType==='child';}))return false;
    if(filter==='accompanied'&&!guests.some(function(item){return !!item.guardianParticipationId;}))return false;
    if(filter==='departed'&&!getCanonicalAccommodationDepartedOnDay(room,operationalDay).length)return false;
    if(filter==='arrived'&&!guests.some(function(item){return !!item.arrivedAt;}))return false;
    if(filter==='not-arrived'&&!guests.some(function(item){return !item.arrivedAt;}))return false;
    if(filter==='key-delivered'&&!canonicalAccommodationActiveKeyHolder(room,operationalDay))return false;
    if(filter==='key-not-delivered'&&canonicalAccommodationActiveKeyHolder(room,operationalDay))return false;
    if(filter==='empty'&&(guests.length||room.isClosed))return false;
    if(filter==='closed'&&!room.isClosed)return false;
    if(filter==='available'&&(room.isClosed||Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0)<=0||guests.filter(function(item){return item.bedType!=='shared';}).length>=Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0)))return false;
    return true;
  };
  var matchingRooms=rooms.filter(function(room){return roomMatches(room,filter,true);});
  var filterCounts={};
  ['all','occupied','empty','available','room-extra-bed','bunk','closed','children','arrived','key-delivered','key-not-delivered','not-arrived','extra-beds','accompanied','departed'].forEach(function(name){filterCounts[name]=rooms.filter(function(room){return roomMatches(room,name,false);}).length;});
  var dayDate=(function(){var current=getCurrentConference(),start=current&&new Date(current.startDate||current.start_date||'');if(!start||isNaN(start.getTime()))return '';start.setDate(start.getDate()+Number(operationalDay||1)-1);return start.toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long'});})();
  var conferenceTitle=(function(){var current=getCurrentConference();return current&&(current.name||current.title)||'';})();
  h+='<section class="accommodation-hero" aria-label="ملخص التسكين"><span class="accommodation-hero-shape accommodation-hero-shape-a"></span><span class="accommodation-hero-shape accommodation-hero-shape-b"></span><div class="accommodation-hero-body"><div class="accommodation-ring" role="img" aria-label="نسبة الإشغال '+occupancyPercent+'%"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="accommodation-ring-track" cx="18" cy="18" r="15.9155" pathLength="100"></circle><circle class="accommodation-ring-value" cx="18" cy="18" r="15.9155" pathLength="100" stroke-dasharray="'+Math.max(0,Math.min(100,Number(occupancyPercent)||0))+' 100"></circle></svg><b>'+occupancyPercent+'%</b><span>إشغال</span></div><div class="accommodation-hero-title"><small>المؤتمرات ‹ '+esc(conferenceTitle)+'</small><h1>التسكين</h1><div class="accommodation-hero-pills"><span>اليوم '+Number(operationalDay)+'</span><span>نسبة الإشغال من السعة المتاحة</span></div></div>'+(dayDate?'<div class="accommodation-day-picker"><button type="button" class="accommodation-day-step" aria-label="اليوم السابق"'+(operationalDay<=1?' disabled':'')+' onclick="shiftAccommodationViewDay(-1)">'+accommodationIcon('chevronRight')+'</button><div class="accommodation-day-label"><small>'+(viewOnly?'عرض فقط · اليوم التشغيلي':'اليوم التشغيلي')+'</small><strong>'+esc(dayDate)+'</strong></div><button type="button" class="accommodation-day-step" aria-label="اليوم التالي"'+(operationalDay>=getConferenceTotalDays(getCurrentConference())?' disabled':'')+' onclick="shiftAccommodationViewDay(1)">'+accommodationIcon('chevronLeft')+'</button></div>':'')+'</div></section>';
  if(viewOnly)h+='<div class="accommodation-view-only-note" role="status"><span>تعرض سجل يوم '+Number(operationalDay)+' للعرض فقط — لا يمكن التعديل.</span><button type="button" class="btn btn-blue btn-sm" onclick="resetAccommodationViewDay()">العودة لليوم الحالي</button></div>';
  h+='<div class="accommodation-canonical-summary" role="group" aria-label="ملخص التسكين">';
  h+='<div class="accommodation-summary-rooms kpi-rooms"><span class="kpi-label">'+accommodationIcon('building')+'إجمالي الغرف</span><strong>'+rooms.length+'</strong><small>'+occupiedRooms+' مشغولة · '+emptyOpenRooms+' فارغة</small></div>';
  h+='<div class="accommodation-summary-guests kpi-guests"><span class="kpi-label">'+accommodationIcon('users')+'إجمالي النزلاء</span><strong>'+occupied+'</strong><small>'+guestBreakdown.adults+' بالغ'+(guestBreakdown.childWithBed?' · '+guestBreakdown.childWithBed+' طفل بسرير':'')+' · '+guestBreakdown.childNoBed+' طفل بدون سرير</small></div>';
  h+='<div class="accommodation-summary-arrived kpi-arrived"><span class="kpi-label">'+accommodationIcon('checkCircle')+'وصلوا</span><strong>'+arrivedCount+'</strong><small>لم يصل: '+Math.max(0,occupied-arrivedCount)+'</small></div>';
  h+='<div class="accommodation-summary-keys kpi-keys"><span class="kpi-label">'+accommodationIcon('key')+'المفاتيح المُسلَّمة</span><strong>'+deliveredKeys+'</strong><small>غير مُسلَّمة: '+Math.max(0,occupiedRooms-deliveredKeys)+'</small></div>';
  h+='<div class="accommodation-summary-beds kpi-beds"><span class="kpi-label">'+accommodationIcon('bed')+'الأسرّة</span><strong>'+totalBeds+'</strong><small>'+totalBaseBeds+' أساسية + '+totalExtraBeds+' إضافية</small></div></div>';
  h+='<section class="accommodation-toolbar" aria-label="أدوات البحث وفلترة التسكين">';
  h+='<div class="accommodation-toolbar-row"><div class="accommodation-toolbar-search">'+renderAccommodationSearchControls(matchingRooms.length,!!query)+'</div>';
  h+='<div class="accommodation-edit-toolbar">'+(canManage?'<button class="btn btn-blue" onclick="chooseCanonicalConferenceHouse()">'+accommodationIcon('plus')+' إضافة بيت وغرف للمؤتمر</button>':'')+'<button class="btn btn-gray" onclick="exportCanonicalAccommodationReview()">'+accommodationIcon('report')+' تصدير PDF</button></div>';
  h+='</div>';
  h+=renderAccommodationQuickFilters('canonical-accommodation-filter-strip',filterCounts);
  h+='</section>';
  if((query||filter!=='all')&&!matchingRooms.length&&rooms.length)h+='<div class="ui-state" role="status">لا توجد غرف مطابقة للبحث أو الفلتر.</div>';
  if(!houses.length)h+='<div class="ui-state" role="status">لا توجد بيوت متاحة لهذا المؤتمر. استخدم زر إضافة بيت وغرف للمؤتمر.</div>';
  canReorderFloors=canManage&&!query&&filter==='all';
  h+='<div class="accommodation-workspace'+(query?' is-searching':'')+'"><div class="accommodation-primary-column">';
  state.houses.forEach(function(house){
    var visibleFloors=(house.floors||[]).filter(function(floor){return (floor.rooms||[]).some(function(room){return room.isClosed!==true&&matchingRooms.indexOf(room)>=0;});});
    var closedRooms=[];
    (house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(room){if(room.isClosed===true&&matchingRooms.indexOf(room)>=0)closedRooms.push({room:room,floor:floor});});});
    if(!visibleFloors.length&&!closedRooms.length)return;
    var houseRooms=rooms.filter(function(room){return (house.floors||[]).some(function(floor){return (floor.rooms||[]).indexOf(room)>=0;});});
    var houseOccupied=houseRooms.filter(function(room){return getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).length>0;}).length;
    var floorId=function(floor){return String(floor.floorId||floor.id||floor.name);};
    var floorOpenKey=function(floor){return String(house.houseId)+'|'+floorId(floor);};
    var floorSection=function(key,title,floorRooms,floorRef){
      var open=!!query||accommodationOpenFloors[key]===true,occupied=floorRooms.filter(function(room){return getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).length>0;}).length,beds=floorRooms.reduce(function(total,room){return total+Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0);},0),bedsUsed=floorRooms.reduce(function(total,room){return total+getCanonicalAccommodationOccupanciesOnDay(room,operationalDay).filter(function(item){return item.bedType!=='shared';}).length;},0);
      var sortable=canReorderFloors&&floorRef&&floorRef.floorId;
      var section='<section class="accommodation-floor-section'+(open?' is-open':'')+(sortable?' is-sortable':'')+'"'+(sortable?' data-floor-id="'+esc(String(floorRef.floorId))+'" data-house-id="'+esc(String(house.houseId))+'"':'')+'>'+(sortable?'<button type="button" class="accommodation-floor-grip" title="اسحب لترتيب الأدوار" aria-label="اسحب لترتيب الأدوار">'+accommodationIcon('grip')+'</button>':'')+'<button type="button" class="accommodation-floor-toggle" aria-expanded="'+open+'" onclick="toggleAccommodationFloor(\''+esc(key)+'\',this)"><span class="accommodation-floor-chevron">'+accommodationIcon('chevronDown')+'</span><strong>'+esc(title)+'</strong><span class="ui-pill">'+floorRooms.length+' غرفة · '+occupied+' مشغولة</span><span class="ui-pill accommodation-floor-beds" title="الأسرّة المشغولة من إجمالي الأسرّة">'+accommodationIcon('bed')+bedsUsed+'/'+beds+' سرير</span></button><div class="floor-container accommodation-floor-body"><div class="accommodation-floor-rooms rooms-grid">';
      floorRooms.forEach(function(room){section+=renderRoomCard(room,floorRef);});
      return section+'</div></div></section>';
    };
    h+='<section class="accommodation-house section-card"><div class="accommodation-house-head"><span class="accommodation-house-icon">'+accommodationIcon('building')+'</span><div class="accommodation-house-title"><div><strong>'+esc(house.name)+'</strong><span class="ui-pill">'+houseRooms.length+' غرفة · '+houseOccupied+' مشغولة</span></div><progress class="accommodation-house-meter" max="'+Math.max(1,houseRooms.length)+'" value="'+houseOccupied+'"></progress></div>';
    h+='<div class="accommodation-floor-tabs">';
    if(canManage)h+='<button type="button" class="btn accommodation-house-release" onclick="unassignCanonicalConferenceHouse(\''+house.houseId+'\','+Number(house.assignmentRevision||1)+')">إلغاء إتاحة البيت</button>';
    h+='</div></div>';
    if(house.description)h+='<p class="accommodation-house-description">'+esc(house.description)+'</p>';
    visibleFloors.forEach(function(floor){
      h+=floorSection(floorOpenKey(floor),floor.name,(floor.rooms||[]).filter(function(room){return room.isClosed!==true&&matchingRooms.indexOf(room)>=0;}),floor);
    });
    if(closedRooms.length){
      var closedKey=String(house.houseId)+'|__closed__',closedOpen=!!query||accommodationOpenFloors[closedKey]===true;
      h+='<section class="accommodation-floor-section is-closed-section'+(closedOpen?' is-open':'')+'"><button type="button" class="accommodation-floor-toggle" aria-expanded="'+closedOpen+'" onclick="toggleAccommodationFloor(\''+esc(closedKey)+'\',this)"><span class="accommodation-floor-chevron">'+accommodationIcon('chevronDown')+'</span><strong>'+accommodationIcon('lock')+'مغلقة</strong><span class="ui-pill">'+closedRooms.length+' غرفة</span></button><div class="floor-container accommodation-floor-body"><div class="accommodation-floor-rooms rooms-grid">';
      closedRooms.forEach(function(entry){h+=renderRoomCard(entry.room,entry.floor);});
      h+='</div></div></section>';
    }
    h+='</section>';
  });
  h+='</div></div>';
  ge('tab0').innerHTML=h+'</main>';
}

function renderAccommodation() {
  var current = getCurrentConference();
  if (!current || !getCanonicalConferenceCoreLink(current.id)) {
    ge('tab0').innerHTML = '<main class="accommodation-dashboard"><div class="ui-state" role="status">لا تتوفر بيانات تسكين سحابية للمؤتمر الحالي. افتح المؤتمر من قائمة المؤتمرات بالمنصة لإعادة تحميل سياقه تلقائيًا؛ لا يلزم إنشاء ربط يدوي.</div></main>';
    return;
  }
  if(!currentConferenceSectionCapability('accommodation')){
    ge('tab0').innerHTML='<main class="accommodation-dashboard"><div class="ui-state ui-state--denied" role="alert">ليس لديك صلاحية مشاهدة التسكين.</div></main>';
    return;
  }
  renderCanonicalAccommodation(canonicalAccommodationState());
}

function deactivateAccommodationRoom(roomId){
  if(!requireLocalOnlyAccommodationMutation())return false;
  var current = getCurrentConference();
  var result = current ? findRoomByIdInHouses(current.houses || [], roomId) : null;
  if(!current || !result || !result.room) return false;
  var room = result.room;
  var preflight = getAccommodationRoomsPreflight([room]);
  if(preflight.occupantCount){
    if(!confirm('إلغاء تنشيط الغرفة "' + (room.number || 'بدون رقم') + '"؟ تحتوي على ' + preflight.guestCount + ' ضيف و' + preflight.childCount + ' طفل، بإجمالي ' + preflight.occupantCount + ' نزيل. سيتم مسح بيانات تسكينهم من الغرفة.')){
      return false;
    }
  }
  var prepared = prepareAccommodationDisplayedRoomIds(current, [room.id], false);
  if(!prepared.ok) return false;
  commitAccommodationDisplayChange(current, prepared.ids, preflight.occupiedRooms);
  return true;
}

var searchableSelectState={title:'',items:[],onSelect:null};

function closeSearchableSelectDialog(){
  var modal = ge('searchableSelectModal');
  if(modal){modal.style.display = 'none';if(modal.classList)modal.classList.remove('is-popover');}
  searchableSelectState = { title: '', items: [], onSelect: null };
}

function renderSearchableSelectList(){
  var list = ge('searchableSelectList');
  var input = ge('searchableSelectSearch');
  if(!list) return;
  var q = normalizePersonKey(input ? input.value : '');
  list.innerHTML = '';
  var shown = 0;
  var items = Array.isArray(searchableSelectState.items) ? searchableSelectState.items : [];
  items.forEach(function(item){
    if(!item || !item.label) return;
    var hay = normalizePersonKey((item.searchText || '') + ' ' + (item.label || ''));
    if(q && hay.indexOf(q) === -1) return;
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'btn modal-list-item';
    row.style.cssText = 'width:100%;text-align:right;display:block;margin-bottom:6px;padding:8px 10px;border:1px solid #E3EEF9;background:#fff;color:#1F4E79';
    row.textContent = item.label;
    row.onclick = function(){
      var fn = searchableSelectState.onSelect;
      closeSearchableSelectDialog();
      if(typeof fn === 'function') fn(item.data);
    };
    list.appendChild(row);
    shown++;
  });
  if(!shown){
    list.innerHTML = '<div class="ui-state modal-empty-state">لا توجد نتائج</div>';
  }
}

var searchableSelectAnchor={rect:null,at:0};
if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('click',function(event){var target=event.target&&event.target.closest&&event.target.closest('button,[role="button"],a');if(target&&target.getBoundingClientRect){var rect=target.getBoundingClientRect();searchableSelectAnchor={rect:{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width},at:Date.now()};}},true);

function positionSearchableSelectPopover(modal){
  var box=modal&&modal.querySelector&&modal.querySelector('.modal'),anchor=searchableSelectAnchor;
  if(!modal||!modal.classList)return false;
  modal.classList.remove('is-popover');
  if(box){box.style.left='';box.style.top='';}
  if(!box||!anchor.rect||Date.now()-anchor.at>1500||window.innerWidth<640)return false;
  modal.classList.add('is-popover');
  var width=box.offsetWidth||300,height=box.offsetHeight||260,rect=anchor.rect;
  var left=Math.min(Math.max(8,rect.left+rect.width/2-width/2),Math.max(8,window.innerWidth-width-8));
  var top=rect.bottom+6;
  if(top+height>window.innerHeight-8)top=Math.max(8,rect.top-height-6);
  box.style.left=left+'px';box.style.top=top+'px';
  return true;
}

function openSearchableSelectDialog(title, items, onSelect){
  var modal = ge('searchableSelectModal');
  var titleEl = ge('searchableSelectTitle');
  var input = ge('searchableSelectSearch');
  if(!modal || !titleEl || !input){
    return;
  }
  searchableSelectState.title = title || 'اختر';
  searchableSelectState.items = (items || []).filter(function(item){
    return !!(item && item.label);
  });
  searchableSelectState.onSelect = onSelect || null;
  titleEl.textContent = searchableSelectState.title;
  input.value = '';
  renderSearchableSelectList();
  modal.style.display = 'flex';
  positionSearchableSelectPopover(modal);
  setTimeout(function(){ input.focus(); }, 0);
}

function getRoomMoveTargetsFromHouses(houses, excludeRoomId){
  var out = [];
  (houses || []).forEach(function(house){
    (house.floors || []).forEach(function(floor){
      (floor.rooms || []).forEach(function(room){
        if(room.id === excludeRoomId) return;
        out.push({ house: house, floor: floor, room: room });
      });
    });
  });
  return out;
}


function cloneHouseTemplateToConference(template, options){
  options = options || {};
  var source = deepClone(template || {});
  normalizeHouseStructure(source);
  var out = {
    id: uid(),
    name: source.name || 'بيت غير مسمى',
    description: source.description || '',
    sourceTemplateId: source.id || null,
    floors: []
  };
  (source.floors || []).forEach(function(floor){
    var newFloor = { id: uid(), sourceTemplateFloorId: floor.id || null, name: floor.name || 'دور غير مسمى', rooms: [] };
    (floor.rooms || []).forEach(function(room){
      if (options.selectedRooms && !options.selectedRooms[floor.id + '::' + room.id]) return;
      newFloor.rooms.push({
        id: uid(),
        sourceTemplateRoomId: room.id || null,
        number: room.number || '',
        beds: parseInt(room.beds, 10) || 1,
        extraBeds: parseInt(room.extraBeds, 10) || 0,
        notes: room.notes || '',
        guests: [],
        children: [],
        closed: !!room.closed,
        closedDay: room.closedDay === undefined ? null : room.closedDay
      });
    });
    if (!options.selectedRooms || newFloor.rooms.length) out.floors.push(newFloor);
  });
  return out;
}





function closeAddRoomPickerModal(){
  ge('addRoomFromTemplateModal').style.display = 'none';
  activeRoomsManager.houseId = null;
}

function confirmAddRoomFromTemplate(){
  closeAddRoomPickerModal();
}

function openActiveRoomsManager(houseId){
  if(!requireLocalOnlyAccommodationMutation())return false;
  var house = getHouseById(houseId);
  if(!house){
    alert('لا يمكن فتح إدارة الغرف النشطة: البيت غير موجود في المؤتمر الحالي.');
    return;
  }
  activeRoomsManager.houseId = houseId;
  renderActiveRoomsManager();
  ge('addRoomFromTemplateModal').style.display = 'flex';
}

function renderActiveRoomsManager(){
  var current = getCurrentConference();
  var house = getHouseById(activeRoomsManager.houseId);
  var container = ge('active_rooms_container');
  if(!container || !current || !house) return;
  var displayed = ensureAccommodationDisplayState(current);
  var h = '<div style="margin-bottom:10px;color:var(--platform-text-muted);font-size:11px">اختر الغرف النشطة التي تظهر في شاشة التسكين.</div>';
  h += '<div class="row" style="gap:6px;margin-bottom:10px;flex-wrap:wrap">';
  h += '<button class="btn btn-blue btn-sm" onclick="setAllActiveRoomsForHouse(true)">تحديد الكل</button>';
  h += '<button class="btn btn-gray btn-sm" onclick="setAllActiveRoomsForHouse(false)">إلغاء تحديد الكل</button>';
  h += '</div>';
  (house.floors || []).forEach(function(floor){
    h += '<div style="border:1px solid var(--platform-neutral-soft);border-radius:10px;padding:8px 10px;margin-bottom:10px;background:var(--platform-surface-soft)">';
    h += '<div style="font-weight:700;color:var(--platform-text);margin-bottom:6px">'+esc(floor.name || 'دور غير مسمى')+'</div>';
    h += '<div class="row" style="gap:6px">';
    h += '<button class="btn btn-blue btn-sm" onclick="setAllActiveRoomsForFloor(\'' + house.id + '\',\'' + floor.id + '\',true)">تحديد الدور</button>';
    h += '<button class="btn btn-gray btn-sm" onclick="setAllActiveRoomsForFloor(\'' + house.id + '\',\'' + floor.id + '\',false)">إلغاء تحديد الدور</button>';
    h += '</div></div>';
    if((floor.rooms || []).length){
      (floor.rooms || []).forEach(function(room){
        var checked = !!displayed[room.id];
        h += '<label class="modal-list-item'+(checked?' selected':'')+'" style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--platform-neutral-soft);border-radius:8px;margin-bottom:6px;background:' + (checked ? 'var(--platform-success-soft)' : 'var(--platform-surface)') + ';cursor:pointer">';
        h += '<input type="checkbox" style="width:auto" ' + (checked ? 'checked' : '') + ' onchange="toggleActiveRoom(\'' + room.id + '\', this.checked)">';
        h += '<div style="flex:1;min-width:0"><div style="font-weight:700">غرفة ' + esc(room.number || '') + '</div><div style="font-size:10px;color:var(--platform-text-muted)">' + (parseInt(room.beds, 10) || 1) + ' أسرة</div></div>';
        h += '</label>';
      });
    }else{
      h += '<div style="color:var(--platform-primary-border);font-size:11px;padding:4px 0">لا توجد غرف في هذا الدور</div>';
    }
    h += '</div>';
  });
  var availableTemplateRooms = getAvailableTemplateRoomsForConferenceHouse(house);
  if (availableTemplateRooms.length) {
    h += '<div style="margin-top:12px;border-top:1px solid var(--platform-border);padding-top:10px">';
    h += '<div style="font-weight:700;color:var(--platform-text);margin-bottom:8px">غرف جديدة متاحة من القالب</div>';
    availableTemplateRooms.forEach(function(room) {
      h += '<div class="modal-list-item" style="display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid var(--platform-neutral-soft);border-radius:8px;margin-bottom:6px;background:var(--platform-surface)">';
      h += '<div style="flex:1;min-width:0"><div style="font-weight:700">غرفة ' + esc(room.number || '') + '</div>';
      h += '<div style="font-size:10px;color:var(--platform-text-muted)">' + esc(room.templateFloorName || '') + ' • ' + room.beds + ' أسرة</div></div>';
      if (room.conferenceFloorId) {
        h += '<button class="btn btn-green btn-sm" onclick="addAvailableTemplateRoom(\'' + room.templateRoomId + '\')">إضافة</button>';
      } else {
        h += '<span style="font-size:10px;color:var(--platform-danger-strong)">أضف الدور أولًا</span>';
      }
      h += '</div>';
    });
    h += '</div>';
  }
  container.innerHTML = h;
}

function addAvailableTemplateRoom(templateRoomId){
  if(!requireLocalOnlyAccommodationMutation())return false;
  var current = getCurrentConference();
  var house = getHouseById(activeRoomsManager.houseId);
  if(!current || !house)return false;
  var previousHouses = deepClone(current.houses || []);
  var previousDisplayedRoomIds = (current.accommodationDisplayedRoomIds || []).slice();
  var previousDisplayInitialized = current.accommodationDisplayStateInitialized;
  var room = addAvailableTemplateRoomToConferenceHouse(house, templateRoomId);
  if(!room){
    renderActiveRoomsManager();
    return false;
  }
  var prepared = prepareAccommodationDisplayedRoomIds(current, [room.id], true);
  if(!prepared.ok){
    current.houses = previousHouses;
    renderActiveRoomsManager();
    return false;
  }
  commitAccommodationDisplayChange(current, prepared.ids, []);
  if(!save()){
    current.houses = previousHouses;
    current.accommodationDisplayedRoomIds = previousDisplayedRoomIds;
    current.accommodationDisplayStateInitialized = previousDisplayInitialized;
    return false;
  }
  addActivityLog('room_created','تم إنشاء الغرفة '+room.number,{section:'accommodation',entityType:'room',entityId:room.id});
  renderAccommodation();
  renderActiveRoomsManager();
  return true;
}

function toggleActiveRoom(roomId, checked){
  if(!requireLocalOnlyAccommodationMutation())return false;
  var current = getCurrentConference();
  if(!current) return;
  var result = findRoomByIdInHouses(current.houses || [], roomId);
  if(!result){
    renderActiveRoomsManager();
    return;
  }
  if(checked){
    if(result.room.closed){
      alert('لا يمكن تنشيط غرفة مغلقة');
      renderActiveRoomsManager();
      return;
    }
    var prepared = prepareAccommodationDisplayedRoomIds(current, [roomId], true);
    if(!prepared.ok){ renderActiveRoomsManager(); return; }
    commitAccommodationDisplayChange(current, prepared.ids, []);
  }else if(!deactivateAccommodationRoom(roomId)){
    renderActiveRoomsManager();
    return;
  }
  if(!save())return false;
  addActivityLog(checked?'room_created':'room_deleted',checked?'تم إنشاء الغرفة '+result.room.number:'تم حذف الغرفة '+result.room.number,{section:'accommodation',entityType:'room',entityId:result.room.id});
  renderAccommodation();
  renderActiveRoomsManager();
}

function setAllActiveRoomsForFloor(houseId, floorId, checked){
  if(!requireLocalOnlyAccommodationMutation())return false;
  var current = getCurrentConference();
  var house = getHouseById(houseId);
  var floor = null;
  if(!current || !house) return;
  (house.floors || []).forEach(function(f){ if(!floor && f.id === floorId) floor = f; });
  if(!floor) return;
  var rooms = (floor.rooms || []).filter(function(room){ return !checked || !room.closed; });
  var normalized = prepareAccommodationDisplayedRoomIds(current, [], true);
  if(!normalized.ok) return;
  var active = {};
  normalized.ids.forEach(function(id){ active[id] = true; });
  var affectedRooms = checked ? rooms.filter(function(room){ return !active[room.id]; }) : rooms.filter(function(room){ return !!active[room.id]; });
  var preflight = getAccommodationRoomsPreflight(affectedRooms);
  if(!checked){
    var floorMessage = 'إلغاء تنشيط غرف الدور "' + (floor.name || 'دور غير مسمى') + '"؟ عدد الغرف المتأثرة ' + preflight.roomCount + '، منها ' + preflight.occupiedRoomCount + ' غرفة مشغولة، وبها ' + preflight.guestCount + ' ضيف و' + preflight.childCount + ' طفل، بإجمالي ' + preflight.occupantCount + ' نزيل.';
    if(preflight.occupantCount) floorMessage += ' سيتم مسح بيانات تسكينهم.';
    if(!confirm(floorMessage)) return;
  }
  var prepared = prepareAccommodationDisplayedRoomIds(current, preflight.roomIds, checked);
  if(!prepared.ok) return;
  commitAccommodationDisplayChange(current, prepared.ids, checked ? [] : preflight.occupiedRooms);
  if(!save())return false;
  affectedRooms.forEach(function(room){addActivityLog(checked?'room_created':'room_deleted',checked?'تم إنشاء الغرفة '+room.number:'تم حذف الغرفة '+room.number,{section:'accommodation',entityType:'room',entityId:room.id})});
  renderAccommodation();
  renderActiveRoomsManager();
}

function setAllActiveRoomsForHouse(checked){
  if(!requireLocalOnlyAccommodationMutation())return false;
  var current = getCurrentConference();
  var house = getHouseById(activeRoomsManager.houseId);
  if(!current || !house) return;
  var rooms = [];
  (house.floors || []).forEach(function(floor){
    (floor.rooms || []).forEach(function(room){
      if(!checked || !room.closed) rooms.push(room);
    });
  });
  var normalized = prepareAccommodationDisplayedRoomIds(current, [], true);
  if(!normalized.ok) return;
  var active = {};
  normalized.ids.forEach(function(id){ active[id] = true; });
  var affectedRooms = checked ? rooms.filter(function(room){ return !active[room.id]; }) : rooms.filter(function(room){ return !!active[room.id]; });
  var preflight = getAccommodationRoomsPreflight(affectedRooms);
  if(!checked){
    var houseMessage = 'إلغاء تنشيط غرف البيت "' + (house.name || 'بيت غير مسمى') + '"؟ عدد الغرف ' + preflight.roomCount + '، منها ' + preflight.occupiedRoomCount + ' غرفة مشغولة، وبها ' + preflight.guestCount + ' ضيف و' + preflight.childCount + ' طفل، بإجمالي ' + preflight.occupantCount + ' نزيل.';
    if(preflight.occupantCount) houseMessage += ' سيتم مسح بيانات تسكينهم.';
    if(!confirm(houseMessage)) return;
  }
  var prepared = prepareAccommodationDisplayedRoomIds(current, preflight.roomIds, checked);
  if(!prepared.ok) return;
  commitAccommodationDisplayChange(current, prepared.ids, checked ? [] : preflight.occupiedRooms);
  if(!save())return false;
  affectedRooms.forEach(function(room){addActivityLog(checked?'room_created':'room_deleted',checked?'تم إنشاء الغرفة '+room.number:'تم حذف الغرفة '+room.number,{section:'accommodation',entityType:'room',entityId:room.id})});
  renderAccommodation();
  renderActiveRoomsManager();
}

function bindRoomSheetSwipeToClose(){
  var modal=ge('roomModal'),header=modal&&modal.querySelector('.room-modal-header'),sheet=modal&&modal.querySelector('.room-command-center');
  if(!header||!sheet||header.__sheetSwipeBound)return false;
  header.__sheetSwipeBound=true;
  var startY=null,delta=0;
  function mobile(){return typeof window.matchMedia==='function'&&window.matchMedia('(max-width:600px)').matches;}
  header.addEventListener('touchstart',function(event){if(!mobile()||!event.touches||event.touches.length!==1)return;startY=event.touches[0].clientY;delta=0;sheet.style.transition='none';},{passive:true});
  header.addEventListener('touchmove',function(event){if(startY===null)return;delta=Math.max(0,event.touches[0].clientY-startY);sheet.style.transform='translateY('+delta+'px)';},{passive:true});
  header.addEventListener('touchend',function(){
    if(startY===null)return;
    var shouldClose=delta>90;
    startY=null;sheet.style.transition='transform .2s ease';sheet.style.transform='';
    if(shouldClose)closeRM();
  });
  return true;
}
function closeRM(){
  var modal=ge('roomModal');
  if(modal)modal.style.display='none';
  resetCanonicalAccommodationRoomDetails();
  document.removeEventListener('pointerdown',handleCanonicalAccommodationRoomFilterDismiss,true);document.removeEventListener('keydown',handleCanonicalAccommodationRoomFilterDismiss,true);
  // Closing the room editor returns to the accommodation workspace origin.
  // Do not preserve the modal/body scroll position from the long room editor.
  requestAnimationFrame(function(){
    var workspace=ge('conferenceWorkspace')||ge('applicationBody');
    if(workspace&&typeof workspace.scrollTo==='function')workspace.scrollTo({top:0,left:0,behavior:'instant'});
    if(typeof window.scrollTo==='function')window.scrollTo({top:0,left:0,behavior:'instant'});
  });
}
// ═══════════════════════════════════════════════════════
// TAB 1: TRANSPORTS
// ═══════════════════════════════════════════════════════
function renderTransports(){
  var current = getCurrentConference();
  if (!current) {
    ge('tab1').innerHTML = '<div class="transport-empty-state transport-empty-state-standalone">'+accommodationIcon('bus')+'<strong>لا توجد بيانات مؤتمر جاهزة حالياً.</strong></div>';
    return;
  }
  var canonicalTransport=isCanonicalTransportConference(current);
  var canonicalState=canonicalTransport&&window.CanonicalConferenceTransport.getState(current.id);
  if(canonicalTransport&&!canonicalState){
    ge('tab1').innerHTML='<div class="transport-empty-state transport-empty-state-standalone"><strong>جاري تحميل بيانات المواصلات…</strong></div>';
    var requestedConferenceId=String(current.id);
    window.CanonicalConferenceTransport.hydrate(requestedConferenceId).then(function(){var active=getCurrentConference();if(active&&String(active.id)===requestedConferenceId&&currentTab===1)renderTransports();},function(){var active=getCurrentConference();if(active&&String(active.id)===requestedConferenceId&&currentTab===1)ge('tab1').innerHTML='<div class="transport-empty-state transport-empty-state-standalone"><strong>تعذر تحميل بيانات المواصلات المعتمدة.</strong></div>';});
    return;
  }
  var transports = getConferenceTransportVehicles(current);
  var canEditTransport=canonicalTransport?!!canonicalState.canManage:canEditCurrentConferenceData();
  var totalSeats=0,totalUsed=0;
  transports.forEach(function(transport){
    totalSeats+=transport.capacity;
    (transport.seats||[]).forEach(function(seat){
      if(seat.name&&seat.type!=='child_shared'&&seat.type!=='infant')totalUsed++;
    });
  });
  var totalAvailable=Math.max(0,totalSeats-totalUsed);
  var totalUnassigned=unassigned('').length;
  var h='<div class="transport-dashboard">';
  h+='<section class="transport-stats" aria-label="إحصائيات المواصلات">';
  h+='<article class="transport-stat transport-stat-primary"><span class="transport-stat-icon">'+accommodationIcon('bus')+'</span><div><strong>'+transports.length+'</strong><span>وسائل النقل</span></div></article>';
  h+='<article class="transport-stat transport-stat-primary"><span class="transport-stat-icon">'+accommodationIcon('building')+'</span><div><strong>'+totalSeats+'</strong><span>إجمالي المقاعد</span></div></article>';
  h+='<article class="transport-stat transport-stat-success"><span class="transport-stat-icon">'+accommodationIcon('user')+'</span><div><strong>'+totalUsed+'</strong><span>المقاعد المشغولة</span></div></article>';
  h+='<article class="transport-stat transport-stat-success"><span class="transport-stat-icon">'+accommodationIcon('checkCircle')+'</span><div><strong>'+totalAvailable+'</strong><span>المقاعد المتاحة</span></div></article>';
  h+='<article class="transport-stat transport-stat-warning"><span class="transport-stat-icon">'+accommodationIcon('users')+'</span><div><strong>'+totalUnassigned+'</strong><span>غير الموزعين على وسائل النقل</span></div></article>';
  h+='</section>';
  h+='<section class="transport-toolbar no-print"><div class="transport-toolbar-title"><span>'+accommodationIcon('bus')+'</span><div><strong>إدارة المواصلات</strong><small>وسائل النقل وتوزيع المقاعد</small></div></div>';
  if(canEditTransport){
    h+='<div class="transport-toolbar-actions">';
    if(transports.length) h+='<button class="btn transport-action-secondary" onclick="openBulkAssign()">'+accommodationIcon('users')+'<span>تسكين جماعي</span></button>';
    h+='<button class="btn transport-action-primary" onclick="openTM(null)">'+accommodationIcon('plus')+'<span>إضافة وسيلة</span></button>';
    h+='</div>';
  }
  if(!canEditTransport){
    h+='<div class="transport-permission-notice" role="status">إدارة المواصلات غير متاحة لهذا الحساب في المؤتمر الحالي. يتطلب إنشاء وتعديل وسائل النقل صلاحية conference.transport.manage. يمكن عرض البيانات الحالية فقط.</div>';
  }
  h+='</section>';
  h+='<section class="transport-vehicles-workspace">';
  if(!transports.length){
    h+='<div class="transport-empty-state">'+accommodationIcon('bus')+'<strong>لا توجد وسائل مواصلات</strong><span>'+(canEditTransport?'أضف وسيلة نقل لبدء توزيع المشاركين على المقاعد.':'لا توجد وسائل مسجلة حاليًا. إنشاء الوسائل يتطلب صلاحية إدارة المواصلات.')+'</span>';
    if(canEditTransport)h+='<button class="btn transport-action-primary" onclick="openTM(null)">'+accommodationIcon('plus')+'<span>إضافة وسيلة</span></button>';
    h+='</div>';
  }
  transports.forEach(function(t){
    var realSeats = [], sharedKids = [];
    (t.seats || []).forEach(function(s) {
      if (s.name) {
        if (s.type !== 'child_shared' && s.type !== 'infant') {
          realSeats.push(s);
        } else {
          sharedKids.push(s);
        }
      }
    });
    // also collect riders stored on parent seats
    var riderList=[];
    t.seats.forEach(function(s){if(s.riders&&s.riders.length)s.riders.forEach(function(r,riderIndex){riderList.push({r:getTransportRiderData(r),riderIndex:riderIndex,parentSeat:s.seat,parentName:s.name})})});
    var used=realSeats.length;
    var available=Math.max(0,t.capacity-used);
    var occupancyPercent=t.capacity?Math.min(100,Math.round((used/t.capacity)*100)):0;
    var occupancyState=available===0?'full':available<=Math.max(2,Math.ceil(t.capacity*.15))?'near':'available';
    var occupancyText=occupancyState==='full'?'مكتمل':occupancyState==='near'?'قارب على الامتلاء':'متاح';
    h+='<article class="transport-vehicle-card transport-capacity-'+occupancyState+'">';
    h+='<header class="transport-vehicle-header"><span class="transport-vehicle-icon">'+accommodationIcon('bus')+'</span><div class="transport-vehicle-heading"><strong>'+esc(t.name)+'</strong><span>'+used+' / '+t.capacity+' كرسي</span></div><div class="transport-vehicle-status"><span class="transport-status-badge">'+occupancyText+'</span><small>المتاح: '+available+'</small></div>';
    if(canEditTransport)h+='<button class="btn transport-vehicle-edit" onclick="openTM(\''+t.id+'\')" aria-label="تعديل وسيلة النقل">'+accommodationIcon('settings')+'<span>تعديل</span></button>';
    h+='</header>';
    h+='<div class="transport-capacity-summary"><div><span>إشغال المقاعد</span><strong>'+occupancyPercent+'%</strong></div><div class="transport-capacity-track"><span style="width:'+occupancyPercent+'%"></span></div></div>';
    h+='<section class="transport-seat-section"><div class="transport-section-title"><div><span>'+accommodationIcon('bus')+'</span><strong>خريطة المقاعد</strong></div><div class="transport-seat-legend"><span class="is-empty">فارغ</span><span class="is-occupied">مشغول</span><span class="is-child">طفل</span><span class="is-shared">مشارك</span></div></div>';
    h+='<div class="seat-grid transport-seat-grid">';
    t.seats.forEach(function(s){
      var riders=s.riders&&s.riders.length?s.riders:[];
      var cls='seat'+(s.name?s.type==='child_seat'?' ch':s.type==='child_shared'||s.type==='infant'?' shared':' occ':'');
      var stateText=!s.name?'فارغ':s.type==='child_seat'?'طفل':s.type==='child_shared'||s.type==='infant'?'مشارك':'مشغول';
      var seatIcon=!s.name?'circle':s.type==='child_shared'||s.type==='infant'?'users':'user';
      var show=s.name?s.name.split(' ')[0]:'';
      h+='<div class="'+cls+' transport-seat" '+(canEditTransport?'onclick="openSM(\''+t.id+'\','+s.seat+')" ':'')+'title="'+(s.name||'فارغ')+(riders.length?' + '+riders.map(function(r){return getTransportRiderData(r).name}).join(', '):'')+'">';
      h+='<div class="transport-seat-head"><strong>'+s.seat+'</strong><span>'+accommodationIcon(seatIcon)+'</span></div><small>'+stateText+'</small>';
      if(show)h+='<span class="transport-seat-name">'+esc(show)+'</span>';
      if(riders.length)h+='<b class="transport-seat-linked">'+accommodationIcon('users')+' '+riders.length+'</b>';
      h+='</div>';
    });
    h+='</div></section>';
    if(sharedKids.length||riderList.length){
      h+='<section class="transport-shared-summary"><div class="transport-section-title"><div><span>'+accommodationIcon('users')+'</span><strong>الأطفال المشاركون</strong></div><small>لا يُحتسب لهم كرسي مستقل</small></div><div class="transport-shared-list">';
      sharedKids.forEach(function(s){h+='<span>'+accommodationIcon('users')+'<strong>'+esc(s.name)+'</strong><small>'+esc(formatTransportSeatLabel(s.note)||'مع ولي الأمر')+'</small></span>'});
      riderList.forEach(function(x){h+='<span>'+accommodationIcon('users')+'<strong>'+esc(x.r.name)+'</strong><small>مع '+esc(x.parentName||'المرافق')+' — كرسي '+x.parentSeat+'</small></span>'});
      h+='</div></section>';
    }
    if(used>0||sharedKids.length||riderList.length){
      h+='<section class="transport-passenger-section"><div class="transport-section-title"><div><span>'+accommodationIcon('users')+'</span><strong>تفاصيل الركاب</strong></div></div><div class="transport-passenger-list"><div class="transport-passenger-head"><span>الكرسي</span><span>الاسم</span><span>الغرفة</span><span>النوع</span>'+(canEditTransport?'<span>الإجراءات</span>':'')+'</div>';
      var occupiedSeats = [];
      (t.seats || []).forEach(function(s) {
        if (s.name && s.type !== 'child_shared' && s.type !== 'infant') {
          occupiedSeats.push(s);
        }
      });
      occupiedSeats.forEach(function(s){
        h+='<div class="transport-passenger-row"><b data-label="الكرسي">'+s.seat+'</b><span data-label="الاسم">'+esc(s.name)+(s.type==='child_seat'&&!s.personId?' <small class="transport-manual-badge">اسم يدوي</small>':'')+'</span><span data-label="الغرفة">'+esc(s.room)+'</span><span data-label="النوع"><i class="transport-passenger-type '+(s.type==='child_seat'?'is-child':'is-adult')+'">'+(s.type==='child_seat'?'طفل — كرسي مستقل':'بالغ')+'</i></span>';
        if(canEditTransport)h+='<span data-label="الإجراءات"><div class="transport-rider-actions"><button class="btn transport-row-edit" onclick="openSM(\''+t.id+'\','+s.seat+')">'+accommodationIcon('settings')+'<span>تعديل</span></button><button class="btn transport-row-delete" onclick="removeTransportSeatRider(\''+t.id+'\','+s.seat+',null)">'+accommodationIcon('close')+'<span>حذف</span></button></div></span>';
        h+='</div>';
      });
      sharedKids.forEach(function(s){
        h+='<div class="transport-passenger-row is-shared"><b data-label="الكرسي">'+s.seat+'</b><span data-label="الاسم">'+esc(s.name)+(!s.personId?' <small class="transport-manual-badge">اسم يدوي</small>':'')+'</span><span data-label="الغرفة">'+esc(s.room)+'</span><span data-label="النوع"><i class="transport-passenger-type is-shared">طفل مشارك — '+esc(formatTransportSeatLabel(s.note))+'</i></span>';
        if(canEditTransport)h+='<span data-label="الإجراءات"><div class="transport-rider-actions"><button class="btn transport-row-edit" onclick="openSM(\''+t.id+'\','+s.seat+')">'+accommodationIcon('settings')+'<span>تعديل</span></button><button class="btn transport-row-delete" onclick="removeTransportSeatRider(\''+t.id+'\','+s.seat+',null)">'+accommodationIcon('close')+'<span>حذف</span></button></div></span>';
        h+='</div>';
      });
      riderList.forEach(function(item){
        var riderEditHandler=item.r.type==='child_shared'?'openTransportRiderEditor(\''+t.id+'\','+item.parentSeat+','+item.riderIndex+')':'openSM(\''+t.id+'\','+item.parentSeat+')';
        h+='<div class="transport-passenger-row is-shared"><b data-label="الكرسي">'+item.parentSeat+'</b><span data-label="الاسم">'+esc(item.r.name)+(!item.r.personId?' <small class="transport-manual-badge">اسم يدوي</small>':'')+'</span><span data-label="الغرفة">'+esc(item.r.room||'')+'</span><span data-label="النوع"><i class="transport-passenger-type is-shared">طفل مشارك مع '+esc(item.parentName||'المرافق')+'</i></span>';
        if(canEditTransport)h+='<span data-label="الإجراءات"><div class="transport-rider-actions"><button class="btn transport-row-edit" onclick="'+riderEditHandler+'">'+accommodationIcon('settings')+'<span>تعديل</span></button><button class="btn transport-row-delete" onclick="removeTransportSeatRider(\''+t.id+'\','+item.parentSeat+','+item.riderIndex+')">'+accommodationIcon('close')+'<span>حذف</span></button></div></span>';
        h+='</div>';
      });
      h+='</div></section>';
    }
    h+='</article>';
  });
  h+='</section></div>';
  ge('tab1').innerHTML=h;
}

// ── Transport Modal ──────────────────────────────────────
function openTM(id){
  var current = getCurrentConference();
  var transports = getConferenceTransportVehicles(current);
  editTransId=id;ge('delTransBtn').style.display=id?'block':'none';
  if(id){
    var t = null;
    for (var i = 0; i < transports.length; i++) {
      if (transports[i].id === id) { t = transports[i]; break; }
    }
    if (!t) return;
    ge('tmTitle').textContent='✏️ '+t.name;ge('t_name').value=t.name;ge('t_icon').value=t.icon;ge('t_cap').value=t.capacity;
  }
  else{ge('tmTitle').textContent='➕ وسيلة جديدة';ge('t_name').value='';ge('t_icon').value='🚌';ge('t_cap').value='';}
  ge('transportModal').style.display='flex';
}
function closeTM(){ge('transportModal').style.display='none'}
function saveTransport(){
  var current=getCurrentConference();
  if(!isCanonicalTransportConference(current))return false;
  var state=window.CanonicalConferenceTransport.getState(current.id);
  if(!state||!state.canManage){showToast('ليست لديك صلاحية إدارة المواصلات','error');return false;}
  var transports=getConferenceTransportVehicles(current);
  var name=ge('t_name').value.trim(),icon=ge('t_icon').value,cap=parseInt(ge('t_cap').value,10);
  if(!name){alert('أدخل الاسم');return false;}
  if(!cap||cap<1||cap>300){alert('العدد 1-300');return false;}
  var existing=editTransId&&transports.find(function(item){return item.id===editTransId;});
  if(editTransId&&!existing){showToast('وسيلة المواصلات لم تعد متاحة','error');return false;}
  var removeOverflow=false;
  if(existing&&cap<existing.capacity){
    var overflow=(existing.seats||[]).filter(function(seat){return seat.seat>cap&&seat.name;});
    if(overflow.length&&!confirm('تقليل السعة سيحذف '+overflow.length+' مقعد مشغول. سيتم حذف بيانات الركاب الموجودين عليها. هل تريد المتابعة؟'))return false;
    removeOverflow=overflow.length>0;
  }
  var conferenceId=String(current.id);
  window.CanonicalConferenceTransport.mutateVehicle(conferenceId,{operation:existing?'update':'create',vehicleId:existing&&existing.id,expectedRevision:existing&&existing.revision,name:name,icon:icon,capacity:cap,position:existing?existing.position:transports.length,removeOverflow:removeOverflow}).then(function(){
    var active=getCurrentConference();if(!active||String(active.id)!==conferenceId)return;
    closeTM();if(currentTab===1)renderTransports();showToast(existing?'✅ تم التعديل':'✅ أُضيفت '+name);
  },function(){showToast('تعذر حفظ وسيلة المواصلات','error');});
  return false;
}
function deleteTransport(){
  var current=getCurrentConference();
  if(!isCanonicalTransportConference(current))return false;
  var state=window.CanonicalConferenceTransport.getState(current.id);
  if(!state||!state.canManage){showToast('ليست لديك صلاحية إدارة المواصلات','error');return false;}
  var t=getConferenceTransportVehicles(current).find(function(item){return item.id===editTransId;});
  if(!t||!confirm('حذف '+t.name+'؟'))return false;
  var conferenceId=String(current.id);
  window.CanonicalConferenceTransport.mutateVehicle(conferenceId,{operation:'delete',vehicleId:t.id,expectedRevision:t.revision,removeOverflow:false}).then(function(){
    var active=getCurrentConference();if(!active||String(active.id)!==conferenceId)return;
    closeTM();if(currentTab===1)renderTransports();showToast('🗑️ تم حذف وسيلة المواصلات','error');
  },function(){showToast('تعذر حذف وسيلة المواصلات','error');});
  return false;
}
// ── Seat Modal ───────────────────────────────────────────
var editSeatRiderIndex = null;
var seatManualSharedChildren = [];
var canonicalSeatSavePending = false;

function normalizeTransportSeatNumber(value){
  var match = String(value === undefined || value === null ? '' : value).match(/\d+/);
  return match ? parseInt(match[0], 10) : null;
}

function formatTransportSeatLabel(value){
  var seatNumber = normalizeTransportSeatNumber(value);
  return seatNumber === null ? '' : 'كرسي ' + seatNumber;
}

function getAvailableTransportSeats(transport,options){
  options=options||{};
  var allowed={};
  (options.allowedSeatNumbers||[]).forEach(function(value){
    var seatNumber=normalizeTransportSeatNumber(value);
    if(seatNumber!==null)allowed[seatNumber]=true;
  });
  var excluded={};
  (options.excludedSeatNumbers||[]).forEach(function(value){
    var seatNumber=normalizeTransportSeatNumber(value);
    if(seatNumber!==null)excluded[seatNumber]=true;
  });
  var adultSeatNumber=normalizeTransportSeatNumber(options.adultSeatNumber);
  return ((transport&&transport.seats)||[]).filter(function(seat){
    var seatNumber=normalizeTransportSeatNumber(seat.seat);
    if(seatNumber===null||seatNumber===adultSeatNumber||excluded[seatNumber])return false;
    return !seat.name||allowed[seatNumber];
  }).map(function(seat){return normalizeTransportSeatNumber(seat.seat);}).sort(function(a,b){return a-b;});
}

function buildAvailableTransportSeatOptions(seatNumbers,selectedValue){
  var selectedSeat=normalizeTransportSeatNumber(selectedValue);
  var h='<option value="">'+(seatNumbers.length?'اختر كرسيًا متاحًا':'لا توجد كراسٍ متاحة')+'</option>';
  seatNumbers.forEach(function(seatNumber){
    h+='<option value="'+seatNumber+'" '+(seatNumber===selectedSeat?'selected':'')+'>'+esc(formatTransportSeatLabel(seatNumber))+'</option>';
  });
  return h;
}

function getTransportRiderData(rider){
  return rider && rider.r ? rider.r : (rider || {});
}

function getTransportById(transportId){
  var current = getCurrentConference();
  var found = null;
  getConferenceTransportVehicles(current).forEach(function(transport){ if(transport.id === transportId) found = transport; });
  return found;
}

function renderSeatGuardianOptions(selectedSeatNumber){
  var select = ge('s_guardian_select');
  var transport = getTransportById(editSeatTransId);
  if(!select || !transport) return;
  select.innerHTML = '<option value="">— اختر المرافق —</option>';
  (transport.seats || []).forEach(function(seat){
    if(!seat.name || seat.type !== 'adult') return;
    var option = document.createElement('option');
    option.value = seat.seat;
    option.textContent = seat.name + ' — ' + formatTransportSeatLabel(seat.seat);
    if(normalizeTransportSeatNumber(selectedSeatNumber) === seat.seat) option.selected = true;
    select.appendChild(option);
  });
}

function getSharedRiderGuardianSeat(rider, fallbackSeatNumber){
  return normalizeTransportSeatNumber(rider.guardianSeat || rider.note || fallbackSeatNumber);
}


function renderManualSharedChildren(){
  var container = ge('s_manual_children_list');
  if(!container) return;
  var h = '';
  seatManualSharedChildren.forEach(function(child,index){
    var mode=child.mode==='independent'?'independent':'shared';
    h += '<div class="transport-manual-child transport-child-assignment-row">'
      +'<input class="transport-child-name" value="'+esc(child.name)+'" aria-label="اسم الطفل" onchange="updateManualSharedChild('+index+',\'name\',this.value)">'
      +'<small>اسم يدوي</small>'
      +'<select class="transport-child-mode" aria-label="طريقة الجلوس" onchange="updateManualSharedChild('+index+',\'mode\',this.value)"><option value="shared" '+(mode==='shared'?'selected':'')+'>مع المرافق</option><option value="independent" '+(mode==='independent'?'selected':'')+'>كرسي مستقل</option></select>'
      +'<select class="transport-child-seat-number" data-manual-index="'+index+'" style="display:'+(mode==='independent'?'':'none')+'" onchange="updateManualSharedChild('+index+',\'seatNumber\',this.value)">'+buildAvailableTransportSeatOptions(child.seatNumber?[normalizeTransportSeatNumber(child.seatNumber)]:[],child.seatNumber)+'</select>'
      +'<button type="button" class="btn btn-red btn-sm" onclick="removeManualSharedChildFromSeat('+index+')">حذف</button></div>';
  });
  container.innerHTML = h;
}

function updateManualSharedChild(index,field,value){
  var child=seatManualSharedChildren[index];
  if(!child)return;
  child[field]=field==='name'?String(value).trim():value;
  if(field==='mode'&&value!=='independent')child.seatNumber='';
  if(field==='mode')renderManualSharedChildren();
  refreshAdultChildSeatSelectors();
}

function addManualSharedChildToSeat(){
  var input = ge('s_manual_child_name');
  var name = input ? input.value.trim() : '';
  if(!name) return;
  var current=getCurrentConference();
  if(isCanonicalTransportConference(current)){
    var duplicateCanonical=seatManualSharedChildren.some(function(child){return child.name===name;});
    if(duplicateCanonical){alert('هذا الطفل مضاف بالفعل');return false;}
    seatManualSharedChildren.push({name:name,mode:'shared',seatNumber:''});input.value='';renderManualSharedChildren();refreshAdultChildSeatSelectors();return true;
  }
  var duplicate = seatManualSharedChildren.some(function(child){ return child.name === name; });
  if(!duplicate) ge('s_shared_children_list').querySelectorAll('.s-shared-child:checked').forEach(function(checkbox){ if(checkbox.getAttribute('data-name') === name) duplicate = true; });
  if(duplicate){ alert('هذا الطفل مضاف بالفعل'); return; }
  seatManualSharedChildren.push({name:name,mode:'shared',seatNumber:''});
  input.value = '';
  renderManualSharedChildren();
  refreshAdultChildSeatSelectors();
}

function removeManualSharedChildFromSeat(index){
  seatManualSharedChildren.splice(index,1);
  renderManualSharedChildren();
  refreshAdultChildSeatSelectors();
}

function getSeatEditorPersonId(name){
  var current=getCurrentConference();
  if(!isCanonicalTransportConference(current))return '';
  var match=getConferenceOperationalResidents(current).all.filter(function(person){
    return !person.isChild&&person.name===name;
  });
  return match.length===1?String(match[0].participationId||''):'';
}

function isSharedChildAssignedToTransport(child, excludedTransportId, excludedSeatNumber){
  var current = getCurrentConference();
  var assigned = false;
  getConferenceTransportVehicles(current).some(function(transport){
    return (transport.seats || []).some(function(seat){
      if(transport.id === excludedTransportId && seat.seat === excludedSeatNumber) return false;
      if(seat.name && (seat.type === 'child_shared' || seat.type === 'infant')){
        if(child.personId && seat.personId) assigned = child.personId === seat.personId;
        else assigned = seat.name === child.name;
        if(assigned) return true;
      }
      return (seat.riders || []).some(function(storedRider){
        var rider = getTransportRiderData(storedRider);
        if(child.personId && rider.personId) return child.personId === rider.personId;
        return rider.name === child.name;
      });
    });
  });
  return assigned;
}

function getEligibleSharedChildren(guardianPersonId, guardianName, excludedTransportId, excludedSeatNumber){
  var children = [];
  var seen = {};
  var current=getCurrentConference();
  if(isCanonicalTransportConference(current)){
    activeGuests().children.forEach(function(person){
      if((person.guardianParticipationId!==guardianPersonId&&person.guardianPersonId!==guardianPersonId)||person.guardianParticipationStatus!=='active')return;
      var child={name:person.name||'',room:person.room||'',personId:person.personId||'',participationId:person.participationId,guardianPersonId:person.guardianPersonId||'',guardianParticipationId:person.guardianParticipationId};
      if(!isSharedChildAssignedToTransport(child,excludedTransportId,excludedSeatNumber))children.push(child);
    });
    return children;
  }
  getAllRooms().forEach(function(room){
    if(room.closed) return;
    getConferenceRoomPeopleOnDay(room,undefined,current).filter(function(person){return person.isChild;}).forEach(function(child){
      if(child.guardianParticipationStatus&&child.guardianParticipationStatus!=='active')return;
      var linked = guardianPersonId && child.guardianPersonId
        ? child.guardianPersonId === guardianPersonId
        : (!child.guardianPersonId && (child.guardianFullName||child.guardian) === guardianName);
      if(!linked || isSharedChildAssignedToTransport(child, excludedTransportId, excludedSeatNumber)) return;
      var childKey = child.personId || child.name;
      if(seen[childKey]) return;
      seen[childKey] = true;
      children.push({ name: child.name, room: room.number, personId: child.personId || '', guardianPersonId: child.guardianPersonId || '' });
    });
  });
  return children;
}

function transportChildMatches(left,right){
  if(left.personId&&right.personId)return left.personId===right.personId;
  return !!left.name&&left.name===right.name;
}

function getAdultLinkedChildAssignments(transport,adultSeat){
  var linked=[];
  if(!transport||!adultSeat)return linked;
  (adultSeat.riders||[]).forEach(function(storedRider,index){
    var child=getTransportRiderData(storedRider);
    if(child.type!=='child_shared')return;
    var belongs=false;
    if(adultSeat.participationId&&child.guardianParticipationId)belongs=adultSeat.participationId===child.guardianParticipationId;
    else if(adultSeat.personId&&child.guardianPersonId)belongs=adultSeat.personId===child.guardianPersonId;
    else if(child.guardianSeat!==undefined&&child.guardianSeat!==null)belongs=normalizeTransportSeatNumber(child.guardianSeat)===adultSeat.seat;
    else if(child.guardianName)belongs=child.guardianName===adultSeat.name;
    else belongs=true;
    if(belongs)linked.push({name:child.name||'',room:child.room||'',personId:child.personId||'',participationId:child.participationId||'',guardianPersonId:child.guardianPersonId||'',guardianParticipationId:child.guardianParticipationId||null,mode:'shared',seatNumber:'',riderIndex:index});
  });
  (transport.seats||[]).forEach(function(seat){
    if(seat===adultSeat||!seat.name||seat.type!=='child_seat')return;
    var belongs=false;
    if(adultSeat.participationId&&seat.guardianParticipationId)belongs=adultSeat.participationId===seat.guardianParticipationId;
    else if(adultSeat.personId&&seat.guardianPersonId)belongs=adultSeat.personId===seat.guardianPersonId;
    else if(seat.guardianSeat!==undefined&&seat.guardianSeat!==null)belongs=normalizeTransportSeatNumber(seat.guardianSeat)===adultSeat.seat;
    else if(seat.guardianName)belongs=seat.guardianName===adultSeat.name;
    if(belongs)linked.push({name:seat.name,room:seat.room||'',personId:seat.personId||'',participationId:seat.participationId||'',guardianPersonId:seat.guardianPersonId||'',guardianParticipationId:seat.guardianParticipationId||null,mode:'independent',seatNumber:seat.seat,sourceSeat:seat});
  });
  return linked;
}

function refreshAdultChildSeatSelectors(){
  var section=ge('s_shared_children_section');
  if(!section||ge('s_type').value!=='adult')return;
  var transport=getTransportById(editSeatTransId);
  var adultSeat=transport?(transport.seats||[]).find(function(seat){return seat.seat===editSeatNum;}):null;
  if(!transport||!adultSeat)return;
  var allowed=getAdultLinkedChildAssignments(transport,adultSeat).filter(function(child){return child.mode==='independent';}).map(function(child){return child.seatNumber;});
  var selectors=Array.prototype.slice.call(section.querySelectorAll('.transport-child-seat-number'));
  var reservations={};
  selectors.forEach(function(select){
    var row=select.closest('.transport-child-assignment-row');
    var checkbox=row.querySelector('.s-shared-child');
    var mode=row.querySelector('.transport-child-mode');
    var active=(!checkbox||checkbox.checked)&&mode&&mode.value==='independent';
    var seatNumber=active?normalizeTransportSeatNumber(select.value):null;
    if(seatNumber!==null)reservations[seatNumber]=(reservations[seatNumber]||0)+1;
  });
  selectors.forEach(function(select){
    var row=select.closest('.transport-child-assignment-row');
    var checkbox=row.querySelector('.s-shared-child');
    var mode=row.querySelector('.transport-child-mode');
    var active=(!checkbox||checkbox.checked)&&mode&&mode.value==='independent';
    var selectedSeat=normalizeTransportSeatNumber(select.value);
    var excluded=[];
    Object.keys(reservations).forEach(function(value){if(normalizeTransportSeatNumber(value)!==selectedSeat)excluded.push(value);});
    var available=getAvailableTransportSeats(transport,{adultSeatNumber:adultSeat.seat,allowedSeatNumbers:allowed,excludedSeatNumbers:excluded});
    select.innerHTML=buildAvailableTransportSeatOptions(available,selectedSeat);
    select.style.display=active?'':'none';select.disabled=!active;
  });
}

function toggleAdultChildAssignmentRow(control){
  var row=control&&control.closest?control.closest('.transport-child-assignment-row'):null;
  if(!row)return;
  var checkbox=row.querySelector('.s-shared-child');
  var mode=row.querySelector('.transport-child-mode');
  var seatInput=row.querySelector('.transport-child-seat-number');
  var show=!!(checkbox&&checkbox.checked&&mode&&mode.value==='independent');
  if(seatInput&&!show)seatInput.value='';
  if(seatInput){seatInput.style.display=show?'':'none';seatInput.disabled=!show;}
  refreshAdultChildSeatSelectors();
}

function renderSeatSharedChildren(){
  var section = ge('s_shared_children_section');
  var list = ge('s_shared_children_list');
  if(!section || !list) return;
  var type = ge('s_type').value;
  if(type !== 'adult'){
    section.style.display = 'none';
    list.innerHTML = '';
    renderManualSharedChildren();
    return;
  }
  section.style.display = '';
  renderManualSharedChildren();
  var guardianName = ge('s_name').value.trim();
  var guardianPersonId = ge('s_person_id').value || getSeatEditorPersonId(guardianName);
  ge('s_person_id').value = guardianPersonId;
  var current = getCurrentConference();
  var transport = null;
  getConferenceTransportVehicles(current).forEach(function(item){ if(item.id === editSeatTransId) transport = item; });
  var seat = transport ? transport.seats.find(function(item){ return item.seat === editSeatNum; }) : null;
  var sameAdult=!!(seat&&seat.name&&(isCanonicalTransportConference(current)?guardianPersonId===seat.participationId:(guardianPersonId&&seat.personId?guardianPersonId===seat.personId:guardianName===seat.name)));
  var linked=sameAdult?getAdultLinkedChildAssignments(transport,seat):[];
  var registeredLinked=[];
  seatManualSharedChildren=[];
  linked.forEach(function(child){
    if(child.personId)registeredLinked.push(child);
    else seatManualSharedChildren.push({name:child.name,mode:child.mode,seatNumber:child.seatNumber||''});
  });
  renderManualSharedChildren();
  if(!guardianName){
    list.innerHTML = '<div class="ui-state modal-empty-state">اختر المرافق أولاً</div>';
    refreshAdultChildSeatSelectors();
    return;
  }
  var children = getEligibleSharedChildren(guardianPersonId, guardianName, editSeatTransId, editSeatNum);
  registeredLinked.forEach(function(linkedChild){
    if(!children.some(function(child){return transportChildMatches(child,linkedChild);})){children.push(linkedChild);}
  });
  if(!children.length){
    list.innerHTML = '<div class="ui-state modal-empty-state">لا يوجد أطفال مرتبطون بهذا المرافق</div>';
    refreshAdultChildSeatSelectors();
    return;
  }
  var h = '';
  children.forEach(function(child){
    var currentChild=null;
    registeredLinked.some(function(item){if(transportChildMatches(item,child)){currentChild=item;return true;}return false;});
    var mode=currentChild&&currentChild.mode==='independent'?'independent':'shared';
    var selectedSeat=currentChild&&currentChild.seatNumber||'';
    h += '<div class="transport-shared-child-option transport-child-assignment-row"><input type="checkbox" class="s-shared-child" data-person-id="'+esc(child.personId)+'" data-participation-id="'+esc(child.participationId||'')+'" data-guardian-person-id="'+esc(child.guardianPersonId)+'" data-name="'+esc(child.name)+'" data-room="'+esc(child.room)+'" '+(currentChild?'checked':'')+' onchange="toggleAdultChildAssignmentRow(this)"> <span><strong>'+esc(child.name)+'</strong><small>'+(child.room?'غرفة '+esc(child.room):'مشارك بالمؤتمر')+'</small></span><select class="transport-child-mode" aria-label="طريقة الجلوس" onchange="toggleAdultChildAssignmentRow(this)"><option value="shared" '+(mode==='shared'?'selected':'')+'>مع المرافق</option><option value="independent" '+(mode==='independent'?'selected':'')+'>كرسي مستقل</option></select><select class="transport-child-seat-number" style="display:'+(currentChild&&mode==='independent'?'':'none')+'" '+(currentChild&&mode==='independent'?'':'disabled')+' onchange="refreshAdultChildSeatSelectors()">'+buildAvailableTransportSeatOptions(selectedSeat?[normalizeTransportSeatNumber(selectedSeat)]:[],selectedSeat)+'</select></div>';
  });
  list.innerHTML = h;
  refreshAdultChildSeatSelectors();
}

function handleSeatPersonInput(){
  ge('s_person_id').value = getSeatEditorPersonId(ge('s_name').value.trim());
  renderSeatSharedChildren();
}

function openSM(transId,seatNum){
  var current = getCurrentConference();
  var transports = getConferenceTransportVehicles(current);
  editSeatTransId=transId;editSeatNum=seatNum;editSeatRiderIndex=null;seatManualSharedChildren=[];
  var t = null;
  for (var i = 0; i < transports.length; i++) { if (transports[i].id === transId) { t = transports[i]; break; } }
  if (!t) return;

  var s = null;
  for (var i = 0; i < t.seats.length; i++) { if (t.seats[i].seat === seatNum) { s = t.seats[i]; break; } }
  if (!s) return;

  ge('smTitle').textContent=t.icon+' '+t.name+' — كرسي '+seatNum;
  var sel=ge('s_pick');sel.innerHTML='<option value="">— اختر —</option>';
  // for child_shared/infant show ALL guests (including assigned) since they share a seat
  var isSharedSeat=s.type==='child_shared'||s.type==='infant';
  var list=isSharedSeat?allGuestsForPick():unassigned(s.participationId||'');
  list.forEach(function(g){
    var opt=document.createElement('option');opt.value=g.participationId||'';opt.textContent=g.name+' (غرفة '+g.room+')';
    opt.dataset.name=g.name;opt.dataset.room=g.room;opt.dataset.child=g.guardianParticipationId?'1':'0';opt.dataset.personId=g.personId||'';opt.dataset.participationId=g.participationId||'';
    if(s.participationId&&s.participationId===g.participationId)opt.selected=true;sel.appendChild(opt);
  });
  ge('s_name').value=s.name||'';ge('s_room').value=s.room||'';ge('s_type').value=s.type||'adult';ge('s_note').value=s.note||'';ge('s_person_id').value=isCanonicalTransportConference(current)?(s.participationId||''):(s.personId||getSeatEditorPersonId(s.name||''));ge('s_child_seat_number').value=seatNum;ge('s_manual_child_name').value='';
  (s.riders||[]).forEach(function(storedRider){var rider=getTransportRiderData(storedRider);if(rider.type==='child_shared'&&!rider.personId&&rider.name)seatManualSharedChildren.push({name:rider.name});});
  toggleSeatNote();ge('clearSeatBtn').style.display=s.name?'block':'none';
  ge('seatModal').style.display='flex';
}
function openTransportRiderEditor(transId,seatNum,riderIndex){
  openSM(transId,seatNum);
  var transport=getTransportById(transId);
  var seat=transport?(transport.seats||[]).find(function(item){return item.seat===seatNum;}):null;
  var rider=seat?getTransportRiderData((seat.riders||[])[riderIndex]):null;
  if(!rider)return;
  editSeatRiderIndex=riderIndex;seatManualSharedChildren=[];
  ge('smTitle').textContent='تعديل الطفل — '+rider.name;
  ge('s_name').value=rider.name||'';ge('s_room').value=rider.room||'';ge('s_person_id').value=isCanonicalTransportConference(getCurrentConference())?(rider.participationId||''):(rider.personId||'');ge('s_type').value=rider.type||'child_shared';ge('s_note').value=rider.note||'';ge('s_child_seat_number').value='';
  Array.prototype.forEach.call(ge('s_pick').options,function(option){option.selected=option.value===rider.participationId;});
  toggleSeatNote();renderSeatGuardianOptions(getSharedRiderGuardianSeat(rider,seatNum));
  ge('clearSeatBtn').style.display='none';
}
function closeSM(){ge('seatModal').style.display='none'}
function pickGuest(){
  var sel=ge('s_pick');var opt=sel.options[sel.selectedIndex];if(!opt||!opt.value)return;
  ge('s_name').value=opt.dataset.name||'';ge('s_room').value=opt.dataset.room||'';ge('s_person_id').value=opt.dataset.participationId||'';
  // auto-set type: child from room children → child_seat by default
  ge('s_type').value=opt.dataset.child==='1'?'child_seat':'adult';
  toggleSeatNote();
}
function renderStandaloneChildSeatOptions(){
  var select=ge('s_child_seat_number');
  var transport=getTransportById(editSeatTransId);
  if(!select||!transport)return;
  var sourceSeat=(transport.seats||[]).find(function(seat){return seat.seat===editSeatNum;});
  var allowed=[];
  if(sourceSeat&&editSeatRiderIndex===null&&sourceSeat.name&&sourceSeat.type==='child_seat')allowed.push(sourceSeat.seat);
  var selectedSeat=normalizeTransportSeatNumber(select.value);
  if(selectedSeat===null&&allowed.length)selectedSeat=allowed[0];
  if(selectedSeat===null&&sourceSeat&&!sourceSeat.name)selectedSeat=sourceSeat.seat;
  var available=getAvailableTransportSeats(transport,{allowedSeatNumbers:allowed});
  select.innerHTML=buildAvailableTransportSeatOptions(available,selectedSeat);
}
function toggleSeatNote(){
  var tp=ge('s_type').value;
  var noteRow=ge('s_note_row');
  var guardianRow=ge('s_guardian_row');
  var childSeatRow=ge('s_child_seat_row');
  noteRow.style.display=tp==='infant'?'block':'none';
  guardianRow.style.display=tp==='child_shared'?'block':'none';
  childSeatRow.style.display=tp==='child_seat'?'block':'none';
  if(tp==='child_shared') renderSeatGuardianOptions(ge('s_guardian_select').value||normalizeTransportSeatNumber(ge('s_note').value)||editSeatNum);
  if(tp==='child_seat') renderStandaloneChildSeatOptions();
  // update label based on type
  var lbl=noteRow.querySelector('label');
  if(lbl){
    if(tp==='infant') lbl.textContent='رقم كرسي المرافق (الرضيع يجلس معه — لا يُحتسب كرسي)';
    else lbl.textContent='اسم ولي الأمر / رقم كرسيه';
  }
  // change note placeholder
  var noteInp=ge('s_note');
  if(noteInp){
    if(tp==='infant'){
      var normalizedSeat = normalizeTransportSeatNumber(noteInp.value);
      noteInp.type='number';noteInp.min='1';noteInp.placeholder='مثال: 5';noteInp.value=normalizedSeat===null?'':normalizedSeat;
    }else{
      noteInp.type='text';noteInp.removeAttribute('min');noteInp.placeholder='اسم ولي الأمر / رقم كرسيه';
    }
  }
  renderSeatSharedChildren();
}

function ensureCanonicalGuardianChildAccommodation(current,guardianParticipationId,childDraft){
  var integration=window.PlatformIntegration,name=String(childDraft.name||'').trim(),state=integration.getConferenceParticipationState(current.id),matches=(state&&state.items||[]).filter(function(item){return item.status==='active'&&normalizePersonKey(item.person&&item.person.fullName||'')===normalizePersonKey(name);});
  if(matches.length>1)return Promise.reject({code:'CANONICAL_CHILD_NAME_AMBIGUOUS'});
  return integration.searchConferencePeople(current.id,name,20).then(function(items){var exact=(items||[]).filter(function(item){return normalizePersonKey(item.fullName||'')===normalizePersonKey(name);});if(exact.length>1)throw {code:'CANONICAL_CHILD_NAME_AMBIGUOUS'};return integration.assignConferenceAccommodation(current.id,{roomId:String(childDraft.roomId||''),guardianParticipationId:String(guardianParticipationId||''),childPersonId:matches.length?matches[0].personId:(exact.length?exact[0].personId:null),childFullName:matches.length||exact.length?null:name,operationId:childDraft.operationId||null,bedType:childDraft.bedType==='base'?'base':childDraft.bedType==='extra'?'extra':'shared'});}).then(function(){return hydrateCanonicalConferenceParticipations(current.id,{silent:true});}).then(function(){var refreshed=integration.getConferenceParticipationState(current.id),child=(refreshed&&refreshed.items||[]).filter(function(item){return item.status==='active'&&normalizePersonKey(item.person&&item.person.fullName||'')===normalizePersonKey(name)&&String(item.guardianParticipationId||'')===String(guardianParticipationId);});if(child.length!==1)throw {code:'CANONICAL_CHILD_PARTICIPATION_UNRESOLVED'};return child[0];});
}

function saveSeat(){
  var current = getCurrentConference();
  var transports = getConferenceTransportVehicles(current);
  var name=ge('s_name').value.trim();var type=ge('s_type').value;var note=ge('s_note').value.trim();
  var t = null;
  for (var i = 0; i < transports.length; i++) { if (transports[i].id === editSeatTransId) { t = transports[i]; break; } }
  if (!t) return;

  if(isCanonicalTransportConference(current)){
    if(canonicalSeatSavePending)return false;
    var conferenceId=String(current.id);
    var transportState=window.CanonicalConferenceTransport.getState(conferenceId);
    if(!transportState||!transportState.canManage){showToast('ليست لديك صلاحية إدارة المواصلات','error');return false;}
    if(!name){alert('أدخل الاسم');return false;}
    var sourceSeat=(t.seats||[]).find(function(item){return item.seat===editSeatNum;});
    var selectedParticipationId=ge('s_person_id').value||sourceSeat&&sourceSeat.participationId||'';
    var eligibleResident=getConferenceOperationalResidents(current).byParticipationId[String(selectedParticipationId)];
    if(!eligibleResident){showToast('يجب اختيار مشارك لديه تسكين فعلي نشط','error');return false;}
    var existingAssignment=editSeatRiderIndex!==null&&sourceSeat&&sourceSeat.riders&&getTransportRiderData(sourceSeat.riders[editSeatRiderIndex])||sourceSeat;
    var guardianSeatNumber=type==='child_shared'||type==='infant'?normalizeTransportSeatNumber(ge('s_guardian_select').value||note):null;
    var guardianSeat=guardianSeatNumber!==null&&(t.seats||[]).find(function(item){return item.seat===guardianSeatNumber;});
    if((type==='child_shared'||type==='infant')&&(!guardianSeat||!guardianSeat.participationId)){alert('اختر المرافق الذي سيشارك الطفل معه.');return false;}
    if(!selectedParticipationId)return false;
    var ensureParticipation=Promise.resolve(selectedParticipationId);canonicalSeatSavePending=true;
    ensureParticipation.then(function(participationId){
      if((type==='child_shared'||type==='infant')){
        var participationState=window.PlatformIntegration.getConferenceParticipationState(current.id),child=(participationState.items||[]).find(function(item){return item.participationId===participationId;});
        if(child&&child.guardianParticipationId===guardianSeat.participationId)return participationId;
        return window.PlatformIntegration.setConferenceParticipationGuardian(conferenceId,participationId,guardianSeat.participationId).then(function(){return participationId;});
      }
      return participationId;
    }).then(function(participationId){return window.CanonicalConferenceTransport.setAssignment(conferenceId,{participationId:participationId,vehicleId:t.id,mode:type==='child_shared'||type==='infant'?'shared':'independent',riderKind:type==='adult'?'adult':type==='infant'?'infant':'child',seatNumber:type==='child_shared'||type==='infant'?null:(type==='child_seat'?normalizeTransportSeatNumber(ge('s_child_seat_number').value)||editSeatNum:editSeatNum),expectedRevision:existingAssignment&&existingAssignment.assignmentId?existingAssignment.revision:null}).then(function(){return participationId;});}).then(function(adultParticipationId){
      if(type!=='adult')return null;
      var childDrafts=[];
      var transportState=window.CanonicalConferenceTransport.getState(conferenceId);
      ge('s_shared_children_list').querySelectorAll('.s-shared-child:checked').forEach(function(checkbox){var row=checkbox.closest('.transport-child-assignment-row'),mode=row.querySelector('.transport-child-mode').value,childParticipationId=checkbox.getAttribute('data-participation-id'),prior=(transportState.assignments||[]).find(function(item){return item.participationId===childParticipationId;});if(childParticipationId)childDrafts.push({participationId:childParticipationId,vehicleId:t.id,mode:mode==='independent'?'independent':'shared',riderKind:'child',seatNumber:mode==='independent'?normalizeTransportSeatNumber(row.querySelector('.transport-child-seat-number').value):null,expectedRevision:prior?prior.revision:null});});
      return seatManualSharedChildren.reduce(function(sequence,manual){return sequence.then(function(){return ensureCanonicalGuardianChildAccommodation(current,adultParticipationId,manual).then(function(child){var latest=window.CanonicalConferenceTransport.getState(conferenceId),prior=(latest.assignments||[]).find(function(item){return item.participationId===child.participationId;});childDrafts.push({participationId:child.participationId,vehicleId:t.id,mode:manual.mode==='independent'?'independent':'shared',riderKind:'child',seatNumber:manual.mode==='independent'?normalizeTransportSeatNumber(manual.seatNumber):null,expectedRevision:prior?prior.revision:null});});});},Promise.resolve()).then(function(){return childDrafts.reduce(function(sequence,draft){return sequence.then(function(){return window.CanonicalConferenceTransport.setAssignment(conferenceId,draft);});},Promise.resolve());});
    }).then(function(){var active=getCurrentConference();if(!active||String(active.id)!==conferenceId)return;closeSM();if(currentTab===1)renderTransports();showToast('✅ تم حفظ تسكين الراكب');},function(){showToast('تعذر إكمال حفظ الطفل مركزيًا؛ أعد فتح المقعد لمتابعة الحالة دون تكرار العملية.','error');}).finally(function(){canonicalSeatSavePending=false;});
    return false;
  }

  return false;
}

function removeTransportSeatRider(transportId,seatNumber,riderIndex){
  var current=getCurrentConference();
  var transport=null;
  getConferenceTransportVehicles(current).forEach(function(item){if(item.id===transportId)transport=item;});
  if(!transport)return false;
  var seat=null;
  (transport.seats||[]).forEach(function(item){if(item.seat===seatNumber)seat=item;});
  if(!seat)return false;
  var isNested=riderIndex!==null&&riderIndex!==undefined;
  var rider=isNested?getTransportRiderData((seat.riders||[])[riderIndex]):seat;
  var riderName=(rider&&rider.name)||'الراكب';
  var linkedSharedChildren=[];
  if(!isNested&&seat.type==='adult'){
    (seat.riders||[]).forEach(function(storedRider,index){
      var child=getTransportRiderData(storedRider);
      if(child.type!=='child_shared')return;
      var linked=false;
      if(seat.personId&&child.guardianPersonId)linked=seat.personId===child.guardianPersonId;
      else if(child.guardianSeat!==undefined&&child.guardianSeat!==null)linked=normalizeTransportSeatNumber(child.guardianSeat)===seat.seat;
      else if(child.guardianName)linked=child.guardianName===seat.name;
      else linked=true;
      if(linked)linkedSharedChildren.push({index:index,name:child.name});
    });
  }
  var confirmation=linkedSharedChildren.length
    ? 'سيتم إزالة "'+riderName+'" والأطفال المشاركين معه من هذا الكرسي. هل تريد المتابعة؟'
    : 'هل تريد إزالة "'+riderName+'" من هذا الكرسي؟';
  if(!confirm(confirmation))return false;
  if(isCanonicalTransportConference(current)){
    if(!rider.assignmentId)return false;
    var conferenceId=String(current.id);
    window.CanonicalConferenceTransport.removeAssignment(conferenceId,rider.assignmentId,rider.revision).then(function(){var active=getCurrentConference();if(!active||String(active.id)!==conferenceId)return;closeSM();if(currentTab===1)renderTransports();showToast('تمت إزالة '+riderName+' من الكرسي','error');},function(){showToast('تعذر إزالة الراكب','error');});
    return false;
  }
  return false;
}
function clearSeat(){
  if(removeTransportSeatRider(editSeatTransId,editSeatNum,null))closeSM();
}

// ═══════════════════════════════════════════════════════
// TAB 2: RESTAURANT
// ═══════════════════════════════════════════════════════
var MEALS={breakfast:{label:'🌅 فطار',key:'breakfast'},lunch:{label:'🍽️ غداء',key:'lunch'},dinner:{label:'🌙 عشاء',key:'dinner'}};
var MKEYS=['breakfast','lunch','dinner'];

function isPersonPresentOnDay(person,day){
  var targetDay=Number(day);
  if(!isFinite(targetDay)||targetDay<1)return false;
  targetDay=Math.floor(targetDay);

  var arrivalDay=Number(person&&person.arrivalDay);
  if(!isFinite(arrivalDay)||arrivalDay<1)arrivalDay=1;
  else arrivalDay=Math.floor(arrivalDay);
  if(arrivalDay>targetDay)return false;

  var rawLeftDay=person&&person.leftDay;
  if(rawLeftDay===undefined||rawLeftDay===null||rawLeftDay==='')return true;
  var leftDay=Number(rawLeftDay);
  if(!isFinite(leftDay)||leftDay<1)return true;
  return Math.floor(leftDay)>targetDay;
}

function personsOnDay(day){
  var current = getCurrentConference();
  if (!current) return {adults:0, children:0, rooms:[]};
  var adults=0,children=0;
  getAllRooms().forEach(function(r) {
    if (!isRoomActiveOnDay(r, day)) return;
    getConferenceRoomPeopleOnDay(r,day,current).forEach(function(person){if(person.isChild)children++;else adults++;});
  });
  return {adults:adults,children:children};
}

function restaurantExceptionHandlerKey(value){
  return String(value||'')
    .replace(/\\/g,'\\\\')
    .replace(/'/g,"\\'")
    .replace(/\r/g,'\\r')
    .replace(/\n/g,'\\n');
}

function isCanonicalRestaurantConference(conference){return !!(conference&&window.CanonicalConferenceRestaurant&&window.CanonicalConferenceRestaurant.isLinked(conference.id));}
function canMutateRestaurant(operation,action){var current=getCurrentConference();if(isCanonicalRestaurantConference(current)){var state=window.CanonicalConferenceRestaurant.getState(current.id);return !!(state&&state.canManage);}return canEditCurrentConferenceData();}
function mutateCanonicalRestaurant(conference,operation,payload,revision,message){return window.CanonicalConferenceRestaurant.mutate(conference.id,operation,payload,revision).then(function(){calculateMealSummary(conference);renderAccounts();showToast(message);return true;},function(){showToast('تعذر حفظ بيانات المطعم المعتمدة.','error');return false;});}

function setRestaurantV3MealBoundary(field,value){
  if(!canMutateRestaurant('setRestaurantV3MealBoundary',null))return false;
  if(field!=='firstMeal'&&field!=='lastMeal')return false;
  if(MKEYS.indexOf(value)===-1)return false;
  var current=getCurrentConference();
  if(!current)return false;
  if(isCanonicalRestaurantConference(current)){var plan=getConferenceMealPlan(current),next={enabled:plan.enabled,firstMeal:plan.firstMeal,lastMeal:plan.lastMeal,prices:plan.prices};next[field]=value;return mutateCanonicalRestaurant(current,'update_settings',next,plan.revision,'تم تحديث إعدادات الوجبات.');}
  getConferenceMealPlan(current)[field]=value;
  if(!save())return false;
  renderAccounts();
  return true;
}

function setRestaurantV3BasePrice(mealKey,value){
  if(!canMutateRestaurant('setRestaurantV3BasePrice',null))return false;
  if(MKEYS.indexOf(mealKey)===-1)return false;
  var current=getCurrentConference();
  if(!current)return false;
  var price=Number(value);
  if(isCanonicalRestaurantConference(current)){var plan=getConferenceMealPlan(current),prices={breakfast:plan.prices.breakfast,lunch:plan.prices.lunch,dinner:plan.prices.dinner};prices[mealKey]=isFinite(price)?price:0;return mutateCanonicalRestaurant(current,'update_settings',{enabled:plan.enabled,firstMeal:plan.firstMeal,lastMeal:plan.lastMeal,prices:prices},plan.revision,'تم تحديث السعر الأساسي.');}
  getConferenceMealPlan(current).prices[mealKey]=isFinite(price)?price:0;
  if(!save())return false;
  renderAccounts();
  return true;
}

function getRestaurantV3ScheduleDay(day,conference){
  day=Number(day);
  return buildConferenceMealSchedule(conference).filter(function(item){
    return item.day===day;
  })[0]||null;
}

function isRestaurantV3MealEnabled(day,mealKey,conference){
  var scheduleDay=getRestaurantV3ScheduleDay(day,conference);
  return !!(scheduleDay&&scheduleDay.meals&&scheduleDay.meals[mealKey]===true);
}

function finishRestaurantV3ExceptionChange(message){
  var current=getCurrentConference();
  if(!current||!save())return false;
  calculateMealSummary(current);
  renderAccounts();
  showToast(message);
  return true;
}

function saveRestaurantV3PriceOverride(){
  var current=getCurrentConference();
  var day=Number(ge('restaurantV3PriceDay').value);
  var meal=ge('restaurantV3PriceMeal').value;
  var price=Number(ge('restaurantV3PriceValue').value);
  if(!day||MKEYS.indexOf(meal)===-1){
    alert('يرجى اختيار اليوم والوجبة.');
    return false;
  }
  if(!isRestaurantV3MealEnabled(day,meal,current)){
    alert('هذه الوجبة غير مفعلة في اليوم المحدد.');
    return false;
  }
  if(!isFinite(price)||price<0){
    alert('يجب إدخال سعر صحيح غير سالب.');
    return false;
  }
  var list=getConferenceMealPlan(current).mealPriceOverrides;
  var existing=list.filter(function(item){return Number(item.day)===day&&item.meal===meal})[0];
  if(!canMutateRestaurant('saveRestaurantV3PriceOverride',existing?'update':'create'))return false;
  if(isCanonicalRestaurantConference(current))return mutateCanonicalRestaurant(current,'upsert_price',{day:day,meal:meal,price:price},existing?existing.revision:null,'تم حفظ الاستثناء.');
  if(existing){
    existing.price=price;
  }else{
    list.push({day:day,meal:meal,price:price});
  }
  return finishRestaurantV3ExceptionChange('تم حفظ الاستثناء.');
}

function editRestaurantV3PriceOverride(day,meal){
  var item=getConferenceMealPlan().mealPriceOverrides.filter(function(entry){
    return Number(entry.day)===Number(day)&&entry.meal===meal;
  })[0];
  if(!item)return;
  ge('restaurantV3PriceDay').value=String(item.day);
  refreshRestaurantV3MealOptions('restaurantV3Price');
  ge('restaurantV3PriceMeal').value=item.meal;
  ge('restaurantV3PriceValue').value=item.price;
}

function deleteRestaurantV3PriceOverride(day,meal){
  if(!canMutateRestaurant('deleteRestaurantV3PriceOverride',null))return false;
  var plan=getConferenceMealPlan();
  var current=getCurrentConference(),existing=plan.mealPriceOverrides.filter(function(item){return Number(item.day)===Number(day)&&item.meal===meal;})[0];
  if(isCanonicalRestaurantConference(current))return existing?mutateCanonicalRestaurant(current,'delete_price',{day:Number(day),meal:meal},existing.revision,'تم حذف الاستثناء.'):false;
  plan.mealPriceOverrides=plan.mealPriceOverrides.filter(function(item){
    return !(Number(item.day)===Number(day)&&item.meal===meal);
  });
  return finishRestaurantV3ExceptionChange('تم حذف الاستثناء.');
}

function saveRestaurantV3CountOverride(){
  var current=getCurrentConference();
  var day=Number(ge('restaurantV3CountDay').value);
  var meal=ge('restaurantV3CountMeal').value;
  var extra=Number(ge('restaurantV3CountExtra').value);
  var deduction=Number(ge('restaurantV3CountDeduction').value);
  var note=ge('restaurantV3CountNote').value.trim();
  if(!day||MKEYS.indexOf(meal)===-1){
    alert('يرجى اختيار اليوم والوجبة.');
    return false;
  }
  if(!isRestaurantV3MealEnabled(day,meal,current)){
    alert('هذه الوجبة غير مفعلة في اليوم المحدد.');
    return false;
  }
  if(!Number.isInteger(extra)||extra<0||!Number.isInteger(deduction)||deduction<0){
    alert('يجب أن تكون الإضافة والخصم أعدادًا صحيحة غير سالبة.');
    return false;
  }
  if(extra===0&&deduction===0){
    alert('يجب إدخال عدد إضافي أو عدد مخصوم.');
    return false;
  }
  var list=getConferenceMealPlan(current).mealCountOverrides;
  var existing=list.filter(function(item){return Number(item.day)===day&&item.meal===meal})[0];
  if(!canMutateRestaurant('saveRestaurantV3CountOverride',existing?'update':'create'))return false;
  if(isCanonicalRestaurantConference(current))return mutateCanonicalRestaurant(current,'upsert_count',{day:day,meal:meal,extra:extra,deduction:deduction,note:note},existing?existing.revision:null,'تم حفظ الاستثناء.');
  var value={day:day,meal:meal,extra:extra,deduction:deduction};
  if(note)value.note=note;
  if(existing){
    existing.extra=value.extra;
    existing.deduction=value.deduction;
    if(value.note)existing.note=value.note;
    else delete existing.note;
  }else{
    list.push(value);
  }
  return finishRestaurantV3ExceptionChange('تم حفظ الاستثناء.');
}

function editRestaurantV3CountOverride(day,meal){
  var item=getConferenceMealPlan().mealCountOverrides.filter(function(entry){
    return Number(entry.day)===Number(day)&&entry.meal===meal;
  })[0];
  if(!item)return;
  ge('restaurantV3CountDay').value=String(item.day);
  refreshRestaurantV3MealOptions('restaurantV3Count');
  ge('restaurantV3CountMeal').value=item.meal;
  ge('restaurantV3CountExtra').value=item.extra||0;
  ge('restaurantV3CountDeduction').value=item.deduction||0;
  ge('restaurantV3CountNote').value=item.note||'';
}

function deleteRestaurantV3CountOverride(day,meal){
  if(!canMutateRestaurant('deleteRestaurantV3CountOverride',null))return false;
  var plan=getConferenceMealPlan();
  var current=getCurrentConference(),existing=plan.mealCountOverrides.filter(function(item){return Number(item.day)===Number(day)&&item.meal===meal;})[0];
  if(isCanonicalRestaurantConference(current))return existing?mutateCanonicalRestaurant(current,'delete_count',{day:Number(day),meal:meal},existing.revision,'تم حذف الاستثناء.'):false;
  plan.mealCountOverrides=plan.mealCountOverrides.filter(function(item){
    return !(Number(item.day)===Number(day)&&item.meal===meal);
  });
  return finishRestaurantV3ExceptionChange('تم حذف الاستثناء.');
}

function getRestaurantV3People(conference){
  conference=conference||getCurrentConference();
  var people=[];
  var indexes={};
  function addPerson(personId,name,sourcePerson,participationId){
    personId=String(personId||'').trim();
    if(!personId)return;
    var item={personId:personId,name:String(name||'').trim()||'بدون اسم',sourcePerson:sourcePerson||null};if(participationId)item.participationId=String(participationId);
    if(indexes[personId]===undefined){
      indexes[personId]=people.length;
      people.push(item);
    }else if(people[indexes[personId]].name==='بدون اسم'&&item.name!=='بدون اسم'){
      people[indexes[personId]]=item;
    }
  }
  var linked=getCanonicalConferenceCoreLink(conference&&conference.id);
  if(linked&&window.CanonicalConferenceRestaurant)getConferenceOperationalResidents(conference).all.forEach(function(person){
    addPerson(person.participationId,person.name,person,person.participationId);
  });
  else {
    getConferenceHouseRooms(conference).forEach(function(room){getConferenceRoomPeople(room,conference).forEach(function(person){addPerson(person&&person.personId,resolvePersonName(person&&person.personId,person&&person.name),person);});});
    ((conference.peopleDb&&conference.peopleDb.people)||[]).forEach(function(person){addPerson(person&&person.id,person&&person.fullName,person);});
  }
  return people.sort(function(left,right){return left.name.localeCompare(right.name,'ar')});
}

function findRestaurantV3Person(personId,conference){
  return getRestaurantV3People(conference).filter(function(person){
    return String(person.participationId||person.personId)===String(personId||'');
  })[0]||null;
}

function saveRestaurantV3PersonOverride(){
  var current=getCurrentConference();
  var personId=ge('restaurantV3PersonId').value;
  var day=Number(ge('restaurantV3PersonDay').value);
  var meal=ge('restaurantV3PersonMeal').value;
  var included=ge('restaurantV3PersonIncluded').value==='true';
  var note=ge('restaurantV3PersonNote').value.trim();
  var validDays={};
  buildConferenceMealSchedule(current).forEach(function(item){validDays[item.day]=true});
  if(!personId){
    alert('يرجى اختيار الشخص.');
    return false;
  }
  if(!validDays[day]||MKEYS.indexOf(meal)===-1){
    alert('يرجى اختيار اليوم والوجبة.');
    return false;
  }
  if(!isRestaurantV3MealEnabled(day,meal,current)){
    alert('هذه الوجبة غير مفعلة في اليوم المحدد.');
    return false;
  }
  var value={personId:personId,participationId:personId,day:day,meal:meal,included:included};
  if(note)value.note=note;
  var list=getConferenceMealPlan(current).personOverrides;
  var existing=list.filter(function(item){
    return String(item.participationId||item.personId)===personId&&Number(item.day)===day&&item.meal===meal;
  })[0];
  if(!canMutateRestaurant('saveRestaurantV3PersonOverride',existing?'update':'create'))return false;
  if(isCanonicalRestaurantConference(current))return mutateCanonicalRestaurant(current,'upsert_participation',{participationId:personId,day:day,meal:meal,included:included,note:note},existing?existing.revision:null,'تم حفظ استثناء الوجبة.');
  if(existing){
    existing.included=included;
    if(note)existing.note=note;
    else delete existing.note;
  }else{
    list.push(value);
  }
  return finishRestaurantV3ExceptionChange('تم حفظ استثناء الوجبة.');
}

function editRestaurantV3PersonOverride(personId,day,meal){
  var item=getRestaurantV3PersonMealException(personId,day,meal);
  if(!item)return;
  ge('restaurantV3PersonId').value=item.participationId||item.personId;
  ge('restaurantV3PersonDay').value=String(item.day);
  refreshRestaurantV3MealOptions('restaurantV3Person');
  ge('restaurantV3PersonMeal').value=item.meal;
  ge('restaurantV3PersonIncluded').value=String(item.included);
  ge('restaurantV3PersonNote').value=item.note||'';
}

function deleteRestaurantV3PersonOverride(personId,day,meal){
  if(!canMutateRestaurant('deleteRestaurantV3PersonOverride',null))return false;
  var plan=getConferenceMealPlan();
  var current=getCurrentConference(),existing=plan.personOverrides.filter(function(item){return String(item.participationId||item.personId)===String(personId)&&Number(item.day)===Number(day)&&item.meal===meal;})[0];
  if(isCanonicalRestaurantConference(current))return existing?mutateCanonicalRestaurant(current,'delete_participation',{participationId:String(personId),day:Number(day),meal:meal},existing.revision,'تم حذف استثناء الوجبة.'):false;
  plan.personOverrides=plan.personOverrides.filter(function(item){
    return !(String(item.participationId||item.personId)===String(personId)&&Number(item.day)===Number(day)&&item.meal===meal);
  });
  return finishRestaurantV3ExceptionChange('تم حذف استثناء الوجبة.');
}

function filterRestaurantV3People(value){
  var query=String(value||'').trim().toLowerCase();
  var select=ge('restaurantV3PersonId');
  if(!select)return;
  Array.prototype.forEach.call(select.options,function(option,index){
    if(index===0)return;
    option.hidden=!!query&&String(option.textContent||'').toLowerCase().indexOf(query)===-1;
  });
}

function refreshRestaurantV3MealOptions(prefix){
  var dayElement=ge(prefix+'Day');
  var mealElement=ge(prefix+'Meal');
  if(!dayElement||!mealElement)return;
  var day=Number(dayElement.value);
  Array.prototype.forEach.call(mealElement.options,function(option){
    if(!option.value)return;
    option.disabled=!isRestaurantV3MealEnabled(day,option.value);
  });
  if(mealElement.value&&mealElement.options[mealElement.selectedIndex].disabled)mealElement.value='';
}

function renderRestaurantV3Settings(conference){
  var plan=getConferenceMealPlan(conference);
  var mealSchedule=buildConferenceMealSchedule(conference);
  var summary=calculateMealSummary(conference);
  var labels={breakfast:'فطار',lunch:'غداء',dinner:'عشاء'};
  var people=getRestaurantV3People(conference);
  var personExceptionIcon=window.AppIcons&&typeof window.AppIcons.icon==='function'?window.AppIcons.icon('user','',''):'';
  var priceExceptionIcon=window.AppIcons&&typeof window.AppIcons.icon==='function'?window.AppIcons.icon('money','',''):'';
  function dayOptions(includeBlank){
    var options='<option value="">اختر اليوم</option>';
    mealSchedule.forEach(function(item){
      options+='<option value="'+item.day+'">اليوم '+item.day+' — '+esc(formatConferenceScheduleDate(item.date))+'</option>';
    });
    return options;
  }
  function mealOptions(includeBlank){
    var options='<option value="">اختر الوجبة</option>';
    MKEYS.forEach(function(mealKey){options+='<option value="'+mealKey+'">'+labels[mealKey]+'</option>'});
    return options;
  }
  function hasPersonOverrideOnDay(day){
    return plan.personOverrides.some(function(item){
      return Number(item.day)===day&&typeof item.included==='boolean';
    });
  }
  var html='<div class="card"><div class="card-title">حساب المطعم</div>';
  html+='<div class="row restaurant-v3-boundaries">';
  html+='<div class="restaurant-v3-field restaurant-v3-field-medium"><label class="lbl">أول وجبة</label><select onchange="setRestaurantV3MealBoundary(\'firstMeal\',this.value)">';
  MKEYS.forEach(function(mealKey){
    html+='<option value="'+mealKey+'" '+(plan.firstMeal===mealKey?'selected':'')+'>'+labels[mealKey]+'</option>';
  });
  html+='</select></div>';
  html+='<div class="restaurant-v3-field restaurant-v3-field-medium"><label class="lbl">آخر وجبة</label><select onchange="setRestaurantV3MealBoundary(\'lastMeal\',this.value)">';
  MKEYS.forEach(function(mealKey){
    html+='<option value="'+mealKey+'" '+(plan.lastMeal===mealKey?'selected':'')+'>'+labels[mealKey]+'</option>';
  });
  html+='</select></div></div>';
  html+='<div class="accounts-table-scroll restaurant-v3-base-prices"><table><thead><tr><th>الوجبة</th><th>السعر الأساسي</th></tr></thead><tbody>';
  MKEYS.forEach(function(mealKey){
    html+='<tr><td><b>'+labels[mealKey]+'</b></td><td><input class="restaurant-v3-price-input" type="number" min="0" step="0.5" value="'+
      esc(plan.prices[mealKey])+'" onchange="setRestaurantV3BasePrice(\''+mealKey+'\',this.value)"></td></tr>';
  });
  html+='</tbody></table></div>';
  html+='<div class="accounts-table-scroll"><table><thead><tr><th>اليوم</th><th>التاريخ</th>';
  MKEYS.forEach(function(mealKey){html+='<th>'+labels[mealKey]+'</th>'});
  html+='<th>إجمالي اليوم</th>';
  html+='</tr></thead><tbody>';
  if(!mealSchedule.length){
    html+='<tr><td colspan="6" class="restaurant-v3-muted-cell">حدد فترة المؤتمر لبناء جدول الوجبات.</td></tr>';
  }else{
    mealSchedule.forEach(function(scheduleDay){
      var daySummary=summary.days.filter(function(item){return item.day===scheduleDay.day})[0];
      html+='<tr><td><b>'+scheduleDay.day+'</b>'+(hasPersonOverrideOnDay(scheduleDay.day)?' <span class="restaurant-v3-exception-icon" title="استثناء شخص">'+personExceptionIcon+'</span>':'')+
        '</td><td>'+esc(formatConferenceScheduleDate(scheduleDay.date))+'</td>';
      MKEYS.forEach(function(mealKey){
        var mealSummary=daySummary&&daySummary.meals[mealKey];
        var hasPrice=plan.mealPriceOverrides.some(function(item){return Number(item.day)===scheduleDay.day&&item.meal===mealKey});
        var hasCount=plan.mealCountOverrides.some(function(item){return Number(item.day)===scheduleDay.day&&item.meal===mealKey});
        html+='<td class="restaurant-v3-meal-state '+(scheduleDay.meals[mealKey]?'is-included':'is-muted')+'">'+
          (scheduleDay.meals[mealKey]
            ?'<b>✓</b><div class="restaurant-v3-meal-detail">'+mealSummary.finalCount+' × '+mealSummary.price+'</div>'
            :'—')+
          (hasPrice?' <span class="restaurant-v3-exception-icon" title="سعر استثنائي">'+priceExceptionIcon+'</span>':'')+
          (hasCount?' <span title="تعديل عدد">±</span>':'')+'</td>';
      });
      html+='<td><b>'+esc(daySummary?daySummary.total:0)+'</b></td></tr>';
    });
  }
  html+='</tbody></table></div>';
  html+='<div class="restaurant-v3-result"><span>النتيجة الحالية</span><strong>'+esc(summary.grandTotal)+'</strong><small>إجمالي المطعم</small></div></div>';

  html+='<div class="card"><div class="card-title">استثناءات أسعار الوجبات</div>';
  html+='<div class="row" style="align-items:flex-end"><div style="flex:1;min-width:160px"><label class="lbl">اليوم</label>'+
    '<select id="restaurantV3PriceDay" onchange="refreshRestaurantV3MealOptions(\'restaurantV3Price\')">'+dayOptions(false)+'</select></div>';
  html+='<div style="flex:1;min-width:130px"><label class="lbl">الوجبة</label><select id="restaurantV3PriceMeal">'+mealOptions(false)+'</select></div>';
  html+='<div style="flex:1;min-width:130px"><label class="lbl">السعر الاستثنائي</label><input id="restaurantV3PriceValue" type="number" min="0" step="0.5"></div>';
  html+='<button type="button" class="btn btn-sm" onclick="saveRestaurantV3PriceOverride()">إضافة أو حفظ</button></div>';
  if(!plan.mealPriceOverrides.length){
    html+='<div class="restaurant-v3-empty-note">لا توجد استثناءات مسجلة.</div>';
  }else{
    html+='<div style="overflow-x:auto;margin-top:10px"><table><thead><tr><th>اليوم والوجبة</th><th>السعر الأساسي</th><th>السعر الاستثنائي</th><th>إجراءات</th></tr></thead><tbody>';
    plan.mealPriceOverrides.forEach(function(item){
      html+='<tr><td>'+labels[item.meal]+' — اليوم '+item.day+'</td><td>'+esc(plan.prices[item.meal])+'</td><td><b>'+esc(item.price)+'</b></td>'+
        '<td><button class="btn btn-gray btn-sm" onclick="editRestaurantV3PriceOverride('+item.day+',\''+item.meal+'\')">تعديل</button> '+
        '<button class="btn btn-red btn-sm" onclick="deleteRestaurantV3PriceOverride('+item.day+',\''+item.meal+'\')">حذف</button></td></tr>';
    });
    html+='</tbody></table></div>';
  }
  html+='</div>';

  html+='<div class="card"><div class="card-title">تعديلات أعداد الوجبات</div>';
  html+='<div class="row" style="align-items:flex-end"><div style="flex:1;min-width:150px"><label class="lbl">اليوم</label>'+
    '<select id="restaurantV3CountDay" onchange="refreshRestaurantV3MealOptions(\'restaurantV3Count\')">'+dayOptions(false)+'</select></div>';
  html+='<div style="flex:1;min-width:120px"><label class="lbl">الوجبة</label><select id="restaurantV3CountMeal">'+mealOptions(false)+'</select></div>';
  html+='<div><label class="lbl">عدد إضافي</label><input id="restaurantV3CountExtra" type="number" min="0" step="1" value="0" style="width:100px"></div>';
  html+='<div><label class="lbl">عدد مخصوم</label><input id="restaurantV3CountDeduction" type="number" min="0" step="1" value="0" style="width:100px"></div>';
  html+='<div style="flex:1;min-width:150px"><label class="lbl">ملاحظة</label><input id="restaurantV3CountNote" maxlength="120"></div>';
  html+='<button type="button" class="btn btn-sm" onclick="saveRestaurantV3CountOverride()">إضافة أو حفظ</button></div>';
  if(!plan.mealCountOverrides.length){
    html+='<div class="restaurant-v3-empty-note">لا توجد استثناءات مسجلة.</div>';
  }else{
    html+='<div style="overflow-x:auto;margin-top:10px"><table><thead><tr><th>اليوم والوجبة</th><th>العدد الأساسي</th><th>الإضافة</th><th>الخصم</th><th>العدد النهائي</th><th>الملاحظة</th><th>إجراءات</th></tr></thead><tbody>';
    plan.mealCountOverrides.forEach(function(item){
      html+='<tr><td>'+labels[item.meal]+' — اليوم '+item.day+'</td><td>'+getMealBaseCount(item.day,item.meal,conference)+'</td>'+
        '<td>'+item.extra+'</td><td>'+item.deduction+'</td><td><b>'+getMealFinalCount(item.day,item.meal,conference)+'</b></td>'+
        '<td>'+esc(item.note||'—')+'</td><td><button class="btn btn-gray btn-sm" onclick="editRestaurantV3CountOverride('+item.day+',\''+item.meal+'\')">تعديل</button> '+
        '<button class="btn btn-red btn-sm" onclick="deleteRestaurantV3CountOverride('+item.day+',\''+item.meal+'\')">حذف</button></td></tr>';
    });
    html+='</tbody></table></div>';
  }
  html+='</div>';

  var mealExceptions=plan.personOverrides.filter(function(item){
    return item.day!==undefined&&MKEYS.indexOf(item.meal)!==-1&&typeof item.included==='boolean';
  });
  html+='<div class="card"><div class="card-title">استثناءات وجبات الأشخاص</div>';
  html+='<div style="margin-bottom:8px"><label class="lbl">بحث بالاسم</label><input type="search" placeholder="اكتب اسم الشخص" oninput="filterRestaurantV3People(this.value)"></div>';
  html+='<div class="row" style="align-items:flex-end"><div style="flex:2;min-width:190px"><label class="lbl">الشخص</label><select id="restaurantV3PersonId"><option value="">اختر الشخص</option>';
  people.forEach(function(person){html+='<option value="'+esc(person.participationId||person.personId)+'">'+esc(person.name)+'</option>'});
  html+='</select></div><div style="flex:1;min-width:150px"><label class="lbl">اليوم</label><select id="restaurantV3PersonDay" onchange="refreshRestaurantV3MealOptions(\'restaurantV3Person\')">'+dayOptions(false)+'</select></div>';
  html+='<div style="flex:1;min-width:130px"><label class="lbl">الوجبة</label><select id="restaurantV3PersonMeal">'+mealOptions(false)+'</select></div>';
  html+='<div style="flex:1;min-width:150px"><label class="lbl">نوع الاستثناء</label><select id="restaurantV3PersonIncluded"><option value="true">إضافة للوجبة</option><option value="false">استبعاد من الوجبة</option></select></div>';
  html+='<div style="flex:1;min-width:170px"><label class="lbl">ملاحظة اختيارية</label><input id="restaurantV3PersonNote" maxlength="120"></div>';
  html+='<button type="button" class="btn btn-sm" onclick="saveRestaurantV3PersonOverride()">حفظ</button></div>';
  if(!mealExceptions.length){
    html+='<div class="restaurant-v3-empty-note">لا توجد استثناءات مسجلة.</div>';
  }else{
    html+='<div style="overflow-x:auto;margin-top:10px"><table><thead><tr><th>الشخص</th><th>اليوم</th><th>الوجبة</th><th>النوع</th><th>الملاحظة</th><th>إجراءات</th></tr></thead><tbody>';
    mealExceptions.forEach(function(item){
      var restaurantParticipantId=item.participationId||item.personId;
      var person=findRestaurantV3Person(restaurantParticipantId,conference);
      var personKey=restaurantExceptionHandlerKey(restaurantParticipantId);
      html+='<tr><td><b>'+esc(person?person.name:restaurantParticipantId)+'</b></td><td>'+item.day+'</td><td>'+labels[item.meal]+'</td>'+
        '<td>'+(item.included?'إضافة للوجبة':'استبعاد من الوجبة')+'</td><td>'+esc(item.note||'—')+'</td>'+
        '<td><button class="btn btn-gray btn-sm" onclick="editRestaurantV3PersonOverride(\''+esc(personKey)+'\','+item.day+',\''+item.meal+'\')">تعديل</button> '+
        '<button class="btn btn-red btn-sm" onclick="deleteRestaurantV3PersonOverride(\''+esc(personKey)+'\','+item.day+',\''+item.meal+'\')">حذف</button></td></tr>';
    });
    html+='</tbody></table></div>';
  }
  html+='</div>';
  return html;
}

// ═══════════════════════════════════════════════════════
// TAB 4: CARDS
// ═══════════════════════════════════════════════════════
function cardHandlerKey(value){
  return String(value || '').replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r/g,'\\r').replace(/\n/g,'\\n');
}
function normalizeConferenceCardTheme(value){
  return value==='modern-banner'?'modern-banner':'classic';
}
function conferenceCardBedLabel(card){
  if(card&&card.personType==='child')return '👨‍👧 مرافق لولي الأمر';
  if(!card||card.bedType!=='extra')return '';
  if(card.extraBedPersonType==='child')return '🧒➕🛏️ طفل على سرير إضافي';
  return '➕🛏️ سرير إضافي';
}
function conferenceRoomMemberText(member){
  var label=conferenceCardBedLabel(member);
  return (label?label+' — ':'')+(member&&member.name||'');
}
function renderModernBannerCard(card){
  var checked=!!selectedCards[card.key];
  var handlerKey=cardHandlerKey(card.key);
  var branding=card.branding||{};
  var banner=branding.banner||branding.bannerPrepared||branding.logo||'assets/logo.jpg';
  var serviceLogo=branding.serviceLogo||branding.watermark||branding.logo||'assets/logo.jpg';
  var displayColors=getConferenceBrandingDisplayColors(branding);
  var primaryColor=displayColors[0];
  var secondaryColor=displayColors[1];
  var textColor=branding.textColor||'#1A2A3A';
  var fontFamily=branding.fontFamily||"'Segoe UI',Arial,sans-serif";
  var bannerPosition=branding.bannerPosition==='top'?'top center':(branding.bannerPosition==='bottom'?'bottom center':'center center');
  var h='<div class="guest-card welcome-card welcome-card-modern'+(checked?' welcome-card-selected':'')+'" data-key="'+esc(card.key)+'" style="--welcome-primary:'+esc(primaryColor)+';--welcome-secondary:'+esc(secondaryColor)+';--welcome-text:'+esc(textColor)+';--welcome-font:'+esc(fontFamily)+';--modern-banner-position:'+bannerPosition+'">';
  h+='<img class="welcome-card-watermark" src="'+esc(serviceLogo)+'" alt="" onerror="this.style.display=\'none\'">';
  if(cardsSelectionMode)h+='<label class="no-print welcome-card-selector"><input type="checkbox" '+(checked?'checked':'')+' onchange="toggleCard(\''+handlerKey+'\')"> تحديد</label>';
  h+='<div class="modern-banner-media"><img class="modern-banner-image" src="'+esc(banner)+'" alt="الصورة الدعائية للمؤتمر" onerror="this.style.display=\'none\'"></div>';
  h+='<div class="welcome-card-body modern-banner-body">';
  h+='<div class="modern-banner-welcome">أهلاً بك</div>';
  h+='<div class="modern-banner-conference">'+esc(card.conferenceName||'المؤتمر')+'</div>';
  h+='<div class="welcome-card-person modern-banner-person"><strong>'+esc(card.name)+'</strong></div>';
  var bedLabel=conferenceCardBedLabel(card);
  if(bedLabel)h+='<div class="modern-banner-welcome">'+esc(bedLabel)+'</div>';
  if(card.members&&card.members.length)h+='<div class="welcome-card-room-guests">'+card.members.map(function(member){return '<div>'+esc(conferenceRoomMemberText(member))+'</div>';}).join('')+'</div>';
  h+='<div class="modern-banner-location">';
  if(card.houseName)h+='<span class="modern-banner-location-item">'+esc(card.houseName)+'</span>';
  if(card.room)h+='<span class="modern-banner-location-item">'+esc(card.room)+'</span>';
  if(card.floor)h+='<span class="modern-banner-location-item">'+esc(card.floor)+'</span>';
  h+='</div></div>';
  h+='<div class="welcome-card-footer"></div>';
  h+='<div class="no-print welcome-card-actions"><button class="btn btn-blue btn-sm" onclick="shareCard(\''+handlerKey+'\')">🔗</button><button class="btn btn-green btn-sm" onclick="downloadCardPng(\''+handlerKey+'\',this)">🖼️ PNG</button><button class="btn btn-purple btn-sm" onclick="printOne(\''+handlerKey+'\')">🖨️</button></div>';
  h+='</div>';
  return h;
}
function renderPersonConferenceCard(card){
  var checked=!!selectedCards[card.key];
  var handlerKey=cardHandlerKey(card.key);
  var branding=card.branding||{};
  if(normalizeConferenceCardTheme(branding.cardTheme)==='modern-banner')return renderModernBannerCard(card);
  var banner=branding.bannerPrepared||branding.banner||branding.logo||'assets/logo.jpg';
  var serviceLogo=branding.serviceLogo||branding.watermark||branding.logo||'assets/logo.jpg';
  var displayColors=getConferenceBrandingDisplayColors(branding);
  var primaryColor=displayColors[0];
  var secondaryColor=displayColors[1];
  var textColor=branding.textColor||'#1A2A3A';
  var fontFamily=branding.fontFamily||"'Segoe UI',Arial,sans-serif";
  var h='<div class="guest-card welcome-card'+(checked?' welcome-card-selected':'')+'" data-key="'+esc(card.key)+'" style="--welcome-primary:'+esc(primaryColor)+';--welcome-secondary:'+esc(secondaryColor)+';--welcome-text:'+esc(textColor)+';--welcome-font:'+esc(fontFamily)+'">';
  h+='<img class="welcome-card-watermark" src="'+esc(serviceLogo)+'" alt="" onerror="this.style.display=\'none\'">';
  if(cardsSelectionMode)h+='<label class="no-print welcome-card-selector"><input type="checkbox" '+(checked?'checked':'')+' onchange="toggleCard(\''+handlerKey+'\')"> تحديد</label>';
  h+='<div class="welcome-card-header"><img class="welcome-card-banner" src="'+esc(banner)+'" alt="الصورة الدعائية للمؤتمر" onerror="this.style.display=\'none\'"><div class="welcome-card-heading"><div class="welcome-card-greeting">أهلاً بك في</div><div class="welcome-card-conference">'+esc(card.conferenceName||'المؤتمر')+'</div></div></div>';
  h+='<div class="welcome-card-body">';
  h+='<div class="welcome-card-person"><span class="welcome-card-person-label">ضيف المؤتمر</span><strong>'+esc(card.name)+'</strong></div>';
  var bedLabel=conferenceCardBedLabel(card);
  if(bedLabel)h+='<div class="welcome-card-person-label" style="text-align:center">'+esc(bedLabel)+'</div>';
  if(card.members&&card.members.length)h+='<div class="welcome-card-room-guests">'+card.members.map(function(member){return '<div>'+esc(conferenceRoomMemberText(member))+'</div>';}).join('')+'</div>';
  h+='<div class="welcome-card-location">';
  if(card.houseName)h+='<div class="welcome-card-location-item"><span class="welcome-card-location-label">البيت</span><strong>'+esc(card.houseName)+'</strong></div>';
  if(card.room)h+='<div class="welcome-card-location-item"><span class="welcome-card-location-label">الغرفة</span><strong>'+esc(card.room)+'</strong></div>';
  if(card.floor)h+='<div class="welcome-card-location-item"><span class="welcome-card-location-label">الدور</span><strong>'+esc(card.floor)+'</strong></div>';
  h+='</div></div>';
  h+='<div class="welcome-card-footer"></div>';
  h+='<div class="no-print welcome-card-actions"><button class="btn btn-blue btn-sm" onclick="shareCard(\''+handlerKey+'\')">🔗</button><button class="btn btn-green btn-sm" onclick="downloadCardPng(\''+handlerKey+'\',this)">🖼️ PNG</button><button class="btn btn-purple btn-sm" onclick="printOne(\''+handlerKey+'\')">🖨️</button></div>';
  h+='</div>';
  return h;
}
function renderCards(){
  var tab = ge('tab4');
  if(typeof CardEngine === 'undefined' || !CardEngine || typeof CardEngine.getPersonCards !== 'function' || typeof CardEngine.getRoomCards !== 'function'){
    tab.innerHTML = '<div class="card" style="text-align:center;padding:20px;color:var(--platform-neutral);">تعذر تحميل نظام الكروت.</div>';
    return;
  }
  var context = typeof CardEngine.getConferenceContext === 'function' ? CardEngine.getConferenceContext() : null;
  if (!context || !context.conference) { tab.innerHTML = ''; return; }

  var selC=getSelectedCardKeys().length;
  var totalCards=0;
  var items=[];
  function transportText(summary){
    var parts=[];
    (summary||[]).forEach(function(item){
      var label=item.transportName||'';
      if(item.seatNumber!==undefined&&item.seatNumber!==null&&item.seatNumber!=='')label+=(label?' ':'')+'كرسي '+item.seatNumber;
      if(label)parts.push(label);
    });
    return parts.join(' | ');
  }
  if(cardMode==='person'){
    var personCards=CardEngine.getPersonCards();
    totalCards=personCards.length;
    personCards.forEach(function(card){
      if(card.hasLeft)return;
      items.push({
        key:card.key,
        name:card.name,
        room:card.roomNumber,
        floor:card.floorName,
        conferenceName:card.conferenceName,
        houseName:card.houseName,
        branding:card.branding||{},
        personType:card.personType,
        bedType:card.bedType||'',
        extraBedPersonType:card.extraBedPersonType||'',
        type:card.personType==='child'?'🧒 طفل':'بالغ',
        note:card.personType==='child'?'ولي الأمر: '+(card.guardianName||''):'',
        members:null,
        transportText:transportText((card.transportSummary||[]).slice(0,1))
      });
    });
  } else {
    var roomCards=CardEngine.getRoomCards();
    totalCards=roomCards.length;
    roomCards.forEach(function(card){
      var members=(card.members||[]).filter(function(member){return !member.hasLeft;});
      if(!members.length)return;
      items.push({
        key:card.key,
        name:'غرفة '+card.roomNumber,
        room:card.roomNumber,
        floor:card.floorName,
        conferenceName:card.conferenceName,
        houseName:card.houseName,
        branding:card.branding||{},
        type:'غرفة',
        note:'',
        members:members,
        guests:members.map(function(member){return conferenceRoomMemberText(member)}),
        transportText:transportText(card.transportSummary)
      });
    });
  }
  var h='<div class="cards-page-head no-print"><div class="cards-page-title"><div class="people-breadcrumb">المؤتمرات ‹ '+esc(context.conference.name||'')+' ‹ الكروت</div><h3>'+peopleCardIcons.idcard+' كروت الضيوف</h3></div>';
  h+='<div class="cards-selection-controls"><button class="btn '+(cardsSelectionMode?'btn-gray':'btn-blue')+'" onclick="toggleCardsSelectionMode()">☑️ تحديد متعدد</button>';
  if(cardsSelectionMode)h+='<button class="btn btn-soft" onclick="selAll(true)">✔️ كل المعروض</button><button class="btn btn-gray" onclick="clearSelectedCards()">✖️ إلغاء التحديد</button>';
  h+='</div></div>';
  h+='<div class="cards-kpis no-print"><div class="cards-kpi cards-kpi-total"><span>'+peopleCardIcons.idcard+'</span><div><b>'+totalCards+'</b><small>إجمالي الكروت</small></div></div><div class="cards-kpi cards-kpi-ok"><span>'+peopleCardIcons.eye+'</span><div><b>'+items.length+'</b><small>الكروت المعروضة حاليًا</small></div></div><div class="cards-kpi cards-kpi-sel"><span>'+peopleCardIcons.checks+'</span><div><b>'+selC+'</b><small>الكروت المحددة</small></div></div></div>';
  h+='<div class="cards-mode-controls cards-mode-switch no-print"><button class="btn '+(cardMode==='person'?'btn-blue':'btn-gray')+'" onclick="setCardMode(\'person\')">👤 لكل فرد</button><button class="btn '+(cardMode==='room'?'btn-blue':'btn-gray')+'" onclick="setCardMode(\'room\')">🚪 لكل غرفة</button></div>';
  if(selC)h+='<div class="card no-print cards-selection-actions"><strong>تم تحديد '+selC+' كارت</strong><div class="cards-selection-actions-buttons"><button class="btn btn-green" onclick="shareSelectedCards()">📤 مشاركة</button><button class="btn btn-blue" onclick="downloadSelectedCards()">💾 تحميل PNG</button><button class="btn btn-purple" onclick="printSel()">🖨️ طباعة</button><button class="btn btn-gray" onclick="clearSelectedCards()">✖️ إلغاء التحديد</button></div></div>';
  h+='<div class="grid3'+(cardMode==='person'?' welcome-cards-grid':'')+'" id="cardsGrid">';
  items.forEach(function(it){
    var checked=!!selectedCards[it.key];
    var handlerKey=cardHandlerKey(it.key);
    if(!it.members){
      h+=renderPersonConferenceCard(it);
      return;
    }
    h+=renderPersonConferenceCard(it);
  });
  h+='</div>';
  tab.innerHTML=h;
}
function setCardMode(m){
  var nextMode=m==='room'?'room':'person';
  if(cardMode!==nextMode){selectedCards={};cardsSelectionMode=false;}
  cardMode=nextMode;
  try{localStorage.setItem(CARDS_VIEW_MODE_KEY,cardMode)}catch(e){}
  renderCards();
}
function toggleCard(k){selectedCards[k]=!selectedCards[k];renderCards()}
function getSelectedCardKeys(){
  return Object.keys(selectedCards).filter(function(key){
    return selectedCards[key]&&typeof CardEngine!=='undefined'&&CardEngine&&typeof CardEngine.getCardByKey==='function'&&!!CardEngine.getCardByKey(key);
  });
}
function toggleCardsSelectionMode(){
  cardsSelectionMode=!cardsSelectionMode;
  if(!cardsSelectionMode)selectedCards={};
  renderCards();
}
function clearSelectedCards(){selectedCards={};renderCards()}
var cardPngDownloads={};
var cardPngFiles={};
var cardPngFilePromises={};
function waitForCardCaptureAssets(element){
  var waits=[];
  if(document.fonts&&document.fonts.ready)waits.push(document.fonts.ready.catch(function(){}));
  element.querySelectorAll('img').forEach(function(image){
    if(image.complete){
      if(typeof image.decode==='function')waits.push(image.decode().catch(function(){}));
      return;
    }
    waits.push(new Promise(function(resolve){
      function done(){image.removeEventListener('load',done);image.removeEventListener('error',done);resolve()}
      image.addEventListener('load',done);
      image.addEventListener('error',done);
    }));
  });
  return Promise.all(waits).then(function(){
    return new Promise(function(resolve){requestAnimationFrame(function(){requestAnimationFrame(resolve)})});
  });
}
function captureCardElementAsPng(element,options){
  if(typeof html2canvas!=='function')return Promise.reject(new Error('html2canvas unavailable'));
  if(!element)return Promise.reject(new Error('card element unavailable'));
  // Match the canonical 90 mm on-screen and print width at CSS 96 dpi.
  var exportWidth=90*96/25.4;
  var stage=document.createElement('div');
  var exportCard=element.cloneNode(true);
  stage.setAttribute('aria-hidden','true');
  stage.style.cssText='position:fixed;left:-10000px;top:0;width:'+exportWidth+'px;max-width:none;margin:0;background:#fff;z-index:-1;';
  exportCard.classList.remove('welcome-card-selected');
  exportCard.style.width=exportWidth+'px';
  exportCard.style.maxWidth='none';
  exportCard.style.margin='0';
  var exportMedia=exportCard.querySelector('.modern-banner-media');
  var exportImage=exportCard.querySelector('.modern-banner-image');
  if(exportMedia){
    exportMedia.style.width='100%';
    exportMedia.style.height='180px';
    exportMedia.style.flex='0 0 180px';
    exportMedia.style.overflow='hidden';
  }
  if(exportImage){
    exportImage.style.display='block';
    exportImage.style.width='100%';
    exportImage.style.height='100%';
    exportImage.style.maxWidth='none';
    exportImage.style.objectFit='cover';
  }
  exportCard.querySelectorAll('.no-print').forEach(function(control){control.remove()});
  stage.appendChild(exportCard);
  document.body.appendChild(stage);
  function removeExportStage(){if(stage.parentNode)stage.parentNode.removeChild(stage)}
  return waitForCardCaptureAssets(exportCard).then(function(){
    var bounds=exportCard.getBoundingClientRect();
    var footer=exportCard.querySelector('.welcome-card-footer');
    var footerBounds=footer?footer.getBoundingClientRect():bounds;
    var visualHeight=Math.ceil(footerBounds.bottom-bounds.top);
    var captureOptions={
      scale:2,
      backgroundColor:'#ffffff',
      useCORS:true,
      logging:false,
      scrollX:0,
      scrollY:0
    };
    Object.keys(options||{}).forEach(function(name){captureOptions[name]=options[name]});
    var capturePromise;
    try{
      capturePromise=html2canvas(exportCard,captureOptions);
    }catch(error){
      removeExportStage();
      throw error;
    }
    return capturePromise.then(function(canvas){
      var renderedWidth=Math.max(1,bounds.width);
      var ratio=canvas.width/renderedWidth;
      var cropHeight=Math.min(canvas.height,Math.ceil(visualHeight*ratio));
      if(cropHeight>=canvas.height){removeExportStage();return canvas}
      var croppedCanvas=document.createElement('canvas');
      croppedCanvas.width=canvas.width;
      croppedCanvas.height=cropHeight;
      var croppedContext=croppedCanvas.getContext('2d');
      if(!croppedContext){removeExportStage();return canvas}
      croppedContext.drawImage(canvas,0,0,canvas.width,cropHeight,0,0,canvas.width,cropHeight);
      removeExportStage();
      return croppedCanvas;
    },function(error){
      removeExportStage();
      throw error;
    });
  },function(error){
    removeExportStage();
    throw error;
  });
}
function findVisibleCardElementByKey(key){
  var cards=document.querySelectorAll('#cardsGrid .welcome-card[data-key]');
  for(var i=0;i<cards.length;i++)if(cards[i].dataset.key===key)return cards[i];
  return null;
}
function safeCardPngFilePart(value,fallback){
  var cleaned=String(value||'').trim().replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/\s+/g,'-').replace(/[. -]+$/g,'');
  return cleaned||fallback;
}
function getCardPngSignature(key){
  var card=typeof CardEngine!=='undefined'&&CardEngine&&typeof CardEngine.getCardByKey==='function'?CardEngine.getCardByKey(key):null;
  if(!card||(!card.personType&&card.type!=='room'))return '';
  var branding=card.branding||{};
  var displayColors=getConferenceBrandingDisplayColors(branding);
  var roomGuests=card.type==='room'?(card.members||[]).filter(function(member){return !member.hasLeft}).map(function(member){return [member.name||'',member.personType||'',member.bedType||'',member.extraBedPersonType||'']}):[];
  return JSON.stringify([
    'capture-v8',
    card.key||key,
    card.type||card.personType||'',
    card.name||'',
    card.conferenceName||'',
    card.houseName||'',
    card.roomNumber||'',
    card.floorName||'',
    card.bedType||'',
    card.extraBedPersonType||'',
    roomGuests,
    branding.banner||'',
    branding.bannerPrepared||'',
    branding.serviceLogo||'',
    branding.autoColors===true,
    branding.bannerPosition||'',
    branding.bannerFit||'',
    normalizeConferenceCardTheme(branding.cardTheme),
    displayColors[0],
    displayColors[1],
    branding.logo||'',
    branding.watermark||'',
    branding.primaryColor||'',
    branding.secondaryColor||'',
    branding.textColor||'',
    branding.fontFamily||''
  ]);
}
function getCardPngFile(key){
  var signature=getCardPngSignature(key);
  if(!signature)return Promise.reject(new Error('card unavailable'));
  if(cardPngFiles[key]&&cardPngFiles[key].signature===signature)return Promise.resolve(cardPngFiles[key].file);
  if(cardPngFilePromises[key]&&cardPngFilePromises[key].signature===signature)return cardPngFilePromises[key].promise;
  if(typeof html2canvas!=='function')return Promise.reject(new Error('html2canvas unavailable'));
  var card=typeof CardEngine!=='undefined'&&CardEngine&&typeof CardEngine.getCardByKey==='function'?CardEngine.getCardByKey(key):null;
  if(!card||(!card.personType&&card.type!=='room'))return Promise.reject(new Error('card unavailable'));
  var element=findVisibleCardElementByKey(key);
  if(!element)return Promise.reject(new Error('card unavailable'));
  var capturePromise=captureCardElementAsPng(element);
  var promise=capturePromise.then(function(canvas){
    return new Promise(function(resolve,reject){
      canvas.toBlob(function(blob){
        if(!blob){reject(new Error('png unavailable'));return}
        var personName=safeCardPngFilePart(card.name,'ضيف');
        var roomNumber=safeCardPngFilePart(card.roomNumber,'بدون-غرفة');
        var fileName=card.type==='room'?'بطاقة-غرفة-'+roomNumber+'.png':'بطاقة-'+personName+'-'+roomNumber+'.png';
        var file=new File([blob],fileName,{type:'image/png'});
        resolve(file);
      },'image/png');
    });
  }).then(function(file){
    if(cardPngFilePromises[key]&&cardPngFilePromises[key].promise===promise)delete cardPngFilePromises[key];
    if(getCardPngSignature(key)!==signature)return getCardPngFile(key);
    cardPngFiles[key]={signature:signature,file:file};
    return file;
  },function(error){
    if(cardPngFilePromises[key]&&cardPngFilePromises[key].promise===promise)delete cardPngFilePromises[key];
    throw error;
  });
  cardPngFilePromises[key]={signature:signature,promise:promise};
  return promise;
}
function downloadCardPngFile(file){
  var url=URL.createObjectURL(file);
  var link=document.createElement('a');
  link.download=file.name;
  link.href=url;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(function(){URL.revokeObjectURL(url)},1000);
}
function downloadCardPng(key,button){
  if(cardPngDownloads[key])return;
  cardPngDownloads[key]=true;
  var oldText=button?button.textContent:'';
  if(button){button.disabled=true;button.textContent='جارٍ الإنشاء...'}
  getCardPngFile(key).then(function(file){
    downloadCardPngFile(file);
  }).catch(function(){
    showToast('تعذر إنشاء صورة الكارت.','error');
  }).then(function(){
    delete cardPngDownloads[key];
    if(button){button.disabled=false;button.textContent=oldText}
  });
}
function selAll(v){document.querySelectorAll('#cardsGrid .guest-card').forEach(function(el){selectedCards[el.dataset.key]=v});renderCards()}
var shareCenterCardKey='';
function getShareCenterCard(){
  if(!shareCenterCardKey||typeof CardEngine==='undefined'||!CardEngine||typeof CardEngine.getCardByKey!=='function')return null;
  return CardEngine.getCardByKey(shareCenterCardKey);
}
function normalizePhoneNumber(phone){
  if(typeof window.PlatformReservationsNormalizeEgyptianWhatsAppNumber!=='function')return '';
  return window.PlatformReservationsNormalizeEgyptianWhatsAppNumber(phone);
}
function buildConferenceCardShareMessage(card){
  if(card&&card.type==='room'){
    var guestNames=(card.members||[]).filter(function(member){return !member.hasLeft}).map(function(member){return member.name||''}).filter(function(name){return !!name});
    return 'أهلاً بك في '+(card.conferenceName||'')+'\n\nالغرفة:\n'+(card.roomNumber||'')+'\n\nالبيت:\n'+(card.houseName||'')+'\n\nالدور:\n'+(card.floorName||'')+(guestNames.length?'\n\nالمقيمون:\n'+guestNames.join('\n'):'')+'\n\nنتمنى لكم مؤتمرًا مباركًا.';
  }
  return 'أهلاً بك في '+(card.conferenceName||'')+'\n\nالاسم:\n'+(card.name||'')+'\n\nالبيت:\n'+(card.houseName||'')+'\n\nالغرفة:\n'+(card.roomNumber||'')+'\n\nالدور:\n'+(card.floorName||'')+'\n\nنتمنى لك مؤتمرًا مباركًا.';
}
function setShareCenterButtonBusy(button,busy,busyText){
  if(!button)return;
  if(busy){button.dataset.originalText=button.textContent;button.disabled=true;button.textContent=busyText}
  else{button.disabled=false;button.textContent=button.dataset.originalText||button.textContent;delete button.dataset.originalText}
}
function closeShareCenter(){
  var modal=ge('shareCenterModal');
  if(modal&&modal.parentNode)modal.parentNode.removeChild(modal);
  shareCenterCardKey='';
}
function openShareCenter(key){
  if(typeof CardEngine==='undefined'||!CardEngine||typeof CardEngine.getCardByKey!=='function'){showToast('تعذر تحميل نظام الكروت.','error');return}
  var card=CardEngine.getCardByKey(key);
  if(!card||(!card.personType&&card.type!=='room')){showToast('تعذر العثور على الكارت.','error');return}
  var cardTitle=card.type==='room'?'الغرفة '+(card.roomNumber||'—'):(card.name||'ضيف');
  closeShareCenter();
  shareCenterCardKey=key;
  var overlay=document.createElement('div');
  overlay.id='shareCenterModal';
  overlay.className='overlay app-modal share-center-overlay';
  overlay.onclick=function(event){if(event.target===overlay)closeShareCenter()};
  overlay.innerHTML='<div class="modal share-center-modal" role="dialog" aria-modal="true" aria-labelledby="shareCenterTitle"><div class="mhead"><span id="shareCenterTitle">مشاركة بطاقة المؤتمر</span><span class="share-center-close" role="button" tabindex="0" onclick="closeShareCenter()">✕</span></div><div class="mbody"><div class="share-center-person"><strong>'+esc(cardTitle)+'</strong><div class="share-center-details"><span><b>الغرفة</b>'+esc(card.roomNumber||'—')+'</span><span><b>الدور</b>'+esc(card.floorName||'—')+'</span><span><b>البيت</b>'+esc(card.houseName||'—')+'</span></div></div><label class="lbl" for="shareCenterPhone">رقم الهاتف</label><input id="shareCenterPhone" class="share-center-phone" type="tel" inputmode="tel" value="'+esc(card.phone||'')+'" placeholder="اكتب أي رقم للإرسال دون حفظه"><div class="share-center-phone-note">يُستخدم هذا الرقم لهذه المشاركة فقط ولا يتم حفظه.</div><div class="share-center-actions"><button class="btn btn-green share-center-primary-action" onclick="shareCenterViaSystem(this)">📤 مشاركة الكارت</button><button class="btn btn-green" onclick="openShareCenterWhatsApp(this)">💬 فتح واتساب</button><button class="btn btn-blue" onclick="downloadShareCenterPng(this)">💾 تنزيل PNG</button></div></div></div>';
  document.body.appendChild(overlay);
  overlay.style.display='flex';
  var phoneInput=ge('shareCenterPhone');
  if(phoneInput&&!card.phone)phoneInput.focus();
}
function shareCard(k){openShareCenter(k)}
function recordLinkedConferenceOutputEvent(eventName){
  var current=getCurrentConference(),integration=window.PlatformIntegration;
  if(!current||!getCanonicalConferenceCoreLink(current.id)||!integration||typeof integration.recordConferenceOutputEvent!=='function')return false;
  integration.recordConferenceOutputEvent(current.id,eventName).catch(function(){});
  return true;
}
var selectedCardsQueue=[];
var selectedCardsQueueIndex=0;
var selectedCardsQueueMode='share';
var selectedCardsOnePhonePrepared=false;
function getCardShareTitle(card){
  return card&&card.type==='room'?'الغرفة '+(card.roomNumber||'—'):((card&&card.name)||'ضيف');
}
function closeSelectedCardsShareCenter(){
  var modal=ge('selectedCardsShareModal');
  if(modal&&modal.parentNode)modal.parentNode.removeChild(modal);
  selectedCardsQueue=[];
  selectedCardsQueueIndex=0;
  selectedCardsOnePhonePrepared=false;
}
function createSelectedCardsShareOverlay(title,content){
  var currentModal=ge('selectedCardsShareModal');
  if(currentModal&&currentModal.parentNode)currentModal.parentNode.removeChild(currentModal);
  var overlay=document.createElement('div');
  overlay.id='selectedCardsShareModal';
  overlay.className='overlay app-modal share-center-overlay';
  overlay.onclick=function(event){if(event.target===overlay)closeSelectedCardsShareCenter()};
  overlay.innerHTML='<div class="modal share-center-modal cards-bulk-share-modal" role="dialog" aria-modal="true"><div class="mhead"><span>'+esc(title)+'</span><span class="share-center-close" role="button" tabindex="0" onclick="closeSelectedCardsShareCenter()">✕</span></div><div class="mbody">'+content+'</div></div>';
  document.body.appendChild(overlay);
  overlay.style.display='flex';
  return overlay;
}
function shareSelectedCards(){
  var keys=getSelectedCardKeys();
  if(!keys.length){showToast('اختر كارتًا واحدًا على الأقل.','warning');return}
  if(keys.length===1){shareCard(keys[0]);return}
  addActivityLog('cards_share_started','تم بدء مشاركة مجموعة كروت',{details:'عدد الكروت: '+keys.length,section:'cards',entityType:'card_selection',entityId:''});
  var content='<p class="cards-bulk-share-intro">اختر طريقة مشاركة '+keys.length+' كارت.</p><div class="share-center-actions"><button class="btn btn-green share-center-primary-action" onclick="openSelectedCardsQueue(\'share\')">إرسال بالتتابع لكل صاحب</button><button class="btn btn-blue" onclick="openSelectedCardsOnePhone()">مشاركة الكروت مع رقم واحد</button></div>';
  createSelectedCardsShareOverlay('مركز مشاركة الكروت',content);
}
function downloadSelectedCards(){
  var keys=getSelectedCardKeys();
  if(!keys.length){showToast('اختر كارتًا واحدًا على الأقل.','warning');return}
  if(keys.length===1){downloadCardPng(keys[0],null);return}
  openSelectedCardsQueue('download');
}
function openSelectedCardsQueue(mode){
  selectedCardsQueue=getSelectedCardKeys();
  selectedCardsQueueIndex=0;
  selectedCardsQueueMode=mode==='download'?'download':'share';
  renderSelectedCardsQueueItem();
}
function renderSelectedCardsQueueItem(){
  if(selectedCardsQueueIndex>=selectedCardsQueue.length){
    createSelectedCardsShareOverlay('اكتملت القائمة','<div class="cards-queue-complete">✅ تمت مراجعة جميع الكروت المحددة.</div><div class="share-center-actions"><button class="btn btn-gray" onclick="closeSelectedCardsShareCenter()">إغلاق</button></div>');
    return;
  }
  var key=selectedCardsQueue[selectedCardsQueueIndex];
  var card=CardEngine.getCardByKey(key);
  if(!card){selectedCardsQueueIndex++;renderSelectedCardsQueueItem();return}
  var counter=(selectedCardsQueueIndex+1)+' من '+selectedCardsQueue.length;
  var primaryText=selectedCardsQueueMode==='download'?'💾 تنزيل الكارت الحالي':'📤 مشاركة الكارت الحالي';
  var primaryAction=selectedCardsQueueMode==='download'?'downloadSelectedQueueCard(this)':'shareSelectedQueueCard(this)';
  var content='<div class="cards-queue-counter">'+counter+'</div><div class="share-center-person"><strong>'+esc(getCardShareTitle(card))+'</strong><div class="share-center-details"><span><b>الغرفة</b>'+esc(card.roomNumber||'—')+'</span><span><b>الدور</b>'+esc(card.floorName||'—')+'</span><span><b>البيت</b>'+esc(card.houseName||'—')+'</span></div></div><label class="lbl" for="selectedQueuePhone">رقم الهاتف</label><input id="selectedQueuePhone" class="share-center-phone" type="tel" inputmode="tel" value="'+esc(card.phone||'')+'" placeholder="رقم بديل لهذه المشاركة فقط"><div class="share-center-phone-note">الرقم مؤقت ولا يتم حفظه.</div><div class="share-center-actions"><button class="btn btn-green share-center-primary-action" onclick="'+primaryAction+'">'+primaryText+'</button><button class="btn btn-gray" onclick="skipSelectedQueueCard()">تخطي والانتقال للتالي</button></div>';
  createSelectedCardsShareOverlay(selectedCardsQueueMode==='download'?'تنزيل الكروت بالتتابع':'إرسال بالتتابع لكل صاحب',content);
}
function advanceSelectedCardsQueue(){selectedCardsQueueIndex++;renderSelectedCardsQueueItem()}
function skipSelectedQueueCard(){advanceSelectedCardsQueue()}
function shareSelectedQueueCard(button){
  var key=selectedCardsQueue[selectedCardsQueueIndex];
  var card=CardEngine.getCardByKey(key);
  if(!card)return;
  if(!navigator.share||!navigator.canShare){showToast('هذا الجهاز لا يدعم مشاركة الصور مباشرة. استخدم تنزيل PNG.','warning');return}
  setShareCenterButtonBusy(button,true,'جارٍ تجهيز الكارت...');
  getCardPngFile(key).then(function(file){
    var data={title:getCardShareTitle(card),text:buildConferenceCardShareMessage(card),files:[file]};
    if(!navigator.canShare(data)){var error=new Error('file sharing unsupported');error.name='NotSupportedError';throw error}
    return navigator.share(data);
  }).then(function(){recordLinkedConferenceOutputEvent('card_shared');advanceSelectedCardsQueue()}).catch(function(error){
    if(error&&error.name==='AbortError')return;
    if(error&&error.name==='NotSupportedError'){showToast('هذا الجهاز لا يدعم مشاركة الصور مباشرة. استخدم تنزيل PNG.','warning');return}
    showToast('تعذر مشاركة صورة الكارت عبر النظام.','error');
  }).then(function(){setShareCenterButtonBusy(button,false,'')});
}
function downloadSelectedQueueCard(button){
  var key=selectedCardsQueue[selectedCardsQueueIndex];
  setShareCenterButtonBusy(button,true,'جارٍ تجهيز الكارت...');
  getCardPngFile(key).then(function(file){
    downloadCardPngFile(file);
    advanceSelectedCardsQueue();
  }).catch(function(){showToast('تعذر إنشاء صورة الكارت.','error')}).then(function(){setShareCenterButtonBusy(button,false,'')});
}
function openSelectedCardsOnePhone(){
  selectedCardsQueue=getSelectedCardKeys();
  selectedCardsOnePhonePrepared=false;
  var content='<label class="lbl" for="selectedCardsOnePhone">رقم الهاتف</label><input id="selectedCardsOnePhone" class="share-center-phone" type="tel" inputmode="tel" placeholder="أدخل الرقم المستخدم لفتح واتساب"><div class="share-center-phone-note">الرقم مؤقت ولا يتم حفظه، ولن تُرسل الملفات تلقائيًا.</div><div class="share-center-actions"><button class="btn btn-green share-center-primary-action" onclick="shareSelectedCardsFiles(this)">📤 تجهيز ومشاركة جميع الكروت</button><button id="selectedCardsOpenWhatsApp" class="btn btn-green" disabled onclick="openSelectedCardsWhatsApp()">💬 فتح واتساب يدويًا</button><button class="btn btn-blue" onclick="openSelectedCardsQueue(\'share\')">مشاركة الملفات فرديًا</button><button class="btn btn-gray" onclick="openSelectedCardsQueue(\'download\')">تحميل الملفات فرديًا</button></div>';
  createSelectedCardsShareOverlay('مشاركة الكروت مع رقم واحد',content);
}
function shareSelectedCardsFiles(button){
  var keys=selectedCardsQueue.slice();
  if(!keys.length)return;
  setShareCenterButtonBusy(button,true,'جارٍ تجهيز الكروت...');
  Promise.all(keys.map(function(key){return getCardPngFile(key)})).then(function(files){
    selectedCardsOnePhonePrepared=true;
    var whatsappButton=ge('selectedCardsOpenWhatsApp');
    if(whatsappButton)whatsappButton.disabled=false;
    if(!navigator.share||!navigator.canShare){var unavailableError=new Error('multiple file sharing unsupported');unavailableError.name='NotSupportedError';throw unavailableError}
    var data={title:'كروت المؤتمر',files:files};
    if(!navigator.canShare(data)){var error=new Error('multiple file sharing unsupported');error.name='NotSupportedError';throw error}
    return navigator.share(data).then(function(){recordLinkedConferenceOutputEvent('card_shared')});
  }).catch(function(error){
    if(error&&error.name==='AbortError')return;
    if(error&&error.name==='NotSupportedError'){showToast('هذا الجهاز لا يدعم مشاركة عدة صور مباشرة. استخدم المشاركة أو التحميل الفردي.','warning');return}
    showToast('تعذر تجهيز أو مشاركة الكروت.','error');
  }).then(function(){setShareCenterButtonBusy(button,false,'')});
}
function openSelectedCardsWhatsApp(){
  if(!selectedCardsOnePhonePrepared){showToast('جهّز ملفات الكروت أولًا.','warning');return}
  var input=ge('selectedCardsOnePhone');
  var phone=normalizePhoneNumber(input?input.value:'');
  if(!phone){showToast('أدخل رقم هاتف صحيح.','error');if(input)input.focus();return}
  if(!/^20(?:10|11|12|15)\d{8}$/.test(phone)){showToast('رقم الهاتف غير صحيح.','error');if(input)input.focus();return}
  var whatsappWindow=window.open('https://wa.me/'+phone,'conferenceWhatsAppBulkShare');
  if(!whatsappWindow){showToast('تعذر فتح واتساب. يرجى السماح بالنوافذ المنبثقة.','warning');return}
  whatsappWindow.focus();
}
function downloadShareCenterPng(button){
  var key=shareCenterCardKey;
  if(!key)return;
  downloadCardPng(key,button);
}
function shareCenterViaSystem(button){
  var card=getShareCenterCard();
  if(!card)return;
  if(!navigator.share||!navigator.canShare){showToast('هذا الجهاز لا يدعم مشاركة الصور مباشرة. يمكنك فتح واتساب أو تنزيل PNG.','warning');return}
  var linkedOutputAudit=recordLinkedConferenceOutputEvent,current=getCurrentConference();
  if(!current||!getCanonicalConferenceCoreLink(current.id))addActivityLog('card_shared','تمت مشاركة كارت واحد',{details:getCardShareTitle(card),section:'cards',entityType:card.type==='room'?'room':'person',entityId:shareCenterCardKey});
  setShareCenterButtonBusy(button,true,'جارٍ تجهيز البطاقة...');
  getCardPngFile(shareCenterCardKey).then(function(file){
    var shareData={title:card.type==='room'?'بطاقة الغرفة '+(card.roomNumber||''):'بطاقة '+(card.name||'ضيف'),text:buildConferenceCardShareMessage(card),files:[file]};
    if(!navigator.canShare(shareData)){var unsupportedError=new Error('file sharing unsupported');unsupportedError.name='NotSupportedError';throw unsupportedError}
    return navigator.share(shareData).then(function(){linkedOutputAudit('card_shared')});
  }).catch(function(error){
    if(error&&error.name==='AbortError')return;
    if(error&&error.name==='NotSupportedError'){showToast('هذا الجهاز لا يدعم مشاركة الصور مباشرة. يمكنك فتح واتساب أو تنزيل PNG.','warning');return}
    showToast('تعذر مشاركة صورة البطاقة عبر النظام.','error');
  }).then(function(){setShareCenterButtonBusy(button,false,'')});
}
function copyCardPngToClipboard(file){
  if(!navigator.clipboard||typeof navigator.clipboard.write!=='function'||typeof ClipboardItem==='undefined')return Promise.reject(new Error('image clipboard unsupported'));
  var item=new ClipboardItem({'image/png':file});
  return navigator.clipboard.write([item]);
}
function openShareCenterWhatsApp(button){
  var card=getShareCenterCard();
  var phoneInput=ge('shareCenterPhone');
  var inputPhone=phoneInput?phoneInput.value:'';
  var phone=normalizePhoneNumber(inputPhone);
  if(!card)return;
  if(!phone){showToast('أدخل رقم هاتف صحيح.','error');if(phoneInput)phoneInput.focus();return}
  if(!/^20(?:10|11|12|15)\d{8}$/.test(phone)){showToast('رقم الهاتف غير صحيح.','error');if(phoneInput)phoneInput.focus();return}
  addActivityLog('card_shared','تمت مشاركة كارت واحد',{details:getCardShareTitle(card),section:'cards',entityType:card.type==='room'?'room':'person',entityId:shareCenterCardKey});
  var whatsappUrl='https://wa.me/'+phone;
  var supportsImageClipboard=navigator.clipboard&&typeof navigator.clipboard.write==='function'&&typeof ClipboardItem!=='undefined';
  if(!supportsImageClipboard){
    var fallbackWindow=window.open(whatsappUrl,'_blank');
    if(!fallbackWindow){showToast('تعذر فتح واتساب. يرجى السماح بالنوافذ المنبثقة.','error');return}
    showToast('هذا المتصفح لا يدعم نسخ الصور، استخدم زر تنزيل PNG لإرسال الكارت.','warning');
    return;
  }
  if(!document.hasFocus()){
    showToast(
      'اضغط داخل صفحة البرنامج ثم حاول مرة أخرى.',
      '#E67E22'
    );
    return;
  }
  setShareCenterButtonBusy(button,true,'جارٍ نسخ الكارت...');
  getCardPngFile(shareCenterCardKey).then(function(file){
    return copyCardPngToClipboard(file);
  }).then(function(){
    showToast('تم نسخ الكارت. بعد فتح واتساب استخدم لصق (Ctrl+V أو Paste) لإرسال الصورة.','success');
    var whatsappWindow=window.open(
      whatsappUrl,
      'conferenceWhatsAppShare'
    );
    if(!whatsappWindow){
      showToast(
        'تم نسخ الكارت، لكن تعذر فتح واتساب. يرجى السماح بالنوافذ المنبثقة.',
        '#E67E22'
      );
      return;
    }
    whatsappWindow.focus();
  }).catch(function(error){
    var whatsappWindow=window.open(
      whatsappUrl,
      'conferenceWhatsAppShare'
    );
    if(!whatsappWindow){
      showToast(
        'تعذر فتح واتساب. يرجى السماح بالنوافذ المنبثقة.',
        '#E67E22'
      );
    }else{
      whatsappWindow.focus();
    }
    console.error(
      'تعذر نسخ صورة الكارت إلى الحافظة:',
      error
    );
    if(
      error&&
      (
        error.name==='NotAllowedError'||
        error.name==='SecurityError'
      )
    ){
      showToast(
        'رفض المتصفح نسخ الصورة أو أن الصفحة ليست في سياق آمن. استخدم زر تنزيل PNG.',
        '#E67E22'
      );
      return;
    }
    showToast(
      'هذا المتصفح لا يدعم نسخ الصور. استخدم زر تنزيل PNG.',
      '#E67E22'
    );
  }).then(function(){setShareCenterButtonBusy(button,false,'')});
}
var conferenceCardPrintCleanup=null;
function restoreConferenceCardPrint(){
  if(!conferenceCardPrintCleanup)return;
  var cleanup=conferenceCardPrintCleanup;
  conferenceCardPrintCleanup=null;
  cleanup();
}
window.addEventListener('afterprint',restoreConferenceCardPrint);
function prepareConferenceCardPrint(keys,multiple){
  restoreConferenceCardPrint();
  var keySet=new Set(keys);
  var cards=Array.from(document.querySelectorAll('#cardsGrid .guest-card'));
  var printRoot=document.createElement('div');
  printRoot.id='conferenceCardPrintRoot';
  printRoot.className=multiple?'conference-card-print-multiple':'conference-card-print-single';
  cards.filter(function(el){return keySet.has(el.dataset.key)}).forEach(function(el){
    var copy=el.cloneNode(true);
    copy.removeAttribute('id');
    copy.style.display='';
    copy.classList.remove('print-page-break','welcome-card-selected');
    copy.style.boxShadow='none';
    copy.querySelectorAll('.no-print,.welcome-card-actions,.welcome-card-selector').forEach(function(node){node.remove()});
    printRoot.appendChild(copy);
  });
  if(!printRoot.children.length)return false;
  document.body.appendChild(printRoot);
  conferenceCardPrintCleanup=function(){
    if(printRoot.parentNode)printRoot.parentNode.removeChild(printRoot);
  };
  return printRoot.children.length;
}
function printOne(k){
  if(!prepareConferenceCardPrint([k],false)){showToast('تعذر العثور على الكارت للطباعة.','error');return}
  window.print();
  recordLinkedConferenceOutputEvent('card_printed');
}
function printSel(){
  var keys=getSelectedCardKeys();
  if(!keys.length){showToast('اختر كارت واحد على الأقل.','warning');return}
  if(!prepareConferenceCardPrint(keys,true)){showToast('الكروت المحددة غير ظاهرة للطباعة.','error');return}
  window.print();
  recordLinkedConferenceOutputEvent('cards_printed');
}

// ═══════════════════════════════════════════════════════
// TAB 5: SETTINGS
// ═══════════════════════════════════════════════════════
var startupClockTimer = null;

function updateStartupDateTime(){
  var now = new Date();
  var dayName = ge('startupDayName');
  var dateText = ge('startupDateText');
  var timeText = ge('startupTimeText');
  if(dayName) dayName.textContent = now.toLocaleDateString('ar-EG', { weekday: 'long' });
  if(dateText) dateText.textContent = now.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
  if(timeText) timeText.textContent = now.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
}

function ensureStartupClock(){
  updateStartupDateTime();
  if(!startupClockTimer&&typeof setInterval==='function') startupClockTimer = setInterval(updateStartupDateTime, 30000);
}
if(typeof document!=='undefined'&&document.addEventListener){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ensureStartupClock);
  else ensureStartupClock();
}

function setApplicationMode(mode){
  var startup = mode === 'startup';
  if(startup&&window.ConferenceTemplateHousesEditor){
    window.ConferenceTemplateHousesEditor.close();
  }
  var startupScreen = ge('startupScreen');
  var topbar = ge('applicationTopbar');
  var body = ge('applicationBody');
  // The platform shell owns module navigation in both startup and conference views.
  // Conference tabs live in applicationBody; never hide the shared shell to show them.
  if(startupScreen) startupScreen.style.display = 'flex';
  if(topbar) topbar.style.display = 'none';
  if(body){
    body.style.display = startup ? 'none' : '';
    body.hidden = startup;
    body.setAttribute('aria-hidden',startup?'true':'false');
  }
  var conferenceWorkspace=ge('conferenceWorkspace');
  if(!startup){
    if(startupScreen)startupScreen.classList.add('platform-conference-active');
    var homeWorkspace=ge('platformHomeWorkspace');
    if(homeWorkspace){
      homeWorkspace.hidden=true;
      homeWorkspace.classList.remove('is-active');
      homeWorkspace.setAttribute('aria-hidden','true');
    }
    if(conferenceWorkspace){
      conferenceWorkspace.hidden=true;
      conferenceWorkspace.setAttribute('aria-hidden','true');
    }
  }
  // The date/time lives in the shared platform header, so it runs in every mode.
  ensureStartupClock();
}

/*
==================================================
Application Navigation - Central Entry Points
==================================================

قواعد مهمة:

1. أي انتقال إلى شاشة البداية أو الصفحة الرئيسية
   يجب أن يمر من خلال:
   openStartupScreen(options)

2. أي فتح لمؤتمر من شاشة البداية
   يجب أن يمر من خلال:
   openConferenceFromStartup(conferenceId)

3. يمنع تنفيذ إظهار أو إخفاء العناصر التالية مباشرة
   من أي مسار آخر:
   - startupScreen
   - appShell
   - tabs
   - tab contents

4. يمنع تعديل currentConferenceId داخل مسارات العرض فقط.
   يتم تغييره فقط عند:
   - اختيار مؤتمر
   - إنهاء مؤتمر
   - حذف مؤتمر
   - العودة الصريحة مع clearCurrentConference:true

5. حالة الواجهة تحفظ بشكل مستقل عن آخر تبويب:
   - conference_manager_view
   - conference_manager_last_tab

6. لا تضع القيمة "home" داخل مفتاح أرقام التبويبات.

أي ميزة أو زر جديد يحتاج التنقل يجب أن يستخدم
الدوال المركزية الحالية بدل إنشاء مسار مستقل.
*/
function openStartupScreen(options){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  options=options||{};
  document.body.classList.remove('accommodation-shell-active');
  var clearCurrentConference=options.clearCurrentConference===true;
  var persistView=options.persistView!==false;
  var previousCurrentConferenceId=appData.currentConferenceId;

  if(clearCurrentConference&&previousCurrentConferenceId){
    appData.currentConferenceId=null;
    if(!save()){
      appData.currentConferenceId=previousCurrentConferenceId;
      return false;
    }
  }

  showStartupConferenceList();
  setApplicationMode('startup');
  getValidApplicationTabIds().forEach(function(id){
    var content=ge('tab'+id);
    if(content)content.style.display='none';
  });
  document.querySelectorAll('[data-conference-tab]').forEach(function(tab){
    tab.classList.remove('active');
    tab.removeAttribute('aria-current');
  });
  currentApplicationView='startup';
  if(persistView)saveApplicationView('startup');
  var platformRoute=getPlatformShellPathname();
  if(platformRoute&&platformRoute.indexOf('/conference')===0){
    openConferenceWorkspace({explicitModuleEntry:true});
  }else if(platformRoute&&platformRoute.indexOf('/warehouse')===0&&
    window.PlatformIntegration&&typeof window.PlatformIntegration.reconcileRoute==='function'){
    window.PlatformIntegration.reconcileRoute();
  }else{
    showPlatformModules({preservePathname:true});
  }
  return true;
}

function conferenceStatusText(conference){
  if(conference && conference.status === 'active') return 'نشط';
  if(conference && conference.status === 'completed') return 'مكتمل';
  return '';
}



function getStartupConferenceParticipantCount(conference){
  var link=conference&&getCanonicalConferenceCoreLink(conference.id);
  if(link){
    var state=window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceParticipationState==='function'?window.PlatformIntegration.getConferenceParticipationState(conference.id):null;
    return state?state.totalCount:0;
  }
  var people = conference && conference.peopleDb && Array.isArray(conference.peopleDb.people) ? conference.peopleDb.people : [];
  var seen = {};
  var count = 0;
  people.forEach(function(person, index){
    if(!person) return;
    var key = person.id || ((person.fullName || person.name || '') + '|' + (person.phone || '')) || ('person_' + index);
    if(seen[key]) return;
    seen[key] = true;
    count++;
  });
  return count;
}

function renderStartupConferenceCards(conferences, status){
  if(!conferences.length){
    var emptyIcon=status==='completed'&&window.AppIcons
      ?'<span class="startup-empty-icon">'+window.AppIcons.icon('checkCircle','','')+'</span>'
      :'';
    return '<div class="startup-empty">'+emptyIcon+'<span>'+(status === 'active' ? 'لا توجد مؤتمرات نشطة' : 'لا توجد مؤتمرات مكتملة')+'</span></div>';
  }
  var html = '';
  conferences.forEach(function(conf){
    var days = parseInt(conf.days || ((conf.conf || {}).days), 10) || 1;
    var participantCount = getStartupConferenceParticipantCount(conf);
    var statusClass = status === 'active' ? 'startup-status-active' : 'startup-status-completed';
    var cardClass = status === 'active' ? 'startup-conference-card-active' : 'startup-conference-card-completed';
    if(conf.__startupDiscoveredRemoteId&&
      startupDiscoveredOpenBusy[conf.__startupDiscoveredRemoteId]){
      html += '<article class="startup-conference-card '+cardClass+'" aria-disabled="true" aria-busy="true">';
    }else if(conf.__startupDiscoveredRemoteId){
      html += '<article class="startup-conference-card '+cardClass+'" role="button" tabindex="0" onclick="openDiscoveredConferenceFromStartup(\''+conf.__startupDiscoveredRemoteId+'\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openDiscoveredConferenceFromStartup(\''+conf.__startupDiscoveredRemoteId+'\');}">';
    }else{
      html += '<article class="startup-conference-card '+cardClass+'" role="button" tabindex="0" onclick="openConferenceFromStartup(\''+conf.id+'\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openConferenceFromStartup(\''+conf.id+'\');}">';
    }
    html += '<div class="startup-conference-head"><span class="startup-status-badge '+statusClass+'">'+conferenceStatusText(conf)+'</span><strong>'+esc(conf.name || ((conf.conf || {}).name) || 'المؤتمر')+'</strong></div>';
    html += '<div class="startup-conference-meta">';
    html += '<span>📅 '+esc(conf.startDate || ((conf.conf || {}).startDate) || '-')+'</span>';
    html += '<span>← 📅 '+esc(conf.endDate || ((conf.conf || {}).endDate) || '-')+'</span>';
    html += '<span>📅 '+days+' أيام</span>';
    html += '<span>👥 '+participantCount+' مشارك</span>';
    html += '</div><span class="startup-conference-open">'+accommodationIcon('eye')+(status === 'active' ? 'فتح المؤتمر' : 'عرض التفاصيل')+'</span></article>';
  });
  return html;
}

var startupDiscoveredOpenBusy=Object.create(null);
function openDiscoveredConferenceFromStartup(remoteConferenceId){
  if(!window.DiscoveredConferenceOpenService||
    typeof window.DiscoveredConferenceOpenService.open!=='function')return false;
  remoteConferenceId=String(remoteConferenceId||'');
  if(startupDiscoveredOpenBusy[remoteConferenceId]){
    return startupDiscoveredOpenBusy[remoteConferenceId];
  }
  var completedSuccessfully=false;
  var flight=window.DiscoveredConferenceOpenService.open(
    remoteConferenceId,{enterApplication:true})
    .then(function(result){
      if(!result||!result.ok){
        var failedStage=result&&(result.failedStage||result.status||
          result.data&&result.data.failedStage)||'unknown';
        showToast('تعذر إكمال العملية بأمان. المرحلة: '+failedStage,'error');
      }else{
        completedSuccessfully=true;
      }
      return result;
    })
    .finally(function(){
      if(startupDiscoveredOpenBusy[remoteConferenceId]===flight){
        delete startupDiscoveredOpenBusy[remoteConferenceId];
        if(!completedSuccessfully)showStartupConferenceList();
      }
    });
  startupDiscoveredOpenBusy[remoteConferenceId]=flight;
  showStartupConferenceList();
  return flight;
}

function getStartupConferenceViewModel(){
  var discovered=window.StartupConferenceDiscovery&&
    typeof window.StartupConferenceDiscovery.getRecords==='function'
    ?window.StartupConferenceDiscovery.getRecords():[];
  var seen=Object.create(null);
  return discovered.filter(function(conference){
    var id=String(conference&&conference.id||'');
    if(!id||seen[id])return false;
    seen[id]=true;
    return true;
  }).map(function(conference){
    var view=typeof structuredClone==='function'
      ?structuredClone(conference)
      :JSON.parse(JSON.stringify(conference));
    view.__startupDiscoveredRemoteId=String(conference.id);
    return view;
  });
}

function showStartupConferenceList(){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  var conferences = getStartupConferenceViewModel();
  var activeConferences = [];
  var completedConferences = [];
  conferences.forEach(function(conf){
    if(conf.status === 'active') activeConferences.push(conf);
    if(conf.status === 'completed') completedConferences.push(conf);
  });
  var activeList = ge('startupActiveList');
  var completedList = ge('startupCompletedList');
  var activeCount = ge('startupActiveCount');
  var completedCount = ge('startupCompletedCount');
  var activeStat = ge('startupActiveStat');
  var completedStat = ge('startupCompletedStat');
  var peopleStat = ge('startupPeopleStat');
  if(activeList) activeList.innerHTML = renderStartupConferenceCards(activeConferences, 'active');
  if(completedList) completedList.innerHTML = renderStartupConferenceCards(completedConferences, 'completed');
  if(activeCount) activeCount.textContent = activeConferences.length;
  if(completedCount) completedCount.textContent = completedConferences.length;
  if(activeStat) activeStat.textContent = activeConferences.length;
  if(completedStat) completedStat.textContent = completedConferences.length;
  if(peopleStat){
    var totalParticipants = 0;
    conferences.forEach(function(conf){ totalParticipants += getStartupConferenceParticipantCount(conf); });
    peopleStat.textContent = totalParticipants;
  }
}

function returnToStartupScreen(){
  if(!openStartupScreen({clearCurrentConference:true,persistView:true}))return false;
  document.querySelectorAll('.overlay').forEach(function(modal){ modal.style.display = 'none'; });
  var completedModal = ge('completedConfModal');
  if(completedModal) completedModal.remove();
  return true;
}

function showSelectConferenceModal(){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  openStartupScreen({clearCurrentConference:false,persistView:true});
  var startupList = ge('startupConferenceList');
  if(startupList){
    startupList.style.display = 'none';
    startupList.innerHTML = '';
  }
  return;
}

function openCompletedConferencesModal(){
  var completedConfs = (appData.conferences || []).filter(function(conf){
    return conf.status === 'completed';
  });
  if(!completedConfs.length){
    alert('لا توجد مؤتمرات سابقة متاحة.');
    return;
  }
  var html = '<div id="completedConfModal" class="final-dialog-backdrop">';
  html += '<div class="final-dialog-panel final-dialog-panel-wide">';
  html += '<div class="final-dialog-title">📂 فتح مؤتمر سابق</div>';
  html += '<div class="final-dialog-list">';
  completedConfs.forEach(function(conf){
    html += '<div class="final-dialog-list-item">';
    html += '<div><div class="final-dialog-item-title">'+esc(conf.name)+'</div><div class="final-dialog-item-meta">'+esc(conf.startDate||'-')+'</div></div>';
    html += '<button class="btn btn-blue btn-sm" onclick="openPreviousConferenceById(\''+conf.id+'\');var m=ge(\'completedConfModal\');if(m)m.remove();">فتح</button>';
    html += '</div>';
  });
  html += '</div>';
  html += '<div class="final-dialog-footer"><button class="btn btn-gray final-dialog-full-action" onclick="var m=ge(\'completedConfModal\');if(m)m.remove();">إغلاق</button></div>';
  html += '</div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function openPreviousConferenceById(id){
  return openConferenceFromStartup(id);
}

/*
نقطة الدخول المركزية الوحيدة لفتح مؤتمر من شاشة البداية.
يجب أن تمر جميع بطاقات وقوائم اختيار المؤتمرات من خلال هذه الدالة.
*/
function openConferenceFromStartup(id){
  // All conference entry points use the canonical discovery/authorization path.
  return openDiscoveredConferenceFromStartup(String(id||''));
}

var conferenceBrandingDraft=null;
var conferenceBrandingColorRequest=0;
var conferenceBrandingBannerRequest=0;
var conferenceBrandingDisplayColorCache={};
function getDefaultConferenceBranding(){
  return {
    banner:'',
    bannerPrepared:'',
    serviceLogo:'',
    autoColors:false,
    bannerPosition:'center',
    bannerFit:'contain',
    cardTheme:'classic',
    logo:'',
    watermark:'',
    primaryColor:'#6C3483',
    secondaryColor:'#8E44AD',
    textColor:'#1A2A3A',
    fontFamily:"'Segoe UI',Arial,sans-serif"
  };
}
function getConferenceBrandingSettings(conference){
  var defaults=getDefaultConferenceBranding();
  var linked=conference&&getCanonicalConferenceCoreLink(conference.id);
  if(linked){
    var state=window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceBrandingState==='function'?window.PlatformIntegration.getConferenceBrandingState(conference.id):null;
    if(!state||!state.branding)return defaults;
    var canonical=state.branding;
    return {banner:canonical.banner,bannerPrepared:canonical.bannerPrepared||'',serviceLogo:canonical.serviceLogo,autoColors:canonical.autoColors===true,bannerPosition:canonical.bannerPosition, bannerFit:'cover',cardTheme:normalizeConferenceCardTheme(canonical.cardTheme),logo:'',watermark:'',primaryColor:canonical.primaryColor,secondaryColor:canonical.secondaryColor,textColor:canonical.textColor,fontFamily:defaults.fontFamily};
  }
  var branding=conference&&conference.branding?conference.branding:{};
  return {
    banner:branding.banner||branding.logo||defaults.banner,
    bannerPrepared:branding.bannerPrepared||defaults.bannerPrepared,
    serviceLogo:branding.serviceLogo||branding.watermark||branding.logo||defaults.serviceLogo,
    autoColors:branding.autoColors===true,
    bannerPosition:branding.bannerPosition==='top'||branding.bannerPosition==='bottom'?branding.bannerPosition:defaults.bannerPosition,
    bannerFit:branding.bannerFit==='cover'?'cover':defaults.bannerFit,
    cardTheme:normalizeConferenceCardTheme(branding.cardTheme),
    logo:branding.logo||defaults.logo,
    watermark:branding.watermark||defaults.watermark,
    primaryColor:branding.primaryColor||defaults.primaryColor,
    secondaryColor:branding.secondaryColor||defaults.secondaryColor,
    textColor:branding.textColor||defaults.textColor,
    fontFamily:branding.fontFamily||defaults.fontFamily
  };
}
function renderConferenceBrandingSettings(){
  var branding=conferenceBrandingDraft||getDefaultConferenceBranding();
  var h='<section class="settings-section settings-branding-section">';
  h+='<button type="button" class="settings-branding-toggle" aria-expanded="false" aria-controls="settings_branding_content" onclick="toggleConferenceBrandingSection()"><span>🎨 هوية المؤتمر</span><span id="settings_branding_arrow" class="settings-branding-toggle-arrow" aria-hidden="true">▼</span></button>';
  h+='<div id="settings_branding_content" class="settings-branding-content" aria-hidden="true">';
  h+='<div class="settings-branding-grid">';
  h+='<div class="settings-branding-field"><label class="lbl" for="branding_card_theme">تصميم الكارت</label><select id="branding_card_theme" onchange="updateConferenceBrandingPreview()"><option value="classic" '+(branding.cardTheme==='classic'?'selected':'')+'>التصميم الحالي</option><option value="modern-banner" '+(branding.cardTheme==='modern-banner'?'selected':'')+'>صورة الهيدر بعرض الكارت</option></select></div>';
  h+='<div class="settings-branding-field"><label class="lbl">📷 الصورة الدعائية للمؤتمر</label><label class="btn btn-blue settings-branding-file-button">اختيار صورة<input id="branding_banner_file" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onchange="readConferenceBrandingImage(this,\'banner\')"></label><span id="branding_banner_name" class="settings-branding-file-name">'+(branding.banner?'تم اختيار صورة دعائية':'لا توجد صورة دعائية')+'</span></div>';
  h+='<div class="settings-branding-field"><label class="lbl">🖼️ لوجو الخدمة</label><label class="btn btn-blue settings-branding-file-button">اختيار صورة<input id="branding_service_logo_file" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onchange="readConferenceBrandingImage(this,\'serviceLogo\')"></label><span id="branding_service_logo_name" class="settings-branding-file-name">'+(branding.serviceLogo?'تم اختيار لوجو الخدمة':'لا يوجد لوجو خدمة')+'</span></div>';
  h+='<div class="settings-branding-field settings-branding-auto-field"><label class="settings-branding-auto-toggle"><input id="branding_auto_colors" type="checkbox" '+(branding.autoColors?'checked':'')+' onchange="toggleConferenceBrandingAutoColors(this.checked)"><span>استخراج الألوان تلقائيًا من الصورة الدعائية</span></label></div>';
  h+='<div class="settings-branding-field"><label class="lbl" for="branding_primary_color">🎨 اللون الأساسي</label><input id="branding_primary_color" type="color" value="'+esc(branding.primaryColor)+'" oninput="prepareConferenceBrandingDraftBanner()"></div>';
  h+='<div class="settings-branding-field"><label class="lbl" for="branding_secondary_color">🎨 اللون الثانوي</label><input id="branding_secondary_color" type="color" value="'+esc(branding.secondaryColor)+'" oninput="prepareConferenceBrandingDraftBanner()"></div>';
  h+='<div class="settings-branding-field"><label class="lbl" for="branding_text_color">🖋️ لون النص</label><input id="branding_text_color" type="color" value="'+esc(branding.textColor)+'" oninput="updateConferenceBrandingPreview()"></div>';
  h+='<div class="settings-branding-field"><label class="lbl" for="branding_font_family">🔤 الخط</label><input id="branding_font_family" type="text" value="'+esc(branding.fontFamily)+'" readonly></div>';
  h+='</div>';
  h+='<div class="settings-branding-preview-title">معاينة الكارت</div><div id="branding_card_preview" class="settings-branding-preview"></div>';
  h+='<div class="settings-branding-actions"><button class="btn btn-green" onclick="saveConferenceBranding()">💾 حفظ الهوية</button><button class="btn btn-gray" onclick="resetConferenceBranding()">استعادة التصميم الافتراضي</button></div>';
  h+='</div></section>';
  return h;
}
function toggleConferenceBrandingSection(){
  var content=ge('settings_branding_content');
  if(!content)return;
  var section=content.closest('.settings-branding-section');
  var toggle=section?section.querySelector('.settings-branding-toggle'):null;
  var arrow=ge('settings_branding_arrow');
  var isOpen=content.classList.toggle('settings-branding-content-open');
  content.setAttribute('aria-hidden',isOpen?'false':'true');
  if(toggle)toggle.setAttribute('aria-expanded',isOpen?'true':'false');
  if(arrow)arrow.textContent=isOpen?'▲':'▼';
}
function readConferenceBrandingImage(input,field){
  var file=input&&input.files?input.files[0]:null;
  if(!file)return;
  if(!/^image\/(png|jpeg|webp)$/i.test(file.type||'')){
    input.value='';
    showToast('اختر صورة بصيغة PNG أو JPG أو WEBP.','error');
    return;
  }
  var reader=new FileReader();
  reader.onload=function(event){
    var isBanner=field==='banner';
    compressConferenceBrandingImage(event.target.result||'',{
      maxWidth:isBanner?1200:500,
      maxHeight:isBanner?600:500,
      quality:isBanner?.72:.75,
      backgroundColor:isBanner?(conferenceBrandingDraft&&conferenceBrandingDraft.primaryColor||'#6C3483'):'#FFFFFF'
    }).then(function(compressed){
      conferenceBrandingDraft=conferenceBrandingDraft||getDefaultConferenceBranding();
      conferenceBrandingDraft[field]=compressed;
      if(isBanner)conferenceBrandingDraft.bannerPrepared='';
      var nameElement=ge(isBanner?'branding_banner_name':'branding_service_logo_name');
      if(nameElement)nameElement.textContent=file.name;
      if(isBanner){
        var colorPromise=conferenceBrandingDraft.autoColors?applyConferenceBrandingAutoColors(compressed):Promise.resolve(false);
        colorPromise.then(function(){prepareConferenceBrandingDraftBanner()});
      }else updateConferenceBrandingPreview();
    }).catch(function(){showToast('تعذر ضغط صورة الهوية.','error')});
  };
  reader.onerror=function(){showToast('تعذر قراءة ملف الصورة.','error')};
  reader.readAsDataURL(file);
}
function conferenceBrandingColorHex(red,green,blue){
  function part(value){return Math.max(0,Math.min(255,value)).toString(16).padStart(2,'0')}
  return '#'+part(red)+part(green)+part(blue);
}
function compressConferenceBrandingImage(imageDataUrl,options){
  options=options||{};
  return new Promise(function(resolve,reject){
    if(!imageDataUrl){resolve('');return}
    var image=new Image();
    image.onload=function(){
      try{
        var maxWidth=Math.max(1,parseInt(options.maxWidth,10)||1200);
        var maxHeight=Math.max(1,parseInt(options.maxHeight,10)||600);
        var quality=typeof options.quality==='number'?Math.max(0,Math.min(1,options.quality)):.72;
        var scale=Math.min(1,maxWidth/image.naturalWidth,maxHeight/image.naturalHeight);
        var width=Math.max(1,Math.round(image.naturalWidth*scale));
        var height=Math.max(1,Math.round(image.naturalHeight*scale));
        var canvas=document.createElement('canvas');
        canvas.width=width;
        canvas.height=height;
        var context=canvas.getContext('2d');
        if(!context)throw new Error('canvas unavailable');
        context.fillStyle=options.backgroundColor||'#FFFFFF';
        context.fillRect(0,0,width,height);
        context.drawImage(image,0,0,width,height);
        resolve(canvas.toDataURL('image/jpeg',quality));
      }catch(error){reject(error)}
    };
    image.onerror=function(){reject(new Error('branding image load failed'))};
    image.src=imageDataUrl;
  });
}
function prepareConferenceBannerForHeader(imageDataUrl,backgroundColor){
  return new Promise(function(resolve,reject){
    if(!imageDataUrl){resolve('');return}
    var image=new Image();
    image.onload=function(){
      try{
        var canvas=document.createElement('canvas');
        canvas.width=900;
        canvas.height=252;
        var context=canvas.getContext('2d',{willReadFrequently:true});
        if(!context)throw new Error('canvas unavailable');
        var scale=Math.max(canvas.width/image.naturalWidth,canvas.height/image.naturalHeight);
        var drawWidth=Math.max(1,Math.round(image.naturalWidth*scale));
        var drawHeight=Math.max(1,Math.round(image.naturalHeight*scale));
        var drawX=Math.round((canvas.width-drawWidth)/2);
        var drawY=Math.round((canvas.height-drawHeight)/2);
        context.clearRect(0,0,canvas.width,canvas.height);
        context.drawImage(image,drawX,drawY,drawWidth,drawHeight);
        resolve(canvas.toDataURL('image/jpeg',.65));
      }catch(error){reject(error)}
    };
    image.onerror=function(){reject(new Error('banner load failed'))};
    image.src=imageDataUrl;
  });
}
function prepareConferenceBrandingDraftBanner(){
  conferenceBrandingDraft=syncConferenceBrandingDraftFromInputs();
  var banner=conferenceBrandingDraft.banner;
  var request=++conferenceBrandingBannerRequest;
  if(!banner){conferenceBrandingDraft.bannerPrepared='';updateConferenceBrandingPreview();return Promise.resolve('')}
  var displayColors=getConferenceBrandingDisplayColors(conferenceBrandingDraft);
  return prepareConferenceBannerForHeader(banner,displayColors[0]).then(function(prepared){
    if(request!==conferenceBrandingBannerRequest||conferenceBrandingDraft.banner!==banner)return '';
    conferenceBrandingDraft.bannerPrepared=prepared;
    updateConferenceBrandingPreview();
    return prepared;
  }).catch(function(){
    if(request===conferenceBrandingBannerRequest)updateConferenceBrandingPreview();
    return '';
  });
}
function compressConferenceBrandingDraftImages(){
  conferenceBrandingDraft=syncConferenceBrandingDraftFromInputs();
  var originalBanner=conferenceBrandingDraft.banner||'';
  var originalServiceLogo=conferenceBrandingDraft.serviceLogo||'';
  return Promise.all([
    compressConferenceBrandingImage(originalBanner,{
      maxWidth:1200,
      maxHeight:600,
      quality:.72,
      backgroundColor:conferenceBrandingDraft.primaryColor||'#6C3483'
    }),
    compressConferenceBrandingImage(originalServiceLogo,{
      maxWidth:500,
      maxHeight:500,
      quality:.75,
      backgroundColor:'#FFFFFF'
    })
  ]).then(function(images){
    conferenceBrandingDraft.banner=images[0];
    conferenceBrandingDraft.serviceLogo=images[1];
    if(images[0]!==originalBanner)conferenceBrandingDraft.bannerPrepared='';
    return conferenceBrandingDraft;
  });
}
function extractConferenceBannerColors(dataUrl){
  return new Promise(function(resolve,reject){
    if(!dataUrl){reject(new Error('banner unavailable'));return}
    var image=new Image();
    image.onload=function(){
      try{
        var canvas=document.createElement('canvas');
        canvas.width=48;
        canvas.height=48;
        var context=canvas.getContext('2d',{willReadFrequently:true});
        if(!context)throw new Error('canvas unavailable');
        context.drawImage(image,0,0,canvas.width,canvas.height);
        var pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
        var buckets={};
        for(var i=0;i<pixels.length;i+=4){
          if(pixels[i+3]<128)continue;
          var red=pixels[i],green=pixels[i+1],blue=pixels[i+2];
          if(red>238&&green>238&&blue>238)continue;
          if(red<22&&green<22&&blue<22)continue;
          var max=Math.max(red,green,blue),min=Math.min(red,green,blue);
          if(max-min<18)continue;
          var qr=Math.min(255,Math.round(red/32)*32);
          var qg=Math.min(255,Math.round(green/32)*32);
          var qb=Math.min(255,Math.round(blue/32)*32);
          var key=qr+'|'+qg+'|'+qb;
          if(!buckets[key])buckets[key]={red:0,green:0,blue:0,count:0,score:0};
          buckets[key].red+=red;
          buckets[key].green+=green;
          buckets[key].blue+=blue;
          buckets[key].count++;
          buckets[key].score+=(max-min)/255;
        }
        var colors=Object.keys(buckets).map(function(key){
          var bucket=buckets[key];
          return {
            red:Math.round(bucket.red/bucket.count),
            green:Math.round(bucket.green/bucket.count),
            blue:Math.round(bucket.blue/bucket.count),
            weight:bucket.count*(1+bucket.score/bucket.count)
          };
        }).sort(function(a,b){return b.weight-a.weight});
        if(!colors.length)throw new Error('colors unavailable');
        var primary=colors[0];
        var secondary=null;
        for(var c=1;c<colors.length;c++){
          var candidate=colors[c];
          var distance=Math.sqrt(Math.pow(primary.red-candidate.red,2)+Math.pow(primary.green-candidate.green,2)+Math.pow(primary.blue-candidate.blue,2));
          if(distance>=85){secondary=candidate;break}
        }
        if(!secondary)throw new Error('secondary color unavailable');
        resolve([
          conferenceBrandingColorHex(primary.red,primary.green,primary.blue),
          conferenceBrandingColorHex(secondary.red,secondary.green,secondary.blue)
        ]);
      }catch(error){reject(error)}
    };
    image.onerror=function(){reject(new Error('banner load failed'))};
    image.src=dataUrl;
  });
}
function loadConferenceBrandingDisplayColors(banner){
  if(!banner)return Promise.resolve(null);
  var cached=conferenceBrandingDisplayColorCache[banner];
  if(cached&&cached.colors)return Promise.resolve(cached.colors);
  if(cached&&cached.promise)return cached.promise;
  var promise=extractConferenceBannerColors(banner).then(function(colors){
    conferenceBrandingDisplayColorCache[banner]={colors:colors};
    if(currentTab===4)setTimeout(function(){renderCards()},0);
    if(ge('branding_card_preview'))setTimeout(function(){updateConferenceBrandingPreview()},0);
    return colors;
  }).catch(function(){
    delete conferenceBrandingDisplayColorCache[banner];
    return null;
  });
  conferenceBrandingDisplayColorCache[banner]={promise:promise};
  return promise;
}
function getConferenceBrandingDisplayColors(branding){
  branding=branding||{};
  var manualColors=[branding.primaryColor||'#6C3483',branding.secondaryColor||'#8E44AD'];
  var banner=branding.banner||branding.logo||'';
  if(!branding.autoColors||!banner)return manualColors;
  var cached=conferenceBrandingDisplayColorCache[banner];
  if(cached&&cached.colors)return cached.colors.slice();
  loadConferenceBrandingDisplayColors(banner);
  return manualColors;
}
function setConferenceBrandingColorControlsDisabled(disabled){
  var primary=ge('branding_primary_color');
  var secondary=ge('branding_secondary_color');
  if(primary)primary.disabled=!!disabled;
  if(secondary)secondary.disabled=!!disabled;
  if(primary&&primary.parentNode)primary.parentNode.classList.toggle('settings-branding-color-disabled',!!disabled);
  if(secondary&&secondary.parentNode)secondary.parentNode.classList.toggle('settings-branding-color-disabled',!!disabled);
}
function applyConferenceBrandingAutoColors(dataUrl){
  conferenceBrandingDraft=conferenceBrandingDraft||getDefaultConferenceBranding();
  var banner=dataUrl||conferenceBrandingDraft.banner;
  var request=++conferenceBrandingColorRequest;
  if(!banner){updateConferenceBrandingPreview();return Promise.resolve(false)}
  return loadConferenceBrandingDisplayColors(banner).then(function(colors){
    if(request!==conferenceBrandingColorRequest||!conferenceBrandingDraft.autoColors||conferenceBrandingDraft.banner!==banner)return false;
    updateConferenceBrandingPreview();
    return !!colors;
  }).catch(function(){
    if(request===conferenceBrandingColorRequest)updateConferenceBrandingPreview();
    return false;
  });
}
function toggleConferenceBrandingAutoColors(enabled){
  conferenceBrandingDraft=conferenceBrandingDraft||getDefaultConferenceBranding();
  conferenceBrandingDraft.autoColors=!!enabled;
  setConferenceBrandingColorControlsDisabled(enabled);
  if(enabled)applyConferenceBrandingAutoColors(conferenceBrandingDraft.banner).then(function(){prepareConferenceBrandingDraftBanner()});
  else{conferenceBrandingColorRequest++;prepareConferenceBrandingDraftBanner()}
}
function syncConferenceBrandingDraftFromInputs(){
  conferenceBrandingDraft=conferenceBrandingDraft||getDefaultConferenceBranding();
  var primary=ge('branding_primary_color');
  var secondary=ge('branding_secondary_color');
  var textColor=ge('branding_text_color');
  var font=ge('branding_font_family');
  var autoColors=ge('branding_auto_colors');
  var cardTheme=ge('branding_card_theme');
  if(primary)conferenceBrandingDraft.primaryColor=primary.value||'#6C3483';
  if(secondary)conferenceBrandingDraft.secondaryColor=secondary.value||'#8E44AD';
  if(textColor)conferenceBrandingDraft.textColor=textColor.value||'#1A2A3A';
  if(font)conferenceBrandingDraft.fontFamily=font.value||"'Segoe UI',Arial,sans-serif";
  if(autoColors)conferenceBrandingDraft.autoColors=!!autoColors.checked;
  if(cardTheme)conferenceBrandingDraft.cardTheme=normalizeConferenceCardTheme(cardTheme.value);
  return conferenceBrandingDraft;
}
function updateConferenceBrandingPreview(){
  var preview=ge('branding_card_preview');
  if(!preview)return;
  var current=getCurrentConference();
  var conf=current&&current.conf?current.conf:{};
  var branding=syncConferenceBrandingDraftFromInputs();
  setConferenceBrandingColorControlsDisabled(branding.autoColors);
  preview.innerHTML=renderPersonConferenceCard({
    key:'branding-preview',
    name:'اسم الضيف',
    conferenceName:conf.name||(current&&current.name)||'المؤتمر',
    houseName:'بيت المؤتمر',
    room:'101',
    floor:'الدور الأول',
    branding:branding
  });
}
function resetConferenceBranding(){
  conferenceBrandingDraft=getDefaultConferenceBranding();
  var primary=ge('branding_primary_color');
  var secondary=ge('branding_secondary_color');
  var textColor=ge('branding_text_color');
  var font=ge('branding_font_family');
  var bannerInput=ge('branding_banner_file');
  var serviceLogoInput=ge('branding_service_logo_file');
  var autoColors=ge('branding_auto_colors');
  var cardTheme=ge('branding_card_theme');
  if(primary)primary.value=conferenceBrandingDraft.primaryColor;
  if(secondary)secondary.value=conferenceBrandingDraft.secondaryColor;
  if(textColor)textColor.value=conferenceBrandingDraft.textColor;
  if(font)font.value=conferenceBrandingDraft.fontFamily;
  if(bannerInput)bannerInput.value='';
  if(serviceLogoInput)serviceLogoInput.value='';
  if(autoColors)autoColors.checked=false;
  if(cardTheme)cardTheme.value=conferenceBrandingDraft.cardTheme;
  if(ge('branding_banner_name'))ge('branding_banner_name').textContent='لا توجد صورة دعائية';
  if(ge('branding_service_logo_name'))ge('branding_service_logo_name').textContent='لا يوجد لوجو خدمة';
  setConferenceBrandingColorControlsDisabled(false);
  updateConferenceBrandingPreview();
}
function saveConferenceBranding(){
  var current=getCurrentConference();
  if(!current)return Promise.resolve(false);
  var previousBranding=current.branding;
  var previousCardTheme=normalizeConferenceCardTheme((previousBranding||{}).cardTheme);
  var previousUpdatedAt=current.updatedAt;
  var branding=syncConferenceBrandingDraftFromInputs();
  var duplicateLegacyLogo=!!branding.logo&&branding.logo===branding.banner;
  var duplicateLegacyWatermark=!!branding.watermark&&branding.watermark===branding.serviceLogo;
  return compressConferenceBrandingDraftImages().then(function(){
    branding=syncConferenceBrandingDraftFromInputs();
    return branding.banner&&!branding.bannerPrepared?prepareConferenceBrandingDraftBanner():branding.bannerPrepared||'';
  }).then(function(){
    branding=syncConferenceBrandingDraftFromInputs();
    var linked=getCanonicalConferenceCoreLink(current.id);
    if(linked){
      var integration=window.PlatformIntegration;
      var state=integration&&integration.getConferenceBrandingState(current.id);
      if(!state||!state.branding)throw {code:'CANONICAL_CONFERENCE_BRANDING_NOT_HYDRATED'};
      var before=state.branding;
      var actions=[];
      actions.push(['SETTINGS_UPDATE',{autoColors:branding.autoColors===true,bannerPosition:branding.bannerPosition||'center',cardTheme:normalizeConferenceCardTheme(branding.cardTheme),primaryColor:branding.primaryColor||'#6C3483',secondaryColor:branding.secondaryColor||'#8E44AD',textColor:branding.textColor||'#1A2A3A'}]);
      if((branding.banner||'')!==(before.banner||''))actions.push([branding.banner?'BANNER_SET':'BANNER_REMOVE',branding.banner?{image:branding.banner}:{}]);
      if((branding.serviceLogo||'')!==(before.serviceLogo||''))actions.push([branding.serviceLogo?'SERVICE_LOGO_SET':'SERVICE_LOGO_REMOVE',branding.serviceLogo?{image:branding.serviceLogo}:{}]);
      return actions.reduce(function(chain,item){return chain.then(function(){return integration.mutateConferenceBranding(current.id,item[0],item[1])})},Promise.resolve()).then(function(){
        return prepareConferenceBannerForHeader(branding.banner||'',branding.primaryColor).then(function(prepared){integration.setConferenceBrandingPreparedBanner(current.id,prepared)});
      }).then(function(){
        conferenceBrandingDraft=getConferenceBrandingSettings(current);
        if(currentTab===4)renderCards();
        showToast('✅ تم حفظ هوية المؤتمر');
        return true;
      });
    }
    var storedBranding={
      banner:branding.banner||'',
      bannerPrepared:branding.bannerPrepared||'',
      serviceLogo:branding.serviceLogo||'',
      autoColors:branding.autoColors===true,
      bannerPosition:branding.bannerPosition||'center',
      bannerFit:branding.bannerFit==='contain'?'contain':'cover',
      cardTheme:normalizeConferenceCardTheme(branding.cardTheme),
      logo:duplicateLegacyLogo?'':(branding.logo||''),
      watermark:duplicateLegacyWatermark?'':(branding.watermark||''),
      primaryColor:branding.primaryColor||'#6C3483',
      secondaryColor:branding.secondaryColor||'#8E44AD',
      textColor:branding.textColor||'#1A2A3A',
      fontFamily:branding.fontFamily||"'Segoe UI',Arial,sans-serif"
    };
    current.branding=storedBranding;
    current.updatedAt=new Date().toISOString();
    if(save()===false){
      current.branding={
        banner:storedBranding.banner,
        bannerPrepared:'',
        serviceLogo:storedBranding.serviceLogo,
        autoColors:storedBranding.autoColors,
        bannerPosition:storedBranding.bannerPosition,
        bannerFit:storedBranding.bannerFit,
        cardTheme:storedBranding.cardTheme,
        logo:storedBranding.logo,
        watermark:storedBranding.watermark,
        primaryColor:storedBranding.primaryColor,
        secondaryColor:storedBranding.secondaryColor,
        textColor:storedBranding.textColor,
        fontFamily:storedBranding.fontFamily
      };
      current.updatedAt=new Date().toISOString();
      if(save()!==false){
        addActivityLog('branding_updated','تم تعديل هوية المؤتمر',{section:'settings',entityType:'conference',entityId:current.id});
        if(previousCardTheme!==storedBranding.cardTheme)addActivityLog('card_theme_changed','تم تغيير تصميم الكروت',{details:storedBranding.cardTheme==='modern-banner'?'صورة الهيدر بعرض الكارت':'التصميم الحالي',section:'cards',entityType:'conference',entityId:current.id});
        conferenceBrandingDraft=getConferenceBrandingSettings(current);
        if(currentTab===4)renderCards();
        showToast('✅ تم حفظ الهوية دون النسخة المحسنة للبنر لتوفير المساحة');
        return true;
      }
      current.branding=previousBranding;
      current.updatedAt=previousUpdatedAt;
      showToast('تعذر حفظ الهوية. قد تكون الصور أكبر من مساحة التخزين المتاحة.','error');
      return false;
    }
    addActivityLog('branding_updated','تم تعديل هوية المؤتمر',{section:'settings',entityType:'conference',entityId:current.id});
    if(previousCardTheme!==storedBranding.cardTheme)addActivityLog('card_theme_changed','تم تغيير تصميم الكروت',{details:storedBranding.cardTheme==='modern-banner'?'صورة الهيدر بعرض الكارت':'التصميم الحالي',section:'cards',entityType:'conference',entityId:current.id});
    conferenceBrandingDraft=getConferenceBrandingSettings(current);
    if(currentTab===4)renderCards();
    showToast('✅ تم حفظ هوية المؤتمر');
    return true;
  }).catch(function(){
    current.branding=previousBranding;
    current.updatedAt=previousUpdatedAt;
    showToast('تعذر ضغط صور الهوية.','error');
    return false;
  });
}

function activityLogSectionTitle(section){
  var titles={conference:'المؤتمر',accommodation:'التسكين',cards:'الكروت',settings:'الإعدادات',general:'عام'};
  return titles[section]||'عام';
}
function renderActivityLogSection(){
  var current=getCurrentConference(),linked=current&&getCanonicalConferenceCoreLink(current.id);
  return '<section class="settings-section settings-branding-section activity-log-section"><button type="button" class="settings-branding-toggle" aria-expanded="false" aria-controls="settings_activity_log_content" onclick="toggleActivityLogSection()"><span>سجل العمليات</span><span id="settings_activity_log_arrow" class="settings-branding-toggle-arrow" aria-hidden="true">▼</span></button><div id="settings_activity_log_content" class="settings-branding-content activity-log-content" aria-hidden="true"><div class="activity-log-filters"><select id="activityLogSectionFilter" onchange="renderActivityLog()"><option value="all">الكل</option><option value="conference">المؤتمر</option><option value="accommodation">التسكين</option><option value="cards">الكروت</option><option value="settings">الإعدادات</option><option value="general">عام</option></select><input id="activityLogSearch" type="search" placeholder="بحث في عنوان العملية أو التفاصيل" oninput="renderActivityLog()"></div><div id="activityLogList" class="activity-log-list"></div>'+(linked?'':'<div class="activity-log-actions"><button class="btn btn-red btn-sm" onclick="clearActivityLog()">مسح سجل العمليات</button></div>')+'</div></section>';
}
function toggleActivityLogSection(){
  var content=ge('settings_activity_log_content');
  if(!content)return;
  var section=content.closest('.activity-log-section');
  var toggle=section?section.querySelector('.settings-branding-toggle'):null;
  var arrow=ge('settings_activity_log_arrow');
  var isOpen=content.classList.toggle('settings-branding-content-open');
  content.setAttribute('aria-hidden',isOpen?'false':'true');
  if(toggle)toggle.setAttribute('aria-expanded',isOpen?'true':'false');
  if(arrow)arrow.textContent=isOpen?'▲':'▼';
}
function renderActivityLog(){
  var list=ge('activityLogList');
  if(!list)return;
  var conference=getCurrentConference();
  var linked=conference&&getCanonicalConferenceCoreLink(conference.id);
  var activityState=linked&&window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceActivityState==='function'?window.PlatformIntegration.getConferenceActivityState(conference.id):null;
  var entries=linked?(activityState&&activityState.items||[]):(conference&&Array.isArray(conference.activityLog)?conference.activityLog.slice():[]);
  var sectionFilter=ge('activityLogSectionFilter');
  var searchInput=ge('activityLogSearch');
  var section=sectionFilter?sectionFilter.value:'all';
  var search=String(searchInput?searchInput.value:'').trim().toLowerCase();
  entries.sort(function(a,b){return String(b.createdAt||'').localeCompare(String(a.createdAt||''))});
  entries=entries.filter(function(entry){
    if(section!=='all'&&entry.section!==section)return false;
    if(!search)return true;
    return String((entry.title||'')+' '+(entry.details||'')).toLowerCase().indexOf(search)!==-1;
  });
  if(!entries.length){list.innerHTML='<div class="ui-state settings-empty-state">لا توجد عمليات مسجلة حتى الآن</div>';return}
  var h='';
  entries.forEach(function(entry){
    var createdAt=new Date(entry.createdAt||'');
    var dateText=isNaN(createdAt.getTime())?'—':createdAt.toLocaleString('ar-EG',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
    h+='<article class="activity-log-item"><time>'+esc(dateText)+'</time><strong>'+esc(entry.title||'عملية غير محددة')+'</strong>';
    if(entry.details)h+='<p>'+esc(entry.details)+'</p>';
    h+='<span>القسم: '+esc(activityLogSectionTitle(entry.section))+'</span></article>';
  });
  list.innerHTML=h;
}
function clearActivityLog(){
  var conference=getCurrentConference();
  if(!conference)return;
  if(getCanonicalConferenceCoreLink(conference.id))return false;
  if(!confirm('هل أنت متأكد من مسح سجل العمليات لهذا المؤتمر؟ لا يمكن التراجع عن هذا الإجراء.'))return;
  conference.activityLog=[];
  addActivityLog('activity_log_cleared','تم مسح سجل العمليات',{section:'settings',entityType:'conference',entityId:conference.id});
  renderActivityLog();
}

function updateAccommodationV3Setting(field,value){
  var current=getCurrentConference();
  if(!current)return false;
  var plan=getConferenceAccommodationPlan(current);
  if(field==='pricingMode'){
    if(ACCOMMODATION_V3_PRICING_MODES.indexOf(value)===-1)return false;
    plan.pricingMode=value;
  }else if(
    field==='personNight'||field==='roomNight'||field==='personDay'||
    field==='roomDay'||field==='packagePrice'||field==='packageDayPrice'
  ){
    var price=Number(value);
    if(!isFinite(price)||price<0){
      alert('يجب إدخال سعر صحيح غير سالب.');
      renderSettings();
      return false;
    }
    plan.prices[field]=price;
  }else{
    return false;
  }
  var integration=window.PlatformIntegration;
  var canonicalState=integration&&typeof integration.getConferenceAccommodationState==='function'
    ?integration.getConferenceAccommodationState(current.id):null;
  if(canonicalState){
    integration.mutateConferenceAccommodationPricing(current.id,plan).then(function(){
      if(ge('tab2')&&ge('tab2').style.display!=='none'&&typeof renderAccounts==='function')renderAccounts();
      else renderSettings();
    }).catch(handleCanonicalAccommodationMutationError);
    return true;
  }
  if(!requireLocalOnlyAccommodationMutation())return false;
  if(!save())return false;
  if(ge('tab2')&&ge('tab2').style.display!=='none'&&typeof renderAccounts==='function')renderAccounts();
  else renderSettings();
  return true;
}

function updateAccommodationV3RoomTypePrice(roomType,value){
  var current=getCurrentConference();
  if(!current)return false;
  var validTypes=['single','double','triple','quadruple','quintuple','sextuple','sevenPlus'];
  if(validTypes.indexOf(roomType)===-1)return false;
  var price=Number(value);
  if(!isFinite(price)||price<0){
    alert('يجب إدخال سعر صحيح غير سالب.');
    renderSettings();
    return false;
  }
  var plan=getConferenceAccommodationPlan(current);
  plan.roomTypePrices[roomType]=price;
  var integration=window.PlatformIntegration;
  var canonicalState=integration&&typeof integration.getConferenceAccommodationState==='function'
    ?integration.getConferenceAccommodationState(current.id):null;
  if(canonicalState){
    integration.mutateConferenceAccommodationPricing(current.id,plan).then(function(){renderSettings();}).catch(handleCanonicalAccommodationMutationError);
    return true;
  }
  if(!requireLocalOnlyAccommodationMutation())return false;
  if(!save())return false;
  renderSettings();
  return true;
}

function renderAccommodationV3Settings(conference){
  var plan=getConferenceAccommodationPlan(conference);
  var summary=calculateAccommodationSummary(conference);
  var typeLabels={
    single:'سنجل',
    double:'دبل',
    triple:'ثلاثي',
    quadruple:'رباعي',
    quintuple:'خماسي',
    sextuple:'سداسي',
    sevenPlus:'سباعي فأكثر'
  };
  var modeLabels={
    per_person_night:'Person Night',
    per_room_night:'Room Night',
    per_person_day:'لكل شخص في اليوم',
    per_room_day:'لكل غرفة في اليوم',
    fixed_package:'Fixed Package',
    per_day_package:'باقة لكل يوم',
    room_type:'Room Type'
  };
  var html='<div class="v3-engine-body">';
  html+='<div class="settings-branding-grid">';
  html+='<div class="settings-branding-field"><label class="lbl">نوع التسعير</label><select onchange="updateAccommodationV3Setting(\'pricingMode\',this.value)">';
  ACCOMMODATION_V3_PRICING_MODES.forEach(function(mode){
    html+='<option value="'+mode+'" '+(plan.pricingMode===mode?'selected':'')+'>'+modeLabels[mode]+'</option>';
  });
  html+='</select></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر Person Night</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.personNight)+'" onchange="updateAccommodationV3Setting(\'personNight\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر Room Night</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.roomNight)+'" onchange="updateAccommodationV3Setting(\'roomNight\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الشخص في اليوم</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.personDay)+'" onchange="updateAccommodationV3Setting(\'personDay\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الغرفة في اليوم</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.roomDay)+'" onchange="updateAccommodationV3Setting(\'roomDay\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الباقة الثابتة</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.packagePrice)+'" onchange="updateAccommodationV3Setting(\'packagePrice\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الباقة اليومية</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.packageDayPrice)+'" onchange="updateAccommodationV3Setting(\'packageDayPrice\',this.value)"></div>';
  html+='</div>';
  html+='<div class="settings-section-title" style="margin-top:12px">أسعار أنواع الغرف</div><div class="settings-branding-grid">';
  Object.keys(typeLabels).forEach(function(key){
    html+='<div class="settings-branding-field"><label class="lbl">'+typeLabels[key]+'</label><input type="number" min="0" step="0.5" value="'+esc(plan.roomTypePrices[key]||0)+'" onchange="updateAccommodationV3RoomTypePrice(\''+key+'\',this.value)"></div>';
  });
  html+='</div>';
  html+='<div class="stats" style="margin-top:12px">';
  html+='<div class="stat-card"><div class="stat-val">'+summary.totalPersons+'</div><div class="stat-lbl">إجمالي الأشخاص</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+summary.totalPersonNights+'</div><div class="stat-lbl">Person Nights</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+summary.totalPersonDays+'</div><div class="stat-lbl">Person Days</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+summary.occupiedRooms+'</div><div class="stat-lbl">الغرف المشغولة</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+summary.roomNights+'</div><div class="stat-lbl">Room Nights</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+summary.roomDays+'</div><div class="stat-lbl">Room Days</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+Math.round(summary.occupancyRate*100)/100+'%</div><div class="stat-lbl">نسبة الإشغال</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+esc(summary.totalCost)+'</div><div class="stat-lbl">إجمالي الإقامة</div></div>';
  html+='</div>';
  html+='<div style="overflow-x:auto;margin-top:12px"><table><thead><tr><th>الليلة</th><th>من</th><th>إلى</th><th>الأشخاص</th><th>الغرف المشغولة</th><th>نسبة الإشغال</th><th>تكلفة الليلة</th></tr></thead><tbody>';
  if(!summary.dailySummary.length){
    html+='<tr><td colspan="7" class="ui-state settings-empty-state">لا توجد ليالٍ في جدول المؤتمر.</td></tr>';
  }else{
    summary.dailySummary.forEach(function(item){
      html+='<tr><td>ليلة '+item.night+'</td><td>'+esc(formatConferenceScheduleDate(item.date))+'</td><td>'+esc(formatConferenceScheduleDate(item.nextDate))+'</td><td>'+item.persons+'</td><td>'+item.occupiedRooms+'</td><td>'+Math.round(item.occupancyRate*100)/100+'%</td><td>'+esc(item.cost)+'</td></tr>';
    });
  }
  html+='</tbody></table></div>';
  html+='<div class="settings-section-title" style="margin-top:12px">جدول أيام الإقامة</div>';
  html+='<div style="overflow-x:auto;margin-top:8px"><table><thead><tr><th>اليوم</th><th>التاريخ</th><th>الأشخاص</th><th>الغرف المشغولة</th><th>تكلفة اليوم</th></tr></thead><tbody>';
  if(!summary.daySummary.length){
    html+='<tr><td colspan="5" class="ui-state settings-empty-state">لا توجد أيام في جدول المؤتمر.</td></tr>';
  }else{
    summary.daySummary.forEach(function(item){
      html+='<tr><td>اليوم '+item.dayNumber+'</td><td>'+esc(formatConferenceScheduleDate(item.date))+'</td><td>'+item.persons+'</td><td>'+item.occupiedRooms+'</td><td>'+esc(item.cost)+'</td></tr>';
    });
  }
  html+='</tbody></table></div></div>';
  return html;
}

function updateAirConditioningV3Setting(field,value){
  var current=getCurrentConference();
  if(!current)return false;
  var integration=window.PlatformIntegration,state=integration&&integration.getConferenceAirConditioningState&&integration.getConferenceAirConditioningState(current.id);
  if(state){
    var config=state.defaultConfiguration,payload={enabled:config.enabled!==false,pricingBasis:config.pricingBasis,timeBasis:config.timeBasis,durationBasis:config.durationBasis,unitPrice:Number(config.unitPrice||0),fixedAmount:config.fixedAmount,includeEmptyRooms:config.includeEmptyRooms===true,includeClosedRooms:config.includeClosedRooms===true,unitsCount:config.unitsCount};
    if(field==='enabled'||field==='includeEmptyRooms'||field==='includeClosedRooms')payload[field]=value===true||value==='true';
    else if(field==='pricingBasis'){if(['PER_PERSON','PER_ROOM','PER_UNIT','FIXED','INCLUDED'].indexOf(value)<0)return false;payload.pricingBasis=value;payload.fixedAmount=value==='FIXED'?Number(config.fixedAmount||0):null;}
    else if(field==='unitPrice'||field==='fixedAmount'){value=Number(value);if(!isFinite(value)||value<0)return false;payload[field]=value;}
    else return false;
    if(payload.pricingBasis!=='FIXED')payload.fixedAmount=null;
    integration.mutateConferenceAirConditioning(current.id,'CONFERENCE',null,'SET',payload).then(function(){renderSettings();if(typeof renderAccounts==='function')renderAccounts()}).catch(handleCanonicalAccommodationMutationError);return true;
  }
  var plan=getConferenceAirConditioningPlan(current);
  if(field==='enabled'||field==='includeEmptyRooms'||field==='includeClosedRooms'){
    plan[field]=value===true||value==='true';
  }else if(field==='pricingMode'){
    if(AIR_CONDITIONING_V3_PRICING_MODES.indexOf(value)===-1)return false;
    plan.pricingMode=value;
  }else if(
    field==='personDay'||field==='roomDay'||field==='unitDay'||
    field==='fixedPackage'||field==='packageDayPrice'
  ){
    var price=Number(value);
    if(!isFinite(price)||price<0){
      alert('يجب إدخال سعر صحيح غير سالب.');
      renderSettings();
      return false;
    }
    plan.prices[field]=price;
  }else{
    return false;
  }
  if(!save())return false;
  if(ge('tab2')&&ge('tab2').style.display!=='none'&&typeof renderAccounts==='function')renderAccounts();
  else renderSettings();
  return true;
}

function renderAirConditioningV3Settings(conference){
  var integration=window.PlatformIntegration,state=integration&&integration.getConferenceAirConditioningState&&integration.getConferenceAirConditioningState(conference.id);
  if(state){
    var config=state.defaultConfiguration,summary=calculateAirConditioningSummary(conference),labels={PER_PERSON:'لكل شخص في اليوم',PER_ROOM:'لكل غرفة في اليوم',PER_UNIT:'لكل جهاز في اليوم',FIXED:'باقة ثابتة للمؤتمر',INCLUDED:'التكييف مشمول'},html='<div class="v3-engine-body"><div class="settings-branding-grid">';
    html+='<div class="settings-branding-field"><label class="settings-branding-auto-toggle"><input type="checkbox" '+(config.enabled!==false?'checked':'')+' onchange="updateAirConditioningV3Setting(\'enabled\',this.checked)"><span>تفعيل حساب التكييف</span></label></div>';
    html+='<div class="settings-branding-field"><label class="lbl">نوع التسعير</label><select onchange="updateAirConditioningV3Setting(\'pricingBasis\',this.value)">';['PER_PERSON','PER_ROOM','PER_UNIT','FIXED','INCLUDED'].forEach(function(basis){html+='<option value="'+basis+'" '+(config.pricingBasis===basis?'selected':'')+'>'+labels[basis]+'</option>'});html+='</select></div>';
    html+='<div class="settings-branding-field"><label class="lbl">سعر الغرفة في اليوم</label><input type="number" min="0" step="0.5" value="'+esc(config.unitPrice||0)+'" onchange="updateAirConditioningV3Setting(\'unitPrice\',this.value)"></div>';
    html+='<div class="settings-branding-field"><label class="lbl">مبلغ الباقة الثابتة</label><input type="number" min="0" step="0.5" value="'+esc(config.fixedAmount||0)+'" onchange="updateAirConditioningV3Setting(\'fixedAmount\',this.value)"></div>';
    html+='<div class="settings-branding-field"><label class="settings-branding-auto-toggle"><input type="checkbox" '+(config.includeEmptyRooms?'checked':'')+' onchange="updateAirConditioningV3Setting(\'includeEmptyRooms\',this.checked)"><span>احتساب الغرف الفارغة</span></label></div>';
    html+='<div class="settings-branding-field"><label class="settings-branding-auto-toggle"><input type="checkbox" '+(config.includeClosedRooms?'checked':'')+' onchange="updateAirConditioningV3Setting(\'includeClosedRooms\',this.checked)"><span>احتساب الغرف المغلقة</span></label></div></div>';
    html+='<div class="stats" style="margin-top:12px"><div class="stat-card"><div class="stat-val">'+summary.totalPersonDays+'</div><div class="stat-lbl">Person Days</div></div><div class="stat-card"><div class="stat-val">'+summary.totalRoomDays+'</div><div class="stat-lbl">Room Days</div></div><div class="stat-card"><div class="stat-val">'+summary.totalUnitDays+'</div><div class="stat-lbl">Unit Days</div></div><div class="stat-card"><div class="stat-val">'+esc(summary.totalCost)+'</div><div class="stat-lbl">إجمالي التكييف</div></div></div></div>';return html;
  }
  var plan=getConferenceAirConditioningPlan(conference);
  var summary=calculateAirConditioningSummary(conference);
  var modeLabels={
    per_person_day:'لكل شخص في اليوم',
    per_room_day:'لكل غرفة في اليوم',
    per_unit_day:'لكل جهاز في اليوم',
    fixed_package:'باقة ثابتة للمؤتمر',
    per_day_package:'باقة لكل يوم',
    included:'التكييف مشمول'
  };
  var html='<div class="v3-engine-body">';
  html+='<div class="settings-branding-grid">';
  html+='<div class="settings-branding-field"><label class="settings-branding-auto-toggle"><input type="checkbox" '+(plan.enabled?'checked':'')+' onchange="updateAirConditioningV3Setting(\'enabled\',this.checked)"><span>تفعيل حساب التكييف</span></label></div>';
  html+='<div class="settings-branding-field"><label class="lbl">نوع التسعير</label><select onchange="updateAirConditioningV3Setting(\'pricingMode\',this.value)">';
  AIR_CONDITIONING_V3_PRICING_MODES.forEach(function(mode){
    html+='<option value="'+mode+'" '+(plan.pricingMode===mode?'selected':'')+'>'+modeLabels[mode]+'</option>';
  });
  html+='</select></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الشخص في اليوم</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.personDay)+'" onchange="updateAirConditioningV3Setting(\'personDay\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الغرفة في اليوم</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.roomDay)+'" onchange="updateAirConditioningV3Setting(\'roomDay\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الجهاز في اليوم</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.unitDay)+'" onchange="updateAirConditioningV3Setting(\'unitDay\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">مبلغ الباقة الثابتة</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.fixedPackage)+'" onchange="updateAirConditioningV3Setting(\'fixedPackage\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="lbl">سعر الباقة اليومية</label><input type="number" min="0" step="0.5" value="'+esc(plan.prices.packageDayPrice)+'" onchange="updateAirConditioningV3Setting(\'packageDayPrice\',this.value)"></div>';
  html+='<div class="settings-branding-field"><label class="settings-branding-auto-toggle"><input type="checkbox" '+(plan.includeEmptyRooms?'checked':'')+' onchange="updateAirConditioningV3Setting(\'includeEmptyRooms\',this.checked)"><span>احتساب الغرف الفارغة</span></label></div>';
  html+='<div class="settings-branding-field"><label class="settings-branding-auto-toggle"><input type="checkbox" '+(plan.includeClosedRooms?'checked':'')+' onchange="updateAirConditioningV3Setting(\'includeClosedRooms\',this.checked)"><span>احتساب الغرف المغلقة</span></label></div>';
  html+='</div>';
  html+='<div class="stats" style="margin-top:12px">';
  html+='<div class="stat-card"><div class="stat-val">'+summary.totalPersonDays+'</div><div class="stat-lbl">Person Days</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+summary.totalRoomDays+'</div><div class="stat-lbl">Room Days</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+summary.totalUnitDays+'</div><div class="stat-lbl">Unit Days</div></div>';
  html+='<div class="stat-card"><div class="stat-val">'+esc(summary.totalCost)+'</div><div class="stat-lbl">إجمالي التكييف</div></div>';
  html+='</div>';
  html+='<div style="overflow-x:auto;margin-top:12px"><table><thead><tr><th>اليوم</th><th>التاريخ</th><th>الأشخاص</th><th>الغرف</th><th>الأجهزة</th><th>التكلفة</th></tr></thead><tbody>';
  if(!summary.daySummary.length){
    html+='<tr><td colspan="6" class="ui-state settings-empty-state">لا توجد أيام في جدول المؤتمر.</td></tr>';
  }else{
    summary.daySummary.forEach(function(item){
      html+='<tr><td>اليوم '+item.dayNumber+'</td><td>'+esc(formatConferenceScheduleDate(item.date))+'</td><td>'+item.persons+'</td><td>'+item.rooms+'</td><td>'+item.units+'</td><td>'+esc(item.cost)+'</td></tr>';
    });
  }
  html+='</tbody></table></div></div>';
  return html;
}

var canonicalTemplateHydrationFlight=null;
function hydrateCanonicalTemplatesForSettings(){
  var library=window.CanonicalTemplateLibrary;
  if(!library||typeof library.hydrate!=='function'||library.isHydrated()){
    return Promise.resolve();
  }
  if(canonicalTemplateHydrationFlight)return canonicalTemplateHydrationFlight;
  canonicalTemplateHydrationFlight=library.hydrate().then(function(value){
    canonicalTemplateHydrationFlight=null;
    if(currentTab===6&&settingsTab!=='people')renderSettings();
    return value;
  },function(error){canonicalTemplateHydrationFlight=null;throw error;});
  return canonicalTemplateHydrationFlight;
}
function renderSettings(){
  // Re-rendering replaces the whole tab; keep its height and the reader's scroll position so the page does not jump back.
  var host=ge('tab6'),scrollTop=window.pageYOffset||0,hostHeight=host?host.offsetHeight:0;
  if(host&&hostHeight>0)host.style.minHeight=hostHeight+'px';
  try{renderSettingsContent();}finally{
    if(scrollTop>0&&Math.abs((window.pageYOffset||0)-scrollTop)>2&&typeof window.scrollTo==='function')window.scrollTo(0,scrollTop);
    if(host)setTimeout(function(){host.style.minHeight='';},1500);
  }
}
function renderSettingsContent(){
  var current = getCurrentConference();
  var activeSettingsTab = settingsTab || 'general';
  if(activeSettingsTab!=='general'&&activeSettingsTab!=='houses'&&activeSettingsTab!=='people'){
    activeSettingsTab='general';
    settingsTab='general';
  }
  if(activeSettingsTab!=='people')hydrateCanonicalTemplatesForSettings().catch(function(){});
  var h='<div class="settings-dashboard" dir="rtl">';
  if(activeSettingsTab==='general'){
    h+='<div class="settings-nav"><span class="settings-nav-title">إعدادات الحدث</span></div>';
  }
  if (activeSettingsTab === 'people') {
    h += renderPeopleDatabaseSection() + '</div>';
    ge('tab6').innerHTML = h;
    return;
  }
  if (activeSettingsTab === 'houses') {
    h += '<section class="settings-section settings-library-section">' + renderHouseTemplatesSettings() + '</section></div>';
    ge('tab6').innerHTML = h;
    return;
  }
  if (!current) {
    h += '<div class="ui-state settings-empty-state">يرجى اختيار مؤتمر أو إنشاء مؤتمر جديد أولًا لعرض هذا القسم.</div></div>';
    ge('tab6').innerHTML = h;
    mountSyncSettingsSection();
    refreshDeviceAuthorizationAdministration();
    return;
  }
  conferenceBrandingDraft=getConferenceBrandingSettings(current);
  var conf = (current || {}).conf || {};
  var currentLink=getCanonicalConferenceCoreLink(current.id);
  var currentParticipationState=currentLink&&window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceParticipationState==='function'?window.PlatformIntegration.getConferenceParticipationState(current.id):null;
  var peopleCount=currentLink?(currentParticipationState?currentParticipationState.totalCount:0):getPeopleList().length;
  h+='<div class="settings-summary-grid">';
  h+='<div class="settings-summary-card"><strong>'+appData.conferences.length+'</strong><span>عدد المؤتمرات</span></div>';
  h+='<div class="settings-summary-card"><strong>'+peopleCount+'</strong><span>عدد الأشخاص</span></div>';
  h+='<div class="settings-summary-card"><strong>'+appData.templates.length+'</strong><span>عدد القوالب</span></div>';
  h+='</div>';
  h+='<section class="settings-section"><div class="settings-section-title">المؤتمر الحالي</div>';
  h+='<div class="settings-conference-selector"><div><label class="lbl">اختر مؤتمر</label><select id="conf_select">';
  appData.conferences.forEach(function(c){
    h+='<option value="'+c.id+'"'+(c.id===appData.currentConferenceId?' selected':'')+'>'+esc(c.name)+' — '+conferenceStatusText(c)+'</option>';
  });
  h+='</select></div>';
  h+='<div><label class="lbl">المؤتمر الحالي</label><div class="settings-current-conference">'+esc(current?current.name:'')+' <span>'+conferenceStatusText(current)+'</span></div></div>';
  h+='</div></section>';
  h+=renderConferenceBrandingSettings();
  h+=renderActivityLogSection();
  h+='<section class="settings-section settings-conference-management"><div class="settings-section-title">إدارة المؤتمر</div><div class="settings-action-groups">';
  h+='<div class="settings-action-group"><div class="settings-action-group-title">إدارة</div><div class="settings-actions-grid">';
  h+='<button class="btn btn-blue" onclick="editCurrentConference()">✏️ تعديل بيانات المؤتمر</button>';
  h+='<button class="btn btn-soft" data-system-conference-create onclick="createNewConference()">➕ مؤتمر جديد</button>';
  h+='<button class="btn btn-soft" onclick="saveTemplate()">✳️ إنشاء قالب</button>';
  h+='</div></div>';
  h+='<div class="settings-action-group"><div class="settings-action-group-title">حفظ واسترجاع</div><div class="settings-actions-grid">';
  h+='<button class="btn btn-gray" onclick="exportJsonFile()">تصدير JSON</button>';
  h+='<button class="btn btn-gray" onclick="ge(\'settingsConferenceBundleInput\').click()">📂 استيراد مؤتمر</button>';
  h+='<input id="settingsConferenceBundleInput" type="file" accept=".json,application/json" style="display:none" onchange="loadFromFile(event)">';
  h+='</div><div class="settings-summary-note">تصدير واستعادة المؤتمر عبر حزمة المؤتمر المركزية.</div></div>';
  h+='<div class="settings-action-group"><div class="settings-action-group-title">نسخة البرنامج الكاملة</div><div class="settings-actions-grid">';
  h+='<button class="btn btn-gray" onclick="downloadFullApplicationBackup()">تنزيل نسخة احتياطية كاملة</button>';
  h+='<button class="btn btn-gray" onclick="ge(\'fullBackupPreflightInput\').click()">فحص نسخة احتياطية كاملة</button>';
  h+='<input id="fullBackupPreflightInput" type="file" accept=".json,application/json" style="display:none" onchange="inspectFullApplicationBackup(event)">';
  h+='</div><div class="settings-summary-note">يحفظ جميع المؤتمرات والقوالب والأرشيفات وبيانات البرنامج في ملف واحد.</div>';
  h+='<div class="settings-summary-note">يقرأ النسخة ويعرض محتوياتها ومخاطر الاستعادة قبل استبدال أي بيانات.</div>';
  h+='<div class="settings-summary-note">سيتم فحص الملف محليًا داخل هذا الجهاز ولن يتم رفعه إلى الإنترنت.</div>';
  h+='<div class="settings-summary-note">قد يحتوي الملف على بيانات شخصية ومالية. احتفظ به في مكان آمن.</div></div>';
  h+='<div class="settings-action-group settings-action-group-sensitive"><div class="settings-action-group-title">عمليات حساسة</div><div class="settings-actions-grid">';
  h+='<button class="btn btn-orange" onclick="if(confirm(\'هل أنت متأكد من إنهاء هذا المؤتمر؟ لن يتم حذف أي بيانات، وسيتم نقله إلى قائمة المؤتمرات المنتهية.\')) completeCurrentConference()">✅ إنهاء المؤتمر</button>';
  h+='<button class="btn btn-red" onclick="deleteCurrentConference()">🗑 حذف المؤتمر</button>';
  h+='<button class="btn btn-gray" onclick="returnToStartupScreen()">العودة إلى شاشة البداية</button>';
  h+='</div></div></div></section>';
  h+='<section class="settings-section settings-branding-section settings-ui-accordion"><button type="button" class="settings-branding-toggle" aria-expanded="false" onclick="var content=this.nextElementSibling;var isOpen=content.classList.toggle(\'settings-branding-content-open\');content.setAttribute(\'aria-hidden\',isOpen?\'false\':\'true\');this.setAttribute(\'aria-expanded\',isOpen?\'true\':\'false\');this.querySelector(\'.settings-branding-toggle-arrow\').textContent=isOpen?\'▲\':\'▼\'"><span>القوالب</span><span class="settings-branding-toggle-arrow" aria-hidden="true">▼</span></button><div class="settings-branding-content settings-ui-accordion-content" aria-hidden="true">';
  if(appData.templates.length){
    h+='<div class="settings-list">';
    appData.templates.forEach(function(t){
      h+='<div class="settings-list-item">';
      h+='<div><div class="settings-item-title">'+esc(t.name)+'</div><div class="settings-item-meta">'+esc(t.createdAt||'')+'</div></div>';
      h+='<div class="row settings-item-actions">';
      h+='<button class="btn btn-purple btn-sm" onclick="ConferenceTemplateHousesEditor.open(\''+t.id+'\')">إدارة بيوت وغرف القالب</button>';
      h+='<button class="btn btn-blue btn-sm" onclick="applyTemplate(\''+t.id+'\')">تشغيل</button>';
      h+='<button class="btn btn-red btn-sm" onclick="moveTemplateToTrash(\''+t.id+'\')">حذف</button>';
      h+='</div></div>';
    });
    h+='</div>';
  } else {
    h+='<div class="ui-state settings-empty-state">لا توجد قوالب محفوظة</div>';
  }
  h+='</div></section>';
  h += renderTrashSection();
  h+='<section class="settings-section settings-branding-section settings-ui-accordion settings-event-summary"><button type="button" class="settings-branding-toggle" aria-expanded="false" onclick="var content=this.nextElementSibling;var isOpen=content.classList.toggle(\'settings-branding-content-open\');content.setAttribute(\'aria-hidden\',isOpen?\'false\':\'true\');this.setAttribute(\'aria-expanded\',isOpen?\'true\':\'false\');this.querySelector(\'.settings-branding-toggle-arrow\').textContent=isOpen?\'▲\':\'▼\'"><span>ملخص الحدث</span><span class="settings-branding-toggle-arrow" aria-hidden="true">▼</span></button><div class="settings-branding-content settings-ui-accordion-content" aria-hidden="true">';
  var ag=activeGuests();var days=getDays();
  h+='<div class="stats">';
  h+='<div class="stat-card stat-card-primary"><div class="stat-val">'+days+'</div><div class="stat-lbl">📅 الأيام</div></div>';
  h+='<div class="stat-card stat-card-success"><div class="stat-val">'+(ag.adults.length+ag.children.length)+'</div><div class="stat-lbl">👥 إجمالي الأفراد</div></div>';
  h+='<div class="stat-card stat-card-warning"><div class="stat-val">'+getConferenceTransportVehicles(current).length+'</div><div class="stat-lbl">🚌 وسائل مواصلات</div></div>';
  h+='</div>';
  // per-day attendance
  h+='<div class="settings-attendance"><div class="settings-attendance-title">📈 الحضور اليومي</div>';
  for(var d=1;d<=days;d++){
    var p=personsOnDay(d);var total=p.adults+p.children;
    var pct=ag.adults.length+ag.children.length>0?Math.round(total/(ag.adults.length+ag.children.length)*100):0;
    h+='<div class="day-report-row settings-attendance-row">';
    h+='<div class="settings-attendance-day">يوم '+d+'</div>';
    h+='<div class="settings-attendance-progress"><div class="settings-attendance-fill" style="width:'+pct+'%"></div></div><strong class="settings-attendance-percent">'+pct+'%</strong>';
    h+='<div class="settings-attendance-total">'+total+' شخص ('+p.adults+' بالغ + '+p.children+' طفل)</div>';
    h+='</div>';
  }
  h+='</div></div></section></div>';
  ge('tab6').innerHTML=h;
  mountSyncSettingsSection();
  refreshDeviceAuthorizationAdministration();
  var conferenceSelect = ge('conf_select');
  if(conferenceSelect){
    conferenceSelect.value = appData.currentConferenceId || '';
    conferenceSelect.onchange = function(){
      var opener=window.DiscoveredConferenceOpenService;
      if(opener&&typeof opener.open==='function')opener.open(this.value,{enterApplication:true});
    };
  }
  updateConferenceBrandingPreview();
  renderActivityLog();
}

var conferencePeopleFilterState={query:'',filter:'all'};
var conferencePeopleFilterLabels=[['all','الكل'],['active','نشط'],['apologized','معتذر'],['unhoused','غير مسكّنين'],['child','أطفال']];
var peopleCardIcons={
  total:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2 20c.8-3.6 3.4-5.5 7-5.5s6.2 1.9 7 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.4 2.3 4 5"/></svg>',
  ok:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>',
  house:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8M5 10v10h14V10"/></svg>',
  warn:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18v.5"/></svg>',
  kid:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="3"/><path d="M6 21c.4-3.6 2.6-5.5 6-5.5s5.6 1.9 6 5.5"/></svg>',
  link:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  idcard:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.5-1.6 1.7-2.4 3-2.4s2.5.8 3 2.4M14 10h4M14 13h3"/></svg>',
  eye:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  checks:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l3 3 5-6"/></svg>',
  search:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  church:'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v5M10 4.5h4M6 21V12l6-5 6 5v9zM10 21v-5h4v5"/></svg>',
  phone:'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>'
};
var conferencePeopleHousingRequested={};
function getConferencePeopleHousingMap(conferenceId){
  var map={},state=null;
  try{
    var integration=window.PlatformIntegration;
    state=integration&&typeof integration.getConferenceAccommodationState==='function'?integration.getConferenceAccommodationState(conferenceId):null;
  }catch(error){state=null;}
  if(!state)return null;
  (state.houses||[]).forEach(function(house){(house.floors||[]).forEach(function(floor){(floor.rooms||[]).forEach(function(room){(room.occupancies||[]).forEach(function(occupancy){
    if(occupancy&&occupancy.participationId&&!map[String(occupancy.participationId)])map[String(occupancy.participationId)]=(room.number||room.roomNumber||'')+(house.name?' · '+house.name:'');
  });});});});
  return map;
}
function ensureConferencePeopleHousing(conferenceId){
  var key=String(conferenceId);
  if(conferencePeopleHousingRequested[key]||!currentConferenceSectionCapability('accommodation'))return;
  conferencePeopleHousingRequested[key]=true;
  try{hydrateCanonicalConferenceAccommodation(conferenceId).catch(function(){});}catch(error){}
}
function conferencePersonIsChild(participation){
  var person=participation&&participation.person||{};
  if(person.gender==='child'||(participation&&participation.guardianParticipationId))return true;
  var years=canonicalAccommodationPersonAgeYears(person);
  return years!==null&&years<12;
}
function renderPeopleDatabaseSection(){
  var current=getCurrentConference();
  var linked=!!(current&&getCanonicalConferenceCoreLink(current.id));
  var canView=!linked||currentConferenceSectionCapability('people');
  var canManage=!linked||currentConferenceSectionCapability('peopleManage');
  var canonicalState=linked&&window.PlatformIntegration&&typeof window.PlatformIntegration.getConferenceParticipationState==='function'?window.PlatformIntegration.getConferenceParticipationState(current.id):null;
  var people=linked?(canView&&canonicalState?canonicalState.items:[]):getPeopleList();
  var housing=linked&&canView&&canonicalState?getConferencePeopleHousingMap(current.id):null;
  var housingKnown=!!housing;
  if(linked&&canView&&canonicalState&&!housingKnown)ensureConferencePeopleHousing(current.id);
  housing=housing||{};
  var genderLabels={male:'ذكر',female:'أنثى',child:'طفل'};
  var counts={all:people.length,active:0,apologized:0,unhoused:0,child:0,housed:0};
  if(linked)people.forEach(function(p){
    if(p.status==='active')counts.active++;
    if(p.status==='apologized')counts.apologized++;
    if(!housingKnown){}else if(housing[String(p.participationId)])counts.housed++;else if(p.status==='active')counts.unhoused++;
    if(conferencePersonIsChild(p))counts.child++;
  });
  conferencePeopleFilterState={query:'',filter:'all'};
  var h = '<section class="settings-section settings-branding-section settings-people-standalone">';
  h += '<div class="people-page-head"><div class="people-page-title"><div class="people-breadcrumb">المؤتمرات ‹ '+esc(current&&current.name||'')+' ‹ أشخاص المؤتمر</div>';
  h += '<div class="settings-people-heading"><h3>أشخاص المؤتمر</h3><span class="settings-count-badge">'+people.length+'</span></div></div>';
  h += '<div class="settings-people-head-actions">';
  if(!linked)h += '<button class="btn btn-soft" onclick="openPeopleExcelImport()">📥 استيراد ملف إكسل</button>';
  else if(canManage)h += '<button class="btn btn-soft" disabled title="قريبًا: بعد ربط البيانات" data-people-pending="import">📥 استيراد ملف إكسل</button>';
  if(canManage)h += '<button class="btn btn-blue" onclick="openPersonDialog()" '+(linked&&!canonicalState?'disabled':'')+'>➕ إضافة شخص جديد</button>';
  h += '</div></div>';
  if(linked&&canView&&canonicalState&&people.length){
    h += '<div class="people-kpis">';
    [['total','إجمالي المشاركين',counts.all],['ok','نشطون',counts.active],['house','مسكّنون',housingKnown?counts.housed:'—'],['warn','بدون سكن',housingKnown?counts.unhoused:'—'],['kid','أطفال',counts.child]].forEach(function(k){
      h += '<div class="people-kpi people-kpi-'+k[0]+'">'+peopleCardIcons[k[0]]+'<div><b>'+k[2]+'</b><span>'+k[1]+'</span></div></div>';
    });
    h += '</div>';
  }
  if(linked&&canView&&canonicalState&&people.length){
    h += '<div class="people-banner" data-people-pending="banner"><span class="people-banner-icon">'+peopleCardIcons.link+'</span><div class="people-banner-text"><b>أسماء المؤتمر مرتبطة بفعالية في الحجوزات.</b><span>اسم الفعالية وعدد الأسماء المحدّثة تلقائيًا سيظهران هنا بعد ربط البيانات.</span></div><button type="button" class="btn btn-soft" disabled title="قريبًا: بعد ربط البيانات">فتح الفعالية</button></div>';
  }
  h += '<div class="settings-people-toolbar">';
  if(canView)h += '<label class="people-search-box">'+peopleCardIcons.search+'<input type="search" class="settings-people-search" aria-label="بحث في أشخاص المؤتمر" placeholder="بحث بالاسم أو الهاتف أو الكنيسة" oninput="filterConferencePeopleList(this.value)"></label><button type="button" class="btn btn-gray people-filter-btn" disabled title="قريبًا: بعد ربط البيانات" data-people-pending="filter">تصفية</button>';
  h += '</div>';
  if(linked&&canView&&canonicalState&&people.length){
    h += '<div class="people-chips" role="group" aria-label="تصفية الأشخاص">';
    conferencePeopleFilterLabels.forEach(function(f){
      var waiting=f[0]==='unhoused'&&!housingKnown;
      h += '<button type="button" class="people-chip'+(f[0]==='all'?' on':'')+'" data-people-filter="'+f[0]+'" onclick="setConferencePeopleFilter(\''+f[0]+'\')"'+(waiting?' disabled':'')+'>'+f[1]+'<i>'+(waiting?'—':counts[f[0]])+'</i></button>';
    });
    [['source-reservations','من الحجوزات'],['source-direct','أُضيفوا مباشرة'],['source-central','من البنك المركزي']].forEach(function(f){
      h += '<button type="button" class="people-chip pending" disabled title="قريبًا: بعد ربط البيانات" data-people-pending="'+f[0]+'">'+f[1]+'<i>—</i></button>';
    });
    h += '</div>';
  }
  if(linked&&!canView){
    h += '<div class="ui-state settings-empty-state" role="alert">ليس لديك صلاحية مشاهدة الأشخاص.</div>';
  } else if(linked&&!canonicalState){
    h += '<div class="ui-state settings-empty-state" role="alert">تعذر تحميل بيانات الأشخاص. <button type="button" class="btn btn-blue btn-sm" onclick="retryCanonicalConferencePeople()">إعادة المحاولة</button></div>';
  } else if(!people.length){
    h += '<div class="ui-state settings-empty-state">لا توجد بيانات أشخاص بعد.</div>';
  } else {
    h += '<div class="settings-list settings-people-list">';
    people.slice().reverse().forEach(function(p){
      var person=linked?p.person:p;
      var name=String(person.fullName||'').trim();
      var years=canonicalAccommodationPersonAgeYears(person);
      var room=linked?housing[String(p.participationId)]:'';
      var tags=[];
      if(linked)tags.push(p.status==='active'?'active':'apologized');
      if(linked&&housingKnown&&!room&&p.status==='active')tags.push('unhoused');
      if(linked&&conferencePersonIsChild(p))tags.push('child');
      var genderText=[genderLabels[person.gender]||person.gender||'',years===null?'':years+' سنة'].filter(Boolean).join(' · ');
      h += '<div class="settings-list-item people-card" data-people-tags="'+tags.join(' ')+'">';
      h += '<div class="people-card-body"><div class="people-card-main"><span class="people-avatar'+(linked&&p.status!=='active'?' off':'')+'" aria-hidden="true">'+esc(name.charAt(0)||'؟')+'</span>';
      h += '<div class="people-card-text"><div class="settings-item-title">' + esc(name) + '</div><div class="people-card-tags">';
      if(linked)h += '<span class="people-tag '+(p.status==='active'?'ok':'off')+'">'+(p.status==='active'?'نشط':'معتذر')+'</span>';
      if(genderText)h += '<span class="people-tag neutral">'+esc(genderText)+'</span>';
      h += '</div></div></div>';
      if(linked){
        h += '<div class="settings-item-meta people-card-info">';
        if(person.church)h += '<span>'+peopleCardIcons.church+esc(person.church)+'</span>';
        if(person.phone)h += '<span class="people-phone">'+peopleCardIcons.phone+esc(person.phone)+'</span>';
        h += '</div>';
      } else h += '<div class="settings-item-meta">' + esc(personMetaText(person)||'-') + '</div>';
      var guardian=linked&&p.guardianParticipationId?people.find(function(x){return String(x.participationId)===String(p.guardianParticipationId);}):null;
      if(guardian)h += '<div class="people-card-link">🔗 مرتبط بـ <b>'+esc(guardian.person&&guardian.person.fullName||'')+'</b></div>';
      h += '</div>';
      h += '<div class="people-card-foot">';
      if(linked)h += '<div class="people-card-room">'+(room?'<span class="people-tag room">🛏️ '+esc(room)+'</span>':(p.status==='active'&&housingKnown?'<span class="people-tag warn">غير مسكّن</span>':''))+'</div>';
      if(!linked)h += '<button class="btn btn-gray btn-sm" onclick="openPersonDialog(\'' + p.id + '\')">✏️ تعديل</button>';
      else if(canManage)h += '<button class="btn btn-gray btn-sm people-edit-btn" onclick="openPersonDialog(\''+p.participationId+'\')"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg> تعديل</button>';
      h += '</div>';
      if(canManage){
        h += '<details class="people-menu"><summary class="btn btn-gray btn-sm" aria-label="المزيد">⋯</summary><div class="people-menu-panel row settings-item-actions">';
        if(linked)h += '<button class="btn btn-gray btn-sm" onclick="setCanonicalParticipantStatus(\''+p.participationId+'\',\''+(p.status==='active'?'apologized':'active')+'\')">'+(p.status==='active'?'اعتذار':'تفعيل')+'</button>';
        h += '<button class="btn btn-red btn-sm" onclick="deletePersonFromDatabase(\'' + (linked?p.participationId:p.id) + '\')">🗑️ حذف</button>';
        h += '</div></details>';
      }
      h += '</div>';
    });
    h += '</div><div class="ui-state settings-empty-state people-no-match" hidden>لا توجد نتائج مطابقة.</div>';
  }
  h += '</section>';
  return h;
}

function applyConferencePeopleFilters(){
  var list=document.querySelector('#tab6 .settings-people-list');
  if(!list)return;
  var normalized=String(conferencePeopleFilterState.query||'').trim().toLocaleLowerCase();
  var filter=conferencePeopleFilterState.filter||'all';
  var shown=0;
  Array.prototype.forEach.call(list.querySelectorAll('.settings-list-item'),function(row){
    var details=row.firstElementChild;
    var tags=' '+String(row.getAttribute('data-people-tags')||'')+' ';
    var hide=(normalized&&(!details||!details.textContent.toLocaleLowerCase().includes(normalized)))||(filter!=='all'&&tags.indexOf(' '+filter+' ')===-1);
    row.style.display=hide?'none':'';
    if(!hide)shown++;
  });
  var empty=document.querySelector('#tab6 .people-no-match');
  if(empty)empty.hidden=shown>0;
}

function filterConferencePeopleList(query){
  conferencePeopleFilterState.query=query;
  applyConferencePeopleFilters();
}

function setConferencePeopleFilter(filter){
  conferencePeopleFilterState.filter=filter;
  Array.prototype.forEach.call(document.querySelectorAll('#tab6 .people-chip'),function(chip){
    chip.classList.toggle('on',chip.getAttribute('data-people-filter')===filter);
  });
  applyConferencePeopleFilters();
}

function canonicalParticipantMetaText(participation){
  var person=participation&&participation.person||{};
  var genderLabels={male:'ذكر',female:'أنثى',child:'طفل'};
  var statusLabels={active:'نشط',apologized:'معتذر'};
  var parts=[];
  if(person.church)parts.push(person.church);
  if(person.phone)parts.push(person.phone);
  if(person.gender)parts.push(genderLabels[person.gender]||person.gender);
  if(person.dateOfBirth)parts.push(person.dateOfBirth);
  if(participation&&participation.status)parts.push(statusLabels[participation.status]||participation.status);
  return parts.join(' • ')||'-';
}

function importPeopleExcelFile(e){
  var linkedCurrent=getCurrentConference();
  if(linkedCurrent&&getCanonicalConferenceCoreLink(linkedCurrent.id)){
    if(e&&e.target)e.target.value='';
    alert('استيراد Excel غير متاح للمشاركين المرتبطين حاليًا.');
    return false;
  }
  return importLocalOnlyPeopleExcelFile(e);
}

function importLocalOnlyPeopleExcelFile(e){
  var f = e.target.files && e.target.files[0];
  if(!f) return;
  if(typeof XLSX === 'undefined'){
    loadXlsxLibrary().then(function(){importLocalOnlyPeopleExcelFile(e);}).catch(function(){
      alert('تعذر استيراد Excel: تعذر تحميل مكتبة XLSX. تحقق من الاتصال وأعد المحاولة.');
      e.target.value = '';
    });
    return;
  }
  var reader = new FileReader();
  reader.onload = function(ev){
    try {
      var workbook = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      var firstSheetName = workbook.SheetNames && workbook.SheetNames.length ? workbook.SheetNames[0] : null;
      if(!firstSheetName){ alert('ملف Excel فارغ.'); return; }
      var sheet = workbook.Sheets[firstSheetName];
      var rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      if(!rows.length){ alert('لا توجد صفوف قابلة للاستيراد.'); return; }

      var added = 0, updated = 0, skipped = 0;
      rows.forEach(function(row){
        var fullName = readImportField(row, ['الاسم', 'Name']);
        if(!fullName){ skipped++; return; }
        var personData = {
          fullName: fullName,
          phone: readImportField(row, ['رقم الموبايل', 'الموبايل', 'Phone', 'Mobile']),
          age: readImportField(row, ['السن', 'العمر', 'Age'])
        };
        var existing = findExistingPerson(personData.fullName, personData.phone);
        var person = upsertPerson(personData, true);
        if(!person){ skipped++; return; }
        if(existing) updated++;
        else added++;
      });

      if(!save())return;
      refreshPeopleDatalist();
      renderSettings();
      showToast('✅ الأشخاص: جديد ' + added + ' • تحديث ' + updated + ' • تخطي ' + skipped);
    } catch(err){
      alert('فشل قراءة ملف Excel. تأكد من الصيغة.');
    }
  };
  reader.readAsArrayBuffer(f);
  e.target.value = '';
}

var personDialogContext = { guestRowId: null, childRowId: null, targetField: '', accommodationAssignment: false };

var canonicalPersonDialogConferenceId=null;
var canonicalPersonSearchGeneration=0;
var canonicalPersonSelectedId=null;
var canonicalPersonSelectedName='';
var canonicalPersonSelectedSnapshot=null;
function canonicalPersonAgeFromBirthDate(value){
  var date=String(value||'').slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return '';
  var birth=new Date(date+'T12:00:00'),today=new Date();
  if(Number.isNaN(birth.getTime())||birth.getFullYear()!==Number(date.slice(0,4))||birth.getMonth()+1!==Number(date.slice(5,7))||birth.getDate()!==Number(date.slice(8,10))||birth>today)return '';
  var years=today.getFullYear()-birth.getFullYear();
  if(today.getMonth()<birth.getMonth()||(today.getMonth()===birth.getMonth()&&today.getDate()<birth.getDate()))years--;
  return years>=0&&years<=130?String(years):'';
}
function refreshCanonicalPersonAge(){
  var current=getCurrentConference();
  if(!current||!getCanonicalConferenceCoreLink(current.id))return;
  ge('person_age').value=canonicalPersonAgeFromBirthDate(ge('person_date_of_birth').value);
}
function searchCanonicalPersonSuggestions(){
  if(ge('personDialogId').value)return;
  var current=getCurrentConference(),field=ge('person_full_name'),box=ge('personCanonicalSuggestions');
  var generation=++canonicalPersonSearchGeneration;
  if(canonicalPersonSelectedId){box.style.display='none';box.textContent='';return;}canonicalPersonSelectedName='';canonicalPersonSelectedSnapshot=null;box.style.display='none';box.textContent='';
  if(!current||!getCanonicalConferenceCoreLink(current.id)||!window.PlatformIntegration||typeof window.PlatformIntegration.searchConferencePeople!=='function')return;
  var query=field.value.trim();if(query.length<2)return;
  window.PlatformIntegration.searchConferencePeople(current.id,query,12).then(function(items){
    if(generation!==canonicalPersonSearchGeneration||ge('personModal').style.display==='none'||!getCurrentConference()||String(getCurrentConference().id)!==canonicalPersonDialogConferenceId)return;
    box.textContent='';
    items.forEach(function(person){var option=document.createElement('button');option.type='button';option.className='btn btn-gray';option.style.cssText='display:block;width:100%;text-align:right;margin:3px 0';option.setAttribute('role','option');option.textContent=String(person.fullName||'')+(person.phone?' — '+person.phone:'');option.onclick=function(){canonicalPersonSearchGeneration++;canonicalPersonSelectedId=person.personId;canonicalPersonSelectedName=String(person.fullName||'');canonicalPersonSelectedSnapshot={revision:Number(person.revision),church:String(person.church||''),phone:String(person.phone||''),gender:String(person.gender||''),dateOfBirth:String(person.dateOfBirth||'').slice(0,10)};field.value=canonicalPersonSelectedName;ge('person_church').value=person.church||'';ge('person_phone').value=person.phone||'';ge('person_gender').value=person.gender||'';ge('person_date_of_birth').value=String(person.dateOfBirth||'').slice(0,10);ge('person_age').value=canonicalPersonAgeFromBirthDate(person.dateOfBirth);box.style.display='none';};box.appendChild(option);});
    box.style.display=items.length?'block':'none';
  }).catch(function(){var active=getCurrentConference();if(generation===canonicalPersonSearchGeneration&&active&&String(active.id)===canonicalPersonDialogConferenceId&&ge('personModal').style.display!=='none'){box.style.display='none';showToast('تعذر البحث في دليل الأشخاص.','error');}});
}
function clearCanonicalConferencePersonSelection(){
  if(canonicalPersonSavePending||ge('personDialogId').value)return false;
  canonicalPersonSearchGeneration++;
  canonicalPersonSelectedId=null;canonicalPersonSelectedName='';canonicalPersonSelectedSnapshot=null;
  ge('personCanonicalSuggestions').style.display='none';
  ge('personCanonicalSuggestions').textContent='';
  ['person_full_name','person_church','person_phone','person_gender','person_date_of_birth','person_age'].forEach(function(id){ge(id).value='';});
  ge('person_full_name').focus();
  return true;
}
function openPersonDialog(personId){
  if(canonicalPersonSavePending)return false;
  canonicalPersonSearchGeneration++;canonicalPersonSelectedId=null;canonicalPersonSelectedName='';canonicalPersonSelectedSnapshot=null;
  ge('personCanonicalSuggestions').style.display='none';ge('personCanonicalSuggestions').textContent='';
  var current=getCurrentConference();
  canonicalPersonDialogConferenceId=current?String(current.id):null;
  var linked=!!(current&&getCanonicalConferenceCoreLink(current.id));
  if(linked&&!currentConferenceSectionCapability('peopleManage')){showToast('ليس لديك صلاحية إدارة الأشخاص.','error');return false;}
  if(linked&&personId){
    var state=window.PlatformIntegration&&window.PlatformIntegration.getConferenceParticipationState(current.id);
    var selected=state&&state.items.find(function(item){return item.participationId===String(personId);});
    if(!selected)return false;
    var editGeneration=canonicalPersonSearchGeneration;
    return window.PlatformIntegration.getConferenceCanonicalPerson(current.id,selected.personId).then(function(person){
      var activeConference=getCurrentConference();
      if(editGeneration!==canonicalPersonSearchGeneration||!activeConference||String(activeConference.id)!==String(current.id)||String(activeConference.id)!==canonicalPersonDialogConferenceId)return false;
      if(!person){showToast('تعذر تحميل بيانات الشخص الحالية.','error');return false;}
      canonicalPersonSelectedId=person.personId;canonicalPersonSelectedName=person.fullName;
      canonicalPersonSelectedSnapshot={revision:Number(person.revision),church:String(person.church||''),phone:String(person.phone||''),gender:String(person.gender||''),dateOfBirth:String(person.dateOfBirth||'').slice(0,10)};
      ge('personDialogId').value=selected.participationId;
      ge('person_full_name').value=person.fullName;
      ge('person_church').value=person.church||'';
      ge('person_phone').value=person.phone||'';
      ge('person_gender').value=person.gender||'';
      ge('person_date_of_birth').value=String(person.dateOfBirth||'').slice(0,10);
      ge('person_age').value=canonicalPersonAgeFromBirthDate(person.dateOfBirth);
      ge('person_age').disabled=true;ge('person_notes').disabled=true;
      ge('person_age_field').style.display='';ge('person_date_of_birth_field').style.display='';
      ge('person_notes_field').style.display='none';
      ge('personModalTitle').textContent='تعديل بيانات الشخص في الدليل المركزي';
      ge('personModal').style.display='flex';setTimeout(function(){ge('person_full_name').focus();},0);return true;
    }).catch(function(){showToast('تعذر تحميل بيانات الشخص الحالية.','error');return false;});
  }
  var person = personId ? getPersonById(personId) : null;
  ge('personDialogId').value = person ? person.id : '';
  ge('person_full_name').value = person ? person.fullName : '';
  ge('person_church').value = person ? person.church : '';
  ge('person_phone').value = person ? person.phone : '';
  ge('person_gender').value = person ? person.gender : '';
  ge('person_age').value = linked ? '' : (person ? person.age : '');
  ge('person_date_of_birth').value = linked ? '' : (person&&person.dateOfBirth||'');
  ge('person_notes').value = person ? person.notes : '';
  ge('person_age').disabled=linked;
  ge('person_notes').disabled=linked;
  ge('person_age_field').style.display='';
  ge('person_date_of_birth_field').style.display=linked?'':'none';
  ge('person_notes_field').style.display=linked?'none':'';
  ge('personModalTitle').textContent = person ? '✏️ تعديل شخص' : '➕ إضافة شخص جديد';
  ge('personModal').style.display = 'flex';
  setTimeout(function(){ge('person_full_name').focus();},0);
}

function closePersonDialog(){
  if(canonicalPersonSavePending)return false;
  canonicalPersonSearchGeneration++;canonicalPersonSelectedId=null;canonicalPersonSelectedName='';canonicalPersonSelectedSnapshot=null;
  ge('personCanonicalSuggestions').style.display='none';ge('personCanonicalSuggestions').textContent='';
  ge('personModal').style.display = 'none';
  canonicalPersonDialogConferenceId=null;
  personDialogContext = { guestRowId: null, childRowId: null, targetField: '', accommodationAssignment: false };
}

function deletePersonFromDatabase(personId){
  var linkedCurrent=getCurrentConference();
  if(linkedCurrent&&getCanonicalConferenceCoreLink(linkedCurrent.id)){
    return deleteCanonicalConferenceParticipation(linkedCurrent,personId);
  }
  return deleteLocalOnlyPersonFromDatabase(personId);
}

function deleteCanonicalConferenceParticipation(linkedCurrent,participationId){
  if(!currentConferenceSectionCapability('peopleManage')){showToast('ليس لديك صلاحية إدارة الأشخاص.','error');return false;}
  var integration=window.PlatformIntegration;
  var state=integration&&integration.getConferenceParticipationState(linkedCurrent.id);
  var participation=state&&state.items.find(function(item){return item.participationId===String(participationId||'');});
  if(!participation)return false;
  if(!confirm('هل تريد إزالة مشاركة "'+esc(participation.person.fullName||'الشخص')+'" من المؤتمر؟ سيُزال تسكينه إن وُجد، لكن بياناته ستبقى في بنك الأشخاص المركزي.'))return false;
  return integration.deleteConferenceParticipation(linkedCurrent.id,participation.participationId).then(function(){renderSettings();showToast('تم حذف المشاركة من المؤتمر مع الاحتفاظ بالشخص في البنك المركزي');return true;}).catch(function(){showToast('تعذر حذف المشارك.','error');return false;});
}

function deleteLocalOnlyPersonFromDatabase(personId){
  var person = getPersonById(personId);
  if(!person) return;
  var displayName = esc(person.fullName || 'الشخص');
  if(!confirm('هل أنت متأكد من حذف "' + displayName + '"؟')) return;
  
  var current = getCurrentConference();
  if(!current) return;
  
  var isUsed = false;
  var houses = current.houses || [];
  for(var h=0;h<houses.length;h++){
    var house = houses[h];
    var floors = house.floors || [];
    for(var f=0;f<floors.length;f++){
      var floor = floors[f];
      var rooms = floor.rooms || [];
      for(var r=0;r<rooms.length;r++){
        var room = rooms[r];
        var guests = room.guests || [];
        var children = room.children || [];
        for(var g=0;g<guests.length;g++){
          if(guests[g] === personId || (guests[g] && guests[g].personId === personId)){ isUsed = true; break; }
        }
        for(var c=0;c<children.length;c++){
          if(children[c] === personId || (children[c] && (children[c].personId === personId || children[c].guardianPersonId === personId))){ isUsed = true; break; }
        }
        if(isUsed) break;
      }
      if(isUsed) break;
    }
    if(isUsed) break;
  }
  
  if(isUsed){
    alert('لا يمكن حذف "' + displayName + '" لأنه مرتبط حاليًا بتسكين نزيل أو طفل أو ولي أمر داخل إحدى الغرف.');
    return;
  }
  
  var people = getPeopleList();
  var newPeople = [];
  for(var i=0;i<people.length;i++){
    if(people[i].id !== personId) newPeople.push(people[i]);
  }
  var peopleDb = getPeopleDb();
  peopleDb.people = newPeople;
  if(!save())return false;
  renderSettings();
  showToast('🗑️ تم حذف الشخص');
  return true;
}

function savePersonDialog(){
  var personId = ge('personDialogId').value;
  var linkedCurrent=getCurrentConference();
  if(!linkedCurrent||String(linkedCurrent.id)!==canonicalPersonDialogConferenceId){
    showToast('تم تغيير المؤتمر أثناء فتح بيانات الشخص. أغلق النافذة وأعد فتحها من المؤتمر الحالي.','error');
    return false;
  }
  if(linkedCurrent&&getCanonicalConferenceCoreLink(linkedCurrent.id)){
    return saveCanonicalConferenceParticipant(linkedCurrent,personId);
  }
  return saveLocalOnlyPersonDialog(personId);
}

var canonicalPersonSavePending=false;
function refreshCanonicalPeopleAfterDuplicate(localId,personId){
  var accommodationAssignment=personDialogContext.accommodationAssignment===true;
  var accommodationRoomSlotKey=personDialogContext.accommodationRoomSlotKey||'';
  return hydrateCanonicalConferenceParticipations(localId,{silent:true}).then(function(){
    var current=getCurrentConference(),integration=window.PlatformIntegration;
    var state=integration&&integration.getConferenceParticipationState(localId);
    var exists=!!(current&&String(current.id)===String(localId)&&state&&Array.isArray(state.items)&&state.items.some(function(item){
      return String(item.personId||item.person&&item.person.id||'')===String(personId)&&item.status==='active';
    }));
    if(!exists){showToast('تعذر تأكيد مشاركة الشخص في المؤتمر الحالي. أعد تحميل القائمة والتحقق من البيانات.','error');return false;}
    closePersonDialog();
    if(accommodationAssignment)return Promise.resolve(resumeCanonicalAccommodationAssignmentForPerson(personId)).then(function(){showToast('الشخص موجود بالفعل في المؤتمر وتم تحديث القائمة.');return true;});
    if(accommodationRoomSlotKey)return Promise.resolve(resumeCanonicalAccommodationRoomSlotForPerson(personId,accommodationRoomSlotKey)).then(function(resumed){if(resumed)showToast('الشخص موجود بالفعل في المؤتمر وتم ربطه بمسودة الغرفة.');return !!resumed;});
    renderSettings();showToast('الشخص موجود بالفعل في المؤتمر وتم تحديث القائمة.');return true;
  }).catch(function(){showToast('تعذر التحقق من مشاركة الشخص في المؤتمر الحالي.','error');return false;});
}
function isCanonicalParticipationDuplicate(error){
  var code=error&&error.code,detail=error&&error.diagnostic;
  return code==='CANONICAL_CONFERENCE_PERSON_ALREADY_PARTICIPATING'||code==='CONFERENCE_PARTICIPATION_ALREADY_EXISTS'||code==='PLATFORM_IDENTIFIER_ALREADY_EXISTS'&&detail&&detail.applicationCode==='CONFERENCE_PARTICIPATION_ALREADY_EXISTS';
}
function saveCanonicalConferenceParticipant(linkedCurrent,personId){
  if(canonicalPersonSavePending)return false;
  if(!currentConferenceSectionCapability('peopleManage')){showToast('ليس لديك صلاحية إدارة الأشخاص.','error');return false;}
  if(personDialogContext.guestRowId||personDialogContext.childRowId)return false;
  if(personId){
    var snapshot=canonicalPersonSelectedSnapshot;
    if(!snapshot||!canonicalPersonSelectedId||!Number.isInteger(snapshot.revision)||snapshot.revision<1)return false;
    if(!ge('person_full_name').value.trim()){showToast('الاسم الكامل مطلوب.','error');return false;}
    if(!confirm('تحديث بيانات الشخص في الدليل المركزي؟ سيظهر التعديل في جميع الموديولات التي تستخدم نفس الشخص.'))return false;
    var gender=ge('person_gender').value.trim();
    if(gender==='ذكر')gender='male';else if(gender==='أنثى')gender='female';
    if(gender!==''&&gender!=='male'&&gender!=='female'){showToast('قيمة النوع غير صحيحة.','error');return false;}
    canonicalPersonSavePending=true;
    return window.PlatformIntegration.updateConferenceCanonicalPerson(linkedCurrent.id,canonicalPersonSelectedId,snapshot.revision,{
      fullName:ge('person_full_name').value.trim(),phone:ge('person_phone').value.trim(),church:ge('person_church').value.trim(),
      gender:gender||null,dateOfBirth:ge('person_date_of_birth').value||null
    }).then(function(){canonicalPersonSavePending=false;closePersonDialog();renderSettings();showToast('تم تحديث بيانات الشخص في الدليل المركزي');return true;})
      .catch(function(error){showToast(error&&error.code==='PERSON_REVISION_CONFLICT'?'تم تعديل الشخص من جهاز آخر. أعد فتح بياناته.':'تعذر تحديث بيانات الشخص.','error');return false;})
      .finally(function(){canonicalPersonSavePending=false;});
  }
  var linkedFullName=ge('person_full_name').value.trim();
  if(!linkedFullName){alert('الاسم الكامل مطلوب.');return false;}
  if(canonicalPersonSelectedId){
    if(linkedFullName!==canonicalPersonSelectedName){alert('أعد اختيار الشخص من نتائج البحث أو أنشئ شخصًا جديدًا.');return false;}
    var snapshot=canonicalPersonSelectedSnapshot;
    if(!snapshot||ge('person_church').value.trim()!==snapshot.church||ge('person_phone').value.trim()!==snapshot.phone||ge('person_gender').value.trim()!==snapshot.gender||ge('person_date_of_birth').value!==snapshot.dateOfBirth){alert('لا يتم تحديث الدليل المركزي تلقائيًا. أعد اختيار الشخص دون تعديل بياناته.');return false;}
    canonicalPersonSavePending=true;
    var selectedPersonId=canonicalPersonSelectedId;
    var accommodationAssignment=personDialogContext.accommodationAssignment===true;
    var accommodationRoomSlotKey=personDialogContext.accommodationRoomSlotKey||'';
    if(accommodationRoomSlotKey){canonicalPersonSavePending=false;var stagedExisting=stageCanonicalAccommodationRoomGuardian(accommodationRoomSlotKey,{personId:selectedPersonId,fullName:linkedFullName,church:snapshot.church,phone:snapshot.phone,gender:snapshot.gender,dateOfBirth:snapshot.dateOfBirth});if(stagedExisting){closePersonDialog();showToast('تمت إضافة ولي الأمر إلى مسودة الغرفة');}return stagedExisting;}
    return window.PlatformIntegration.createConferenceParticipationForExistingPerson(linkedCurrent.id,selectedPersonId).then(function(){canonicalPersonSavePending=false;closePersonDialog();if(accommodationAssignment)resumeCanonicalAccommodationAssignmentForPerson(selectedPersonId);else if(accommodationRoomSlotKey)resumeCanonicalAccommodationRoomSlotForPerson(selectedPersonId,accommodationRoomSlotKey);else renderSettings();showToast('✅ تمت إضافة الشخص للمؤتمر');return true;}).catch(function(error){if(isCanonicalParticipationDuplicate(error))return refreshCanonicalPeopleAfterDuplicate(linkedCurrent.id,selectedPersonId);showToast('تعذر إضافة الشخص للمؤتمر.','error');return false;}).finally(function(){canonicalPersonSavePending=false;});
  }
  var genderValue=ge('person_gender').value.trim();
  if(genderValue==='ذكر')genderValue='male';
  else if(genderValue==='أنثى')genderValue='female';
  else if(genderValue!=='male'&&genderValue!=='female')genderValue=null;
  canonicalPersonSavePending=true;
  var accommodationAssignment=personDialogContext.accommodationAssignment===true;
  var accommodationRoomSlotKey=personDialogContext.accommodationRoomSlotKey||'';
  if(accommodationRoomSlotKey){canonicalPersonSavePending=false;var stagedNew=stageCanonicalAccommodationRoomGuardian(accommodationRoomSlotKey,{personId:null,fullName:linkedFullName,church:ge('person_church').value.trim(),phone:ge('person_phone').value.trim(),gender:genderValue,dateOfBirth:ge('person_date_of_birth').value||null});if(stagedNew){closePersonDialog();showToast('تمت إضافة ولي الأمر إلى مسودة الغرفة');}return stagedNew;}
  var priorPersonIds={};
  var priorState=window.PlatformIntegration.getConferenceParticipationState(linkedCurrent.id);
  (priorState&&priorState.items||[]).forEach(function(item){priorPersonIds[String(item.personId)]=true;});
  return window.PlatformIntegration.createConferenceParticipationWithPerson(linkedCurrent.id,{fullName:linkedFullName,church:ge('person_church').value.trim(),phone:ge('person_phone').value.trim(),gender:genderValue,dateOfBirth:ge('person_date_of_birth').value||null}).then(function(response){var created=(response&&response.items||[]).find(function(item){return !priorPersonIds[String(item.personId)]&&String(item.person&&item.person.fullName||'')===linkedFullName;});var createdPersonId=created&&String(created.personId||'');canonicalPersonSavePending=false;closePersonDialog();if(accommodationAssignment)resumeCanonicalAccommodationAssignmentForPerson(createdPersonId);else if(accommodationRoomSlotKey)resumeCanonicalAccommodationRoomSlotForPerson(createdPersonId,accommodationRoomSlotKey);else renderSettings();showToast('✅ تم حفظ بيانات الشخص');return true;}).catch(function(){showToast('تعذر حفظ الشخص.','error');return false;}).finally(function(){canonicalPersonSavePending=false;});
}

function saveLocalOnlyPersonDialog(personId){
  var fullName = ge('person_full_name').value.trim();
  if(!fullName){ alert('الاسم الكامل مطلوب.'); return; }
  var personData = {
    id: personId || uid(),
    fullName: fullName,
    church: ge('person_church').value.trim(),
    phone: ge('person_phone').value.trim(),
    gender: ge('person_gender').value.trim(),
    age: ge('person_age').value.trim(),
    notes: ge('person_notes').value.trim()
  };
  var person = upsertPerson(personData, true);
  if(!person){ alert('تعذر حفظ الشخص.'); return; }

  if(!save())return false;
  refreshPeopleDatalist();
  if(ge('tab6') && ge('tab6').style.display !== 'none') renderSettings();
  closePersonDialog();
  showToast('✅ تم حفظ بيانات الشخص');
  return true;
}

function setCanonicalParticipantStatus(participationId,status){
  var current=getCurrentConference();
  if(!currentConferenceSectionCapability('peopleManage')){showToast('ليس لديك صلاحية إدارة الأشخاص.','error');return false;}
  if(!current||!getCanonicalConferenceCoreLink(current.id))return false;
  var conferenceId=String(current.id||''),generation=conferenceTabHydrationGeneration;
  return window.PlatformIntegration.setConferenceParticipationStatus(current.id,participationId,status).then(function(){
    return refreshCanonicalConferenceOperationalDependencies(conferenceId,generation);
  }).then(function(){
    showToast(status==='apologized'?'تم تسجيل الاعتذار وإزالة التسكين إن وُجد':'تم تفعيل المشاركة');
    return true;
  }).catch(function(){showToast('تعذر تحديث حالة المشارك.','error');return false;});
}

function renderTrashSection(){
  var trash = appData.trash || {};
  var types = [
    { key: 'templates', title: 'القوالب' },
    { key: 'houseTemplates', title: 'بيوت المؤتمرات' },
    { key: 'rooms', title: 'الغرف' }
  ];
  var trashCount = types.reduce(function(total,type){ return total + ((trash[type.key] || []).length); },0);
  var h = '<section class="settings-section settings-branding-section settings-ui-accordion"><button type="button" class="settings-branding-toggle" aria-expanded="false" onclick="var content=this.nextElementSibling;var isOpen=content.classList.toggle(\'settings-branding-content-open\');content.setAttribute(\'aria-hidden\',isOpen?\'false\':\'true\');this.setAttribute(\'aria-expanded\',isOpen?\'true\':\'false\');this.querySelector(\'.settings-branding-toggle-arrow\').textContent=isOpen?\'▲\':\'▼\'"><span class="settings-accordion-heading">سلة المحذوفات <b class="settings-count-badge">'+trashCount+'</b></span><span class="settings-branding-toggle-arrow" aria-hidden="true">▼</span></button><div class="settings-branding-content settings-ui-accordion-content" aria-hidden="true">';
  var hasAny = false;
  types.forEach(function(t){
    var list = trash[t.key] || [];
    if (!list.length) return;
    hasAny = true;
    h += '<div class="settings-trash-group">';
    h += '<div class="settings-trash-group-title">' + t.title + '</div>';
    list.slice().reverse().forEach(function(item){
      var title = '';
      if (t.key === 'rooms') {
        var p = item.payload || {};
        title = 'غرفة ' + esc((p.room && p.room.number) || '-') + ' (' + esc(p.houseName || '') + ' - ' + esc(p.floorName || '') + ')';
      } else {
        title = esc((item.payload && item.payload.name) || 'عنصر');
      }
      h += '<div class="row settings-trash-item">';
      h += '<div><div class="settings-item-title">' + title + '</div><div class="settings-item-meta">' + esc(item.deletedAt || '') + '</div></div>';
      h += '<div class="row settings-item-actions">';
      h += '<button class="btn btn-blue btn-sm" onclick="restoreTrashItem(\'' + t.key + '\', \'' + item.id + '\')">استرجاع</button>';
      if(t.key!=='templates'&&t.key!=='houseTemplates'){
        h += '<button class="btn btn-red btn-sm" onclick="purgeTrashItem(\'' + t.key + '\', \'' + item.id + '\')">حذف نهائي</button>';
      }
      h += '</div></div>';
    });
    h += '</div>';
  });
  if (!hasAny) {
    h += '<div class="settings-trash-empty">سلة المحذوفات فارغة</div>';
  }
  h += '</div></section>';
  return h;
}

function renderHouseTemplatesSettings() {
  var service=window.CanonicalConferenceHouses;
  var state=service&&service.getState();
  if(!state){
    if(service)service.hydrate().then(function(){
      var route=getCanonicalConferenceRoute();
      if(route&&route.kind==='application'&&route.tabName==='settings'&&route.settingsView==='houses'&&currentTab===6){
        renderSettings();
      }
    },function(){
      var route=getCanonicalConferenceRoute();
      if(route&&route.kind==='application'&&route.tabName==='settings'&&route.settingsView==='houses'&&currentTab===6){
        showToast('تعذر تحميل بيوت المؤتمرات.','error');
      }
    });
    return '<div class="card"><div class="ui-state ui-state--loading" role="status">جارٍ تحميل بيوت المؤتمرات...</div></div>';
  }
  var templates=state.houses||[];
  var selected=templates.filter(function(item){return String(item.houseId)===String(selectedHouseTemplateId);})[0]||templates[0]||null;
  selectedHouseTemplateId=selected?selected.houseId:null;
  var allRooms=selected?getHouseTemplateRooms(selected):[],floorCount=selected?(selected.floors||[]).length:0;
  var baseBeds=allRooms.reduce(function(total,room){return total+Number(room.baseCapacity||0);},0);
  var extraBeds=allRooms.reduce(function(total,room){return total+Number(room.extraBedCapacity||0);},0);
  var roomTypeLabels={1:'فردية',2:'مزدوجة',3:'ثلاثية',4:'رباعية',5:'خماسية',6:'سداسية'};
  function roomTypeSummary(rooms){
    var counts={};
    rooms.forEach(function(room){var size=Number(room.baseCapacity||0);counts[size]=(counts[size]||0)+1;});
    return Object.keys(counts).map(Number).sort(function(a,b){return a-b;}).map(function(size){return {size:size,label:roomTypeLabels[size]||(size+' أسرة'),count:counts[size]};});
  }
  function statCard(kind,icon,value,label){return '<div class="houses-kpi houses-kpi-'+kind+'"><span class="houses-kpi-icon">'+accommodationIcon(icon)+'</span><div><b>'+value+'</b><span>'+label+'</span></div></div>';}
  var typeFilter=houseRoomTypeFilter!==null&&roomTypeSummary(allRooms).some(function(type){return type.size===houseRoomTypeFilter;})?houseRoomTypeFilter:null;
  function typeCard(type){var active=typeFilter===type.size;return '<button type="button" class="houses-kpi houses-kpi-type'+(active?' is-active':'')+'" aria-pressed="'+active+'" title="عرض الغرف '+esc(type.label)+' فقط" onclick="setCanonicalHouseRoomTypeFilter('+type.size+')"><span class="houses-kpi-icon">'+accommodationIcon('bed')+'</span><div><b>'+type.count+'</b><span>غرف '+type.label+'</span></div></button>';}
  var h='<div class="houses-page">';
  h+='<header class="houses-page-head"><div><small>المؤتمرات ‹ بيوت المؤتمرات</small><h1>بيوت المؤتمرات</h1></div><button type="button" class="houses-primary-button" onclick="createHouseTemplate()">'+accommodationIcon('plus')+' إنشاء بيت جديد</button></header>';
  h+='<div class="houses-kpis" dir="rtl" role="group" aria-label="ملخص البيت المحدد">'+statCard('floors','layers',floorCount,'الأدوار')+statCard('rooms','door',allRooms.length,'الغرف')+statCard('base','bed',baseBeds,'الأسرّة الأساسية')+statCard('extra','bed',extraBeds,'الأسرّة الإضافية')+roomTypeSummary(allRooms).map(typeCard).join('')+'</div>';
  if(typeFilter!==null)h+='<div class="houses-filter-note" role="status">يعرض غرف '+esc(roomTypeLabels[typeFilter]||(typeFilter+' أسرة'))+' فقط <button type="button" class="houses-outline-button" onclick="setCanonicalHouseRoomTypeFilter('+typeFilter+')">عرض كل الغرف</button></div>';
  h+='<div class="house-templates-layout">';
  h+='<aside class="house-templates-sidebar">';
  h+='<label class="houses-search">'+accommodationIcon('search')+'<input type="search" id="houseDirectorySearch" placeholder="بحث في البيوت" aria-label="بحث في البيوت" oninput="filterCanonicalHouseDirectoryList(this.value)"></label>';
  h+='<div class="house-template-list" id="houseDirectoryList">';
  if(templates.length){
    templates.forEach(function(ht){
      var active=selected&&selected.houseId===ht.houseId;
      var templateRooms=getHouseTemplateRooms(ht);
      var templateBedTotal=templateRooms.reduce(function(total,room){return total+Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0);},0);
      h+='<button type="button" class="house-template-list-card'+(active?' selected':'')+'" data-house-name="'+esc(ht.name||'')+'" aria-pressed="'+(active?'true':'false')+'" onclick="selectCanonicalHouse(\''+ht.houseId+'\')"><span class="house-card-icon">'+accommodationIcon('building')+'</span><span class="house-card-text"><strong>'+esc(ht.name||'بيت غير مسمى')+(ht.isActive?'':' <em class="house-inactive-label">(موقوف)</em>')+'</strong><small>'+templateRooms.length+' غرفة · '+templateBedTotal+' سرير</small></span></button>';
    });
  }else h+='<div class="ui-state ui-state--empty">أنشئ بيتًا جديدًا للبدء</div>';
  h+='<button type="button" class="house-create-card" onclick="createHouseTemplate()">'+accommodationIcon('plus')+'<span>إنشاء بيت جديد</span></button>';
  h+='</div></aside>';
  h+='<main class="house-template-details">';
  if(selected){
    h+='<div class="house-template-details-header"><div class="house-template-details-title"><small>اسم البيت</small><h3 class="house-template-name">'+esc(selected.name)+(selected.isActive?'':' <em class="house-inactive-label">(موقوف)</em>')+'</h3></div>';
    h+='<div class="house-template-actions"><button type="button" class="house-switch'+(selected.isActive?' is-on':'')+'" role="switch" aria-checked="'+(selected.isActive?'true':'false')+'" onclick="'+(selected.isActive?'deactivateCanonicalHouse':'reactivateCanonicalHouse')+'(\''+selected.houseId+'\')"><span class="house-switch-track"><span></span></span>'+(selected.isActive?'نشط':'موقوف')+'</button>';
    h+='<button type="button" class="houses-icon-button" onclick="editCanonicalHouseDirectory(\''+selected.houseId+'\')" aria-label="تعديل البيت" title="تعديل البيت">'+accommodationIcon('edit')+'</button>';
    h+='<button type="button" class="houses-outline-button" onclick="addCanonicalHouseFloor(\''+selected.houseId+'\')">'+accommodationIcon('layers')+' إضافة دور</button>';
    h+='<details class="house-more-actions"><summary class="houses-icon-button" aria-label="المزيد من إجراءات البيت" title="المزيد">⋮</summary><div><button type="button" class="btn btn-red btn-sm" onclick="deleteCanonicalHouse(\''+selected.houseId+'\')">🗑️ حذف البيت</button></div></details></div></div>';
    h+='<div class="house-template-floors">';
    if(!(selected.floors||[]).length)h+='<div class="ui-state ui-state--empty">لا توجد أدوار بعد. استخدم «إضافة دور» للبدء.</div>';
    var selectedHouseBedTotal=0;
    (selected.floors||[]).forEach(function(floor){
      var houseFloorRooms=(floor.rooms||[]).filter(function(room){return typeFilter===null||Number(room.baseCapacity||0)===typeFilter;}),floorTypes=roomTypeSummary(houseFloorRooms),floorTypeFilter=houseFloorTypeFilter[String(floor.floorId)];
      if(floorTypeFilter!==undefined&&!floorTypes.some(function(type){return type.size===floorTypeFilter;}))floorTypeFilter=undefined;
      var floorRooms=houseFloorRooms.filter(function(room){return floorTypeFilter===undefined||Number(room.baseCapacity||0)===floorTypeFilter;});
      var floorBedTotal=floorRooms.reduce(function(total,room){return total+Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0);},0);
      selectedHouseBedTotal+=(floor.rooms||[]).reduce(function(total,room){return total+Number(room.baseCapacity||0)+Number(room.extraBedCapacity||0);},0);
      if(typeFilter!==null&&!floorRooms.length)return;
      function roomRow(room){
        var baseCount=Number(room.baseCapacity||0),extraCount=Number(room.extraBedCapacity||0);
        var features=(room.hasAirConditioning!==false?'تكييف':'بدون تكييف')+' · '+(room.bathroomType==='internal'?'حمام داخلي':room.bathroomType==='external'?'حمام خارجي':'الحمام غير محدد')+(Number(room.upperBedCount||0)>0?' · '+Number(room.upperBedCount)+' علوي':'')+(Number(room.floorBedCount||0)>0?' · '+Number(room.floorBedCount)+' سحب أرضي':'');
        return '<article class="house-room-card"><b class="house-room-number">'+esc(room.roomNumber)+'</b><span class="houses-chip houses-chip-blue">'+(roomTypeLabels[baseCount]||(baseCount+' أسرة'))+'</span><div class="house-room-info"><div class="house-room-features">'+features+'</div>'+(room.notes?'<div class="house-room-notes">'+esc(room.notes)+'</div>':'')+'</div><span class="house-room-beds house-room-beds-base">'+accommodationIcon('bed')+'أساسي <b>'+baseCount+'</b></span><span class="house-room-beds house-room-beds-extra">'+accommodationIcon('bed')+'إضافي <b>'+extraCount+'</b></span><div class="house-room-actions"><button type="button" class="houses-icon-button" onclick="editCanonicalHouseRoom(\''+room.roomId+'\')" aria-label="تعديل الغرفة" title="تعديل الغرفة">'+accommodationIcon('edit')+'</button><button type="button" class="houses-icon-button houses-icon-danger" onclick="deleteCanonicalHouseRoom(\''+room.roomId+'\')" aria-label="حذف الغرفة" title="حذف الغرفة">'+accommodationIcon('trash')+'</button></div></article>';
      }
      var visibleRooms=floorRooms.slice(0,4),hiddenRooms=floorRooms.slice(4),collapsed=houseFloorCollapsed[String(floor.floorId)]===true;
      h+='<section class="house-floor-accordion'+(collapsed?' is-collapsed':'')+'"><div class="house-floor-header"><span class="house-floor-icon">'+accommodationIcon('layers')+'</span><button type="button" class="house-floor-toggle" aria-expanded="'+(!collapsed)+'" onclick="toggleCanonicalHouseFloor(\''+floor.floorId+'\',this)"><span class="house-floor-chevron">'+accommodationIcon('chevronDown')+'</span>'+esc(floor.name)+'</button><span class="houses-chip houses-chip-blue">'+floorRooms.length+' غرف</span><span class="houses-chip houses-chip-green house-floor-bed-total">'+floorBedTotal+' سرير</span>'+floorTypes.map(function(type){var active=floorTypeFilter===type.size;return '<button type="button" class="houses-chip houses-chip-type'+(active?' is-active':'')+'" aria-pressed="'+active+'" title="عرض الغرف '+esc(type.label)+' في هذا الدور فقط" onclick="setCanonicalHouseFloorTypeFilter(\''+floor.floorId+'\','+type.size+')">'+type.count+' '+type.label+'</button>';}).join('');
      h+='<div class="house-floor-actions"><button type="button" class="houses-outline-button" onclick="addCanonicalHouseRoom(\''+floor.floorId+'\')">'+accommodationIcon('plus')+' إضافة غرفة</button><button type="button" class="houses-icon-button" onclick="editCanonicalHouseFloor(\''+floor.floorId+'\')" aria-label="تعديل الدور" title="تعديل الدور">'+accommodationIcon('edit')+'</button><button type="button" class="houses-icon-button houses-icon-danger" onclick="deleteCanonicalHouseFloor(\''+floor.floorId+'\')" aria-label="حذف الدور" title="حذف الدور">'+accommodationIcon('trash')+'</button></div></div>';
      h+='<div class="house-floor-content"><div class="house-rooms-grid">';
      if(!floorRooms.length)h+='<div class="ui-state ui-state--empty">لا توجد غرف في هذا الدور. استخدم «إضافة غرفة».</div>';
      h+=visibleRooms.map(roomRow).join('');
      if(hiddenRooms.length)h+='<details class="house-rooms-more"><summary>عرض '+hiddenRooms.length+' غرف أخرى</summary>'+hiddenRooms.map(roomRow).join('')+'</details>';
      h+='</div></div></section>';
    });
    h+='<div class="house-bed-total">إجمالي عدد الأسرة في البيت: <strong>'+selectedHouseBedTotal+'</strong></div>';
    h+='<div class="houses-note">'+accommodationIcon('alert')+' لا يمكن حذف غرفة فيها نزلاء مسكّنون في أي مؤتمر، ولا حذف دور فيه غرف.</div>';
    h+='</div>';
  }else h+='<div class="ui-state ui-state--empty">لا توجد بيوت محفوظة بعد</div>';
  h+='</main></div></div>';
  return h;
}
function toggleCanonicalHouseFloor(floorId,button){
  var key=String(floorId),collapsed=houseFloorCollapsed[key]!==true,section=button&&button.closest?button.closest('.house-floor-accordion'):null;
  if(collapsed)houseFloorCollapsed[key]=true;else delete houseFloorCollapsed[key];
  if(!section)return collapsed;
  section.classList.toggle('is-collapsed',collapsed);
  button.setAttribute('aria-expanded',String(!collapsed));
  return collapsed;
}

function filterCanonicalHouseDirectoryList(value){
  var query=String(value||'').trim().toLowerCase();
  var cards=document.querySelectorAll('#houseDirectoryList .house-template-list-card');
  Array.prototype.forEach.call(cards,function(card){card.hidden=!!query&&String(card.getAttribute('data-house-name')||'').toLowerCase().indexOf(query)<0;});
}

function refreshCanonicalHouseDirectory(message){if(currentTab===6&&settingsTab==='houses')renderSettings();if(message)showToast(message);return Promise.resolve(true);}
if(window.addEventListener)window.addEventListener('conference-house-directory-change',function(){if(currentTab===6&&settingsTab==='houses')renderSettings();});
function selectCanonicalHouse(id){selectedHouseTemplateId=id;houseRoomTypeFilter=null;houseFloorTypeFilter={};renderSettings();}
function setCanonicalHouseFloorTypeFilter(floorId,size){var key=String(floorId);if(houseFloorTypeFilter[key]===Number(size))delete houseFloorTypeFilter[key];else houseFloorTypeFilter[key]=Number(size);renderSettings();}
function setCanonicalHouseRoomTypeFilter(size){houseRoomTypeFilter=houseRoomTypeFilter===Number(size)?null:Number(size);houseFloorTypeFilter={};renderSettings();}

function canonicalHouseDirectoryDialog(kind,entity,parentId){
  var labels={house:'بيت',floor:'دور',room:'غرفة'},label=labels[kind];
  if(!label)return false;
  var old=document.getElementById('canonicalHouseDirectoryDialog');
  if(old)old.remove();
  var previousFocus=document.activeElement;
  var overlay=document.createElement('div');
  overlay.id='canonicalHouseDirectoryDialog';
  overlay.className='modal-overlay canonical-house-directory-dialog';
  var panel=document.createElement('form');
  panel.className='card canonical-house-directory-panel';
  panel.dir='rtl';
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-modal','true');
  var heading=document.createElement('h3');
  heading.textContent=(entity?'تعديل ':'إضافة ')+label;
  heading.id='canonicalHouseDirectoryDialogTitle';
  panel.setAttribute('aria-labelledby',heading.id);
  panel.appendChild(heading);
  var fields=kind==='room'
    ?[['roomNumber','رقم الغرفة','text',entity&&entity.roomNumber||''],['baseCapacity','الأسرة الأساسية','number',entity?entity.baseCapacity:1],['extraBedCapacity','الأسرة الإضافية','number',entity?entity.extraBedCapacity:0],['upperBedCount','منها أسرّة علوية (للتسكين فقط)','number',entity?Number(entity.upperBedCount||0):0],['floorBedCount','منها أسرّة سحب أرضي (للتسكين فقط)','number',entity?Number(entity.floorBedCount||0):0],['notes','ملاحظات','text',entity&&entity.notes||'']]
    :[['name','اسم '+label,'text',entity&&entity.name||'']];
  if(kind==='house')fields.push(['description','وصف البيت','text',entity&&entity.description||'']);
  var controls={};
  fields.forEach(function(field){
    var wrapper=document.createElement('label');
    wrapper.className='lbl'+(field[0]==='baseCapacity'||field[0]==='extraBedCapacity'||field[0]==='upperBedCount'||field[0]==='floorBedCount'?' is-half':'');
    wrapper.textContent=field[1];
    var input=document.createElement('input');
    input.className='inp';
    input.name=field[0];
    input.type=field[2];
    input.value=String(field[3]);
    if(field[2]==='number'){input.min='0';input.step='1';}
    if(field[0]!=='notes'&&field[0]!=='description')input.required=true;
    wrapper.appendChild(input);panel.appendChild(wrapper);controls[field[0]]=input;
  });
  if(kind==='room'){
    var acLabel=document.createElement('label');acLabel.className='lbl canonical-house-directory-check';
    var acInput=document.createElement('input');acInput.type='checkbox';acInput.name='hasAirConditioning';acInput.checked=entity?entity.hasAirConditioning!==false:true;
    acLabel.appendChild(acInput);acLabel.appendChild(document.createTextNode(' الغرفة فيها تكييف'));panel.appendChild(acLabel);controls.hasAirConditioning=acInput;
    var bathLabel=document.createElement('label');bathLabel.className='lbl';bathLabel.textContent='الحمام';
    var bathSelect=document.createElement('select');bathSelect.className='inp';bathSelect.name='bathroomType';
    [['','غير محدد'],['internal','داخلي'],['external','خارجي']].forEach(function(option){var node=document.createElement('option');node.value=option[0];node.textContent=option[1];bathSelect.appendChild(node);});
    bathSelect.value=entity&&entity.bathroomType||'';bathLabel.appendChild(bathSelect);panel.appendChild(bathLabel);controls.bathroomType=bathSelect;
  }
  var message=document.createElement('div');
  message.setAttribute('role','alert');
  message.className='canonical-house-directory-message';
  panel.appendChild(message);
  var actions=document.createElement('div');
  actions.className='row canonical-house-directory-actions';
  var saveButton=document.createElement('button');
  saveButton.type='submit';saveButton.className='btn btn-purple';saveButton.textContent='حفظ '+label;
  var cancelButton=document.createElement('button');
  cancelButton.type='button';cancelButton.className='btn btn-gray';cancelButton.textContent='إلغاء';
  function close(){overlay.remove();if(previousFocus&&previousFocus.isConnected&&typeof previousFocus.focus==='function')previousFocus.focus();}
  cancelButton.onclick=close;
  panel.addEventListener('keydown',function(event){if(event.key==='Escape'&&!saveButton.disabled){event.preventDefault();close();}});
  actions.appendChild(saveButton);actions.appendChild(cancelButton);panel.appendChild(actions);
  overlay.appendChild(panel);document.body.appendChild(overlay);
  overlay.addEventListener('click',function(event){if(event.target===overlay&&!saveButton.disabled)close();});
  panel.addEventListener('submit',function(event){
    event.preventDefault();
    if(saveButton.disabled)return;
    var values={};
    Object.keys(controls).forEach(function(key){values[key]=controls[key].type==='checkbox'?controls[key].checked:controls[key].value.trim();});
    if(kind==='room'){
      var base=values.baseCapacity,extra=values.extraBedCapacity;
      if(!/^\d+$/.test(base)||!/^\d+$/.test(extra)||!Number.isSafeInteger(Number(base))||!Number.isSafeInteger(Number(extra))||Number(base)+Number(extra)<1||!Number.isSafeInteger(Number(base)+Number(extra))){
        message.textContent='أدخل سعة صحيحة: أعداد صحيحة غير سالبة ومجموع الأسرة لا يقل عن واحد.';return;
      }
      var upper=values.upperBedCount,floorBeds=values.floorBedCount;
      if(!/^\d+$/.test(upper)||!/^\d+$/.test(floorBeds)||Number(upper)>50||Number(floorBeds)>50){
        message.textContent='أدخل عدد الأسرّة العلوية وأسرّة السحب كأعداد صحيحة من صفر إلى 50.';return;
      }
      values.baseCapacity=Number(base);values.extraBedCapacity=Number(extra);values.upperBedCount=Number(upper);values.floorBedCount=Number(floorBeds);
    }
    if((kind==='room'&&!values.roomNumber)||(kind!=='room'&&!values.name)){
      message.textContent='أكمل البيانات المطلوبة.';return;
    }
    var operation,payload;
    if(kind==='house'){
      operation=entity?'update_house':'create_house';
      payload={name:values.name,description:values.description,position:entity?entity.position:0};
      if(entity){payload.houseId=entity.houseId;payload.expectedRevision=entity.revision;payload.isActive=entity.isActive;}
    }else if(kind==='floor'){
      operation=entity?'update_floor':'create_floor';
      payload={name:values.name,position:entity?entity.position:0};
      if(entity){payload.floorId=entity.floorId;payload.expectedRevision=entity.revision;}
      else payload.houseId=parentId;
    }else{
      operation=entity?'update_room':'create_room';
      payload={roomNumber:values.roomNumber,baseCapacity:values.baseCapacity,extraBedCapacity:values.extraBedCapacity,notes:values.notes,hasAirConditioning:values.hasAirConditioning===true,bathroomType:values.bathroomType,upperBedCount:values.upperBedCount,floorBedCount:values.floorBedCount,position:entity?entity.position:0};
      if(entity){payload.roomId=entity.roomId;payload.expectedRevision=entity.revision;}
      else payload.floorId=parentId;
    }
    saveButton.disabled=true;cancelButton.disabled=true;message.textContent='';
    Promise.resolve().then(function(){return window.CanonicalConferenceHouses.mutate(operation,payload);})
      .then(function(){close();return refreshCanonicalHouseDirectory('✅ تم حفظ '+label);})
      .catch(function(error){
        message.textContent='تعذر الحفظ. راجع البيانات والصلاحيات ثم حاول مرة أخرى.';
        if(window.console&&console.error)console.error('CANONICAL_HOUSE_DIRECTORY_SAVE_FAILED',error);
      }).finally(function(){saveButton.disabled=false;cancelButton.disabled=false;});
  });
  controls[fields[0][0]].focus();
  return true;
}
function createHouseTemplate(){return canonicalHouseDirectoryDialog('house',null,null);}
function editCanonicalHouseDirectory(id){var entity=findCanonicalHouseDirectoryEntity('house',id);return entity?canonicalHouseDirectoryDialog('house',entity,null):false;}
function reportCanonicalHouseDirectoryMutationFailure(action,error){showToast('تعذر '+action+'. تحقق من الصلاحيات أو ارتباط العنصر بحجوزات قائمة، ثم حاول مرة أخرى.','error');if(window.console&&console.error)console.error('CANONICAL_HOUSE_DIRECTORY_MUTATION_FAILED',error);return false;}
function deactivateCanonicalHouse(id){var state=window.CanonicalConferenceHouses.getState(),house=(state&&state.houses||[]).filter(function(item){return item.houseId===id;})[0];if(!house||!confirm('إيقاف البيت عن الاستخدام الجديد؟'))return false;return window.CanonicalConferenceHouses.mutate('deactivate_house',{houseId:id,expectedRevision:house.revision}).then(function(){return refreshCanonicalHouseDirectory('✅ تم إيقاف البيت');}).catch(function(error){return reportCanonicalHouseDirectoryMutationFailure('إيقاف البيت',error);});}
function reactivateCanonicalHouse(id){
  var house=findCanonicalHouseDirectoryEntity('house',id);
  if(!house||house.isActive)return false;
  if(!confirm('إعادة تفعيل البيت «'+house.name+'» للاستخدام الجديد؟'))return false;
  return window.CanonicalConferenceHouses.mutate('update_house',{
    houseId:id,expectedRevision:house.revision,name:house.name,
    description:house.description||'',position:house.position,isActive:true
  }).then(function(){return refreshCanonicalHouseDirectory('✅ تم إعادة تفعيل البيت');})
    .catch(function(error){return reportCanonicalHouseDirectoryMutationFailure('إعادة تفعيل البيت',error);});
}
function deleteCanonicalHouse(id){
  var state=window.CanonicalConferenceHouses.getState();
  var house=(state&&state.houses||[]).filter(function(item){return item.houseId===id;})[0];
  if(!house)return false;
  if((house.floors||[]).length){showToast('لا يمكن حذف البيت قبل حذف الغرف والأدوار التابعة له.','error');return false;}
  if(!confirm('حذف البيت «'+house.name+'» نهائيًا؟ لا يمكن التراجع عن الحذف.'))return false;
  return window.CanonicalConferenceHouses.mutate('delete_house',{houseId:id,expectedRevision:house.revision})
    .then(function(){selectedHouseTemplateId=null;return refreshCanonicalHouseDirectory('✅ تم حذف البيت');})
    .catch(function(error){return reportCanonicalHouseDirectoryMutationFailure('حذف البيت',error);});
}
function addCanonicalHouseFloor(id){return canonicalHouseDirectoryDialog('floor',null,id);}
function addCanonicalHouseRoom(id){return canonicalHouseDirectoryDialog('room',null,id);}
function findCanonicalHouseDirectoryEntity(kind,id){var state=window.CanonicalConferenceHouses.getState(),found=null;(state&&state.houses||[]).some(function(house){if(kind==='house'&&house.houseId===id){found=house;return true;}return (house.floors||[]).some(function(floor){if(kind==='floor'&&floor.floorId===id){found=floor;return true;}return (floor.rooms||[]).some(function(room){if(kind==='room'&&room.roomId===id){found=room;return true;}return false;});});});return found;}
function editCanonicalHouseFloor(id){var entity=findCanonicalHouseDirectoryEntity('floor',id);return entity?canonicalHouseDirectoryDialog('floor',entity,null):false;}
function deleteCanonicalHouseFloor(id){var floor=findCanonicalHouseDirectoryEntity('floor',id);if(!floor||!confirm('حذف الدور؟'))return false;return window.CanonicalConferenceHouses.mutate('delete_floor',{floorId:id,expectedRevision:floor.revision}).then(function(){return refreshCanonicalHouseDirectory('✅ تم حذف الدور');}).catch(function(error){return reportCanonicalHouseDirectoryMutationFailure('حذف الدور',error);});}
function editCanonicalHouseRoom(id){var entity=findCanonicalHouseDirectoryEntity('room',id);return entity?canonicalHouseDirectoryDialog('room',entity,null):false;}
function deleteCanonicalHouseRoom(id){var room=findCanonicalHouseDirectoryEntity('room',id);if(!room||!confirm('حذف الغرفة؟'))return false;return window.CanonicalConferenceHouses.mutate('delete_room',{roomId:id,expectedRevision:room.revision}).then(function(){return refreshCanonicalHouseDirectory('✅ تم حذف الغرفة');}).catch(function(error){return reportCanonicalHouseDirectoryMutationFailure('حذف الغرفة',error);});}


function openFloorFromHouseEditor() {
  if (!editHouseTemplateId) {
    alert('احفظ البيت أولاً ثم أضف الأدوار.');
    return;
  }
  openTemplateFloorModal(editHouseTemplateId, null);
}

function openTemplateFloorModal(houseId, floorId) {
  var house = getHouseTemplateById(houseId);
  if (!house) return;
  templateFloorDialog.houseId = houseId;
  templateFloorDialog.floorId = floorId || null;
  var floor = null;
  if (floorId) {
    (house.floors || []).forEach(function(item) {
      if (item.id === floorId) floor = item;
    });
  }
  ge('tf_title').textContent = floor ? ' تعديل الدور' : 'إضافة دور';
  ge('tf_house_name').textContent = house.name || 'بيت غير مسمى';
  ge('tf_floor_name').value = floor ? floor.name : '';
  ge('houseFloorModal').style.display = 'flex';
}

function closeTemplateFloorModal() {
  ge('houseFloorModal').style.display = 'none';
  templateFloorDialog.houseId = null;
  templateFloorDialog.floorId = null;
}

function refreshConferenceHouseAfterTemplateMutation(template,options){
  options=options||{};
  var currentConference = getCurrentConference();
  var updatedConferenceHouseCount = options.templateFloorId
    ?syncConferenceFloorFromTemplate(
      currentConference,template,options.templateFloorId
    )
    :updateConferenceHousesFromTemplate(currentConference, template);
  return {
    count: updatedConferenceHouseCount,
    render: function(){
      if(!updatedConferenceHouseCount) return;
      renderAccommodation();
      var activeRoomsModal = ge('addRoomFromTemplateModal');
      if(activeRoomsModal && activeRoomsModal.style.display !== 'none'){
        renderActiveRoomsManager();
      }
    }
  };
}

function saveTemplateFloor() {
  var sourceHouse = getHouseTemplateById(templateFloorDialog.houseId);
  var house = sourceHouse ? deepClone(sourceHouse) : null;
  if (!house) return;
  var floorName = ge('tf_floor_name').value.trim();
  if (!floorName) {
    alert('أدخل اسم الدور');
    return;
  }
  var floor = null;
  if (templateFloorDialog.floorId) {
    (house.floors || []).forEach(function(item) {
      if (item.id === templateFloorDialog.floorId) floor = item;
    });
    if (!floor) return;
  }
  var duplicateName = false;
  (house.floors || []).forEach(function(item) {
    if (item !== floor && (item.name || '').trim() === floorName) duplicateName = true;
  });
  if (duplicateName) {
    alert('يوجد دور آخر بنفس الاسم في هذا البيت');
    return;
  }
  if (floor) {
    floor.name = floorName;
  } else {
    house.floors = house.floors || [];
    floor=createDefaultFloor(floorName);
    house.floors.push(floor);
  }
  return saveTemplateOnly({houseTemplateId:house.id,action:'upsert',payload:house}).then(function(){
    var hydratedHouse=getHouseTemplateById(house.id);
    var conferenceRefresh=refreshConferenceHouseAfterTemplateMutation(hydratedHouse,{
      templateFloorId:floor.id
    });
    selectedHouseTemplateId = house.id;
    var conferenceHeader=ge('globalConferenceHeader');
    if(conferenceHeader)conferenceHeader.style.display='';
    if (editHouseTemplateId === house.id && ge('houseTemplateModal').style.display !== 'none') {
      ht_renderTemplate(hydratedHouse);
    }
    closeTemplateFloorModal();
    conferenceRefresh.render();
    renderSettings();
    return true;
  },function(){
    return false;
  });
}

function renderTemplateRoomModal() {
  var houseSel = ge('tr_house');
  var floorSel = ge('tr_floor');
  if (!houseSel || !floorSel) return;
  var houses = appData.houseTemplates || [];
  var selectedHouseId = houseSel.value || (templateRoomDialog.houseId || '');
  houseSel.innerHTML = '';
  houses.forEach(function(house) {
    var opt = document.createElement('option');
    opt.value = house.id;
    opt.textContent = house.name || 'بيت غير مسمى';
    houseSel.appendChild(opt);
  });
  if (!selectedHouseId && houses.length) selectedHouseId = houses[0].id;
  if (selectedHouseId) houseSel.value = selectedHouseId;
  templateRoomDialog.houseId = selectedHouseId || null;

  floorSel.innerHTML = '';
  var house = getHouseTemplateById(selectedHouseId);
  if (house) {
    (house.floors || []).forEach(function(floor) {
      var opt2 = document.createElement('option');
      opt2.value = floor.id;
      opt2.textContent = floor.name || 'دور غير مسمى';
      floorSel.appendChild(opt2);
    });
    if (!templateRoomDialog.floorId || !(house.floors || []).some(function(item) { return item.id === templateRoomDialog.floorId; })) {
      templateRoomDialog.floorId = house.floors && house.floors.length ? house.floors[0].id : null;
    }
    if (templateRoomDialog.floorId) floorSel.value = templateRoomDialog.floorId;
  }
}

function openTemplateRoomModal(houseId, floorId, roomId) {
  templateRoomDialog.houseId = houseId || null;
  templateRoomDialog.floorId = floorId || null;
  templateRoomDialog.roomId = roomId || null;
  var sourceHouse = getHouseTemplateById(houseId);
  var house = sourceHouse ? deepClone(sourceHouse) : null;
  var floor = null;
  var room = null;
  if (house) {
    (house.floors || []).forEach(function(item) {
      if (item.id === floorId) floor = item;
    });
    if (floor) {
      (floor.rooms || []).forEach(function(item) {
        if (item.id === roomId) room = item;
      });
    }
  }
  ge('tr_title').textContent = room ? ' تعديل غرفة' : 'إضافة غرفة';
  ge('tr_room_number').value = room ? room.number || '' : '';
  ge('tr_room_beds').value = room ? (room.beds || 1) : 1;
  ge('tr_room_extra_beds').value = room ? (room.extraBeds || 0) : 0;
  ge('tr_room_notes').value = room ? (room.notes || '') : '';
  ge('tr_room_closed').checked = !!(room && room.closed);
  ge('tr_room_closed_day').value = room && room.closedDay !== undefined && room.closedDay !== null ? room.closedDay : '';
  ge('tr_room_closed_day').parentNode.style.display = ge('tr_room_closed').checked ? '' : 'none';
  ge('tr_house').value = houseId || '';
  ge('tr_house').setAttribute('data-original-house-id', room ? houseId : '');
  renderTemplateRoomModal();
  ge('houseRoomModal').style.display = 'flex';
}

function closeTemplateRoomModal() {
  ge('houseRoomModal').style.display = 'none';
  templateRoomDialog.houseId = null;
  templateRoomDialog.floorId = null;
  templateRoomDialog.roomId = null;
}

function saveTemplateRoom() {
  var houseId = ge('tr_house').value;
  var floorId = ge('tr_floor').value;
  var number = ge('tr_room_number').value.trim();
  var beds = parseInt(ge('tr_room_beds').value, 10);
  var extraBeds = parseInt(ge('tr_room_extra_beds').value, 10);
  var notes = ge('tr_room_notes').value.trim();
  var closed = !!ge('tr_room_closed').checked;
  var closedDayRaw = ge('tr_room_closed_day').value;
  var closedDay = !closed || closedDayRaw === '' ? null : parseInt(closedDayRaw, 10);
  if (!houseId || !floorId) { alert('اختر البيت والدور'); return; }
  if (!number) { alert('أدخل رقم الغرفة'); return; }
  if (isNaN(beds) || beds < 1) { alert('عدد الأسرة يجب أن يكون واحدًا على الأقل'); return; }
  if (isNaN(extraBeds)) extraBeds = 0;
  if (extraBeds < 0) { alert('عدد الأسرة الإضافية لا يمكن أن يكون سالبًا'); return; }
  if (closed && closedDayRaw !== '' && (isNaN(closedDay) || closedDay < 1)) { alert('يوم الإغلاق يجب أن يكون رقمًا صحيحًا'); return; }
  var originalHouseId = ge('tr_house').getAttribute('data-original-house-id') || '';
  if (templateRoomDialog.roomId && originalHouseId && houseId !== originalHouseId) {
    alert('لا يمكن نقل الغرفة إلى بيت آخر');
    return;
  }
  var house = getHouseTemplateById(houseId);
  if (!house) return;
  var floor = null;
  (house.floors || []).forEach(function(item) {
    if (item.id === floorId) floor = item;
  });
  if (!floor) return;
  var room = null;
  var originalFloor = null;
  if (templateRoomDialog.roomId) {
    (house.floors || []).forEach(function(item) {
      (item.rooms || []).forEach(function(existingRoom) {
        if (!room && existingRoom.id === templateRoomDialog.roomId) {
          room = existingRoom;
          originalFloor = item;
        }
      });
    });
    if (!room || !originalFloor) return;
  }
  var duplicateNumber = false;
  (house.floors || []).forEach(function(item) {
    (item.rooms || []).forEach(function(existingRoom) {
      if (existingRoom !== room && (existingRoom.number || '').trim() === number) duplicateNumber = true;
    });
  });
  if (duplicateNumber) {
    alert('يوجد غرفة أخرى بنفس الرقم في هذا البيت');
    return;
  }
  if (room) {
    room.number = number;
    room.beds = beds;
    room.extraBeds = extraBeds;
    room.notes = notes;
    room.closed = closed;
    room.closedDay = closedDay;
    if (originalFloor !== floor) {
      originalFloor.rooms = (originalFloor.rooms || []).filter(function(item) { return item !== room; });
      floor.rooms = floor.rooms || [];
      floor.rooms.push(room);
    }
  } else {
    floor.rooms = floor.rooms || [];
    floor.rooms.push({ id: uid(), number: number, beds: beds, extraBeds: extraBeds, notes: notes, guests: [], children: [], closed: closed, closedDay: closedDay });
  }
  return saveTemplateOnly({houseTemplateId:house.id,action:'upsert',payload:house}).then(function(){
    selectedHouseTemplateId = house.id;
    var hydratedHouse=getHouseTemplateById(house.id);
    if (editHouseTemplateId === house.id && ge('houseTemplateModal').style.display !== 'none') {
      ht_renderTemplate(hydratedHouse);
    }
    closeTemplateRoomModal();
    renderSettings();
    return true;
  },function(){
    return false;
  });
}

function saveSettings(){
  var current=getCurrentConference();
  if(!current)return false;
  var linked=getCanonicalConferenceCoreLink(current.id);
  if(linked){
    var integration=window.PlatformIntegration,state=integration&&integration.getConferenceCoreState(current.id);
    if(!state||!state.core||window.navigator&&window.navigator.onLine===false)return false;
    return integration.mutateConferenceCore(current.id,{name:ge('cfg_name').value.trim()||'المؤتمر',place:ge('cfg_place')?ge('cfg_place').value.trim():'',startDate:ge('cfg_start').value,endDate:ge('cfg_end').value,status:state.core.status}).then(function(){renderSettings();return true}).catch(function(){return false});
  }
  var conf=current.conf||{};
  var startDate=ge('cfg_start').value;
  var endDate=ge('cfg_end').value;
  var period=null;
  if(startDate||endDate){
    if(!startDate||!endDate){
      alert('يرجى إدخال تاريخ البداية وتاريخ النهاية.');
      return false;
    }
    period=calculateConferencePeriod(startDate,endDate);
    if(!period.valid){
      alert(period.error==='end_before_start'
        ?'تاريخ نهاية المؤتمر يجب ألا يسبق تاريخ البداية.'
        :'أحد تاريخي المؤتمر غير صالح.');
      return false;
    }
  }
  conf.name=ge('cfg_name').value.trim()||'المؤتمر';
  conf.days=period?period.days:(parseInt(ge('cfg_days').value,10)||1);
  conf.nights=period?period.nights:Math.max(0,conf.days-1);
  conf.schedule=period?buildConferenceSchedule(startDate,endDate):[];
  conf.place=ge('cfg_place') ? ge('cfg_place').value.trim() : (conf.place || '');
  conf.startDate=startDate;
  conf.endDate=endDate;
  current.conf=conf;
  current.startDate=startDate;
  current.endDate=endDate;
  current.days=conf.days;
  current.nights=conf.nights;
  current.schedule=conf.schedule;
  syncConferencePeriod(current);
  if (ge('cfg_house_template')) conf.houseTemplateId = ge('cfg_house_template').value || '';
  updateLogoText();
  if(!save())return false;
  renderSettings();showToast('✅ تم حفظ الإعدادات');
  return true;
}


function saveHouseTemplate() {
  if (!editHouseTemplateId && !confirm('سيتم إنشاء خريطة بيت جديدة. متابعة؟')) return;
  var name = ge('ht_name').value.trim();
  if (!name) { alert('الرجاء إدخال اسم للبيت.'); return; }

  var previousSelectedHouseTemplateId = selectedHouseTemplateId;
  var previousEditHouseTemplateId = editHouseTemplateId;
  var sourceTemplate = editHouseTemplateId ? getHouseTemplateById(editHouseTemplateId) : null;
  var template = sourceTemplate ? deepClone(sourceTemplate) : null;
  if (!template) {
    template = { id: editHouseTemplateId || uid(), name: '', description: '', floors: [] };
  }
  var existingFloors = template.floors || [];
  var savedFloors = [];
  template.name = name;
  template.description = ge('ht_desc').value.trim();

  ge('ht_floors_container').querySelectorAll('.ht-floor-box').forEach(function(floorEl) {
    var floorId = floorEl.id.replace('ht_floor_', '');
    var floor = null;
    for (var floorIndex = 0; floorIndex < existingFloors.length; floorIndex++) {
      if (existingFloors[floorIndex].id === floorId) {
        floor = existingFloors[floorIndex];
        break;
      }
    }
    if (!floor) floor = { id: floorId, name: '', rooms: [] };
    var existingRooms = floor.rooms || [];
    var savedRooms = [];
    floor.name = floorEl.querySelector('.ht-floor-name').value.trim() || 'دور غير مسمى';
    floorEl.querySelectorAll('.ht-room-box').forEach(function(roomEl) {
      var roomId = roomEl.getAttribute('data-room-id');
      if (!roomId) {
        roomId = uid();
        roomEl.setAttribute('data-room-id', roomId);
      }
      var room = null;
      for (var roomIndex = 0; roomIndex < existingRooms.length; roomIndex++) {
        if (existingRooms[roomIndex].id === roomId) {
          room = existingRooms[roomIndex];
          break;
        }
      }
      if (!room) {
        room = { id: roomId, number: '', beds: 1, extraBeds: 0, notes: '', guests: [], children: [], closed: false, closedDay: null };
      }
      room.number = roomEl.querySelector('.ht-room-number').value.trim();
      room.beds = parseInt(roomEl.querySelector('.ht-room-beds').value, 10) || 1;
      room.notes = roomEl.querySelector('.ht-room-notes').value.trim();
      if (room.number) { // Only save rooms that have a number
        savedRooms.push(room);
      }
    });
    floor.rooms = savedRooms;
    savedFloors.push(floor);
  });
  template.floors = savedFloors;

  return saveTemplateOnly({houseTemplateId:template.id,action:'upsert',payload:template}).then(function(){
    selectedHouseTemplateId = template.id;
    closeHouseTemplateEditor();
    renderSettings();
    showToast('✅ تم حفظ خريطة البيت بنجاح');
    return true;
  },function(){
    selectedHouseTemplateId = previousSelectedHouseTemplateId;
    editHouseTemplateId = previousEditHouseTemplateId;
    return false;
  });
}

function deleteHouseTemplate(id) {
  var target = null;
  (appData.houseTemplates || []).forEach(function(ht){ if (!target && ht.id === id) target = ht; });
  if (!target) return;
  if (!confirm('حذف خريطة البيت "' + (target.name || 'بيت غير مسمى') + '"؟ يمكن استعادتها من سلة المحذوفات.')) return;
  var previousSelectedHouseTemplateId = selectedHouseTemplateId;
  var previousEditHouseTemplateId = editHouseTemplateId;
  return saveTemplateOnly({houseTemplateId:id,action:'delete'}).then(function(){
    if (selectedHouseTemplateId === id) {
      selectedHouseTemplateId = appData.houseTemplates.length ? appData.houseTemplates[0].id : null;
    }
    renderSettings();
    showToast('🗑️ تم نقل خريطة البيت إلى سلة المحذوفات', 'error');
    return true;
  },function(){
    selectedHouseTemplateId = previousSelectedHouseTemplateId;
    editHouseTemplateId = previousEditHouseTemplateId;
    return false;
  });
}

function duplicateHouseTemplate(id) {
  var original = null;
  var templates = appData.houseTemplates || [];
  for (var i = 0; i < templates.length; i++) {
    if (templates[i].id === id) {
      original = templates[i]; break;
    }
  }
  if (!original) return;
  var newTemplate = {
    id: uid(),
    name: (original.name || 'بيت غير مسمى') + ' (نسخة)',
    description: original.description || '',
    floors: []
  };
  (original.floors || []).forEach(function(floor) {
    var newFloor = { id: uid(), name: floor.name || 'دور غير مسمى', rooms: [] };
    (floor.rooms || []).forEach(function(room) {
      newFloor.rooms.push({
        id: uid(),
        number: room.number || '',
        beds: typeof room.beds === 'number' ? room.beds : (parseInt(room.beds, 10) || 1),
        extraBeds: typeof room.extraBeds === 'number' ? room.extraBeds : (parseInt(room.extraBeds, 10) || 0),
        notes: room.notes || '',
        guests: [],
        children: [],
        closed: !!room.closed,
        closedDay: room.closedDay === undefined ? null : room.closedDay
      });
    });
    newTemplate.floors.push(newFloor);
  });
  return saveTemplateOnly({houseTemplateId:newTemplate.id,action:'upsert',payload:newTemplate}).then(function(){
    selectedHouseTemplateId = newTemplate.id;
    renderSettings();
    showToast('✅ تم نسخ الخريطة');
    return true;
  },function(){return false;});
}

var editHouseTemplateId = null;
function openHouseTemplateEditor(id) {
  editHouseTemplateId = id;
  selectedHouseTemplateId = id || selectedHouseTemplateId;
  var template = null;
  if (id) {
    template = getHouseTemplateById(id);
  }
  ge('ht_title').textContent = template ? '🏠 تعديل خريطة البيت' : '🏠 إنشاء خريطة بيت جديدة';
  ge('ht_name').value = template ? template.name : '';
  ge('ht_desc').value = template ? template.description : '';
  ht_renderTemplate(template);
  ge('houseTemplateModal').style.display = 'flex';
}

function closeHouseTemplateEditor() {
  ge('houseTemplateModal').style.display = 'none';
  editHouseTemplateId = null;
}

function openNativeDatePicker(input){
  if (!input || input.disabled || input.readOnly) return;
  if (typeof input.showPicker === 'function') {
    try {
      input.showPicker();
    } catch (e) {}
  }
}

function formatConferenceScheduleDate(value){
  var parts=String(value||'').split('-');
  return parts.length===3?parts[2]+'/'+parts[1]+'/'+parts[0]:String(value||'');
}

function updateConferencePeriodPreview(){
  var preview=ge('conferencePeriodPreview');
  var daysInput=ge('cfg_days');
  var startDate=ge('cfg_start')?ge('cfg_start').value:'';
  var endDate=ge('cfg_end')?ge('cfg_end').value:'';
  if(!preview)return;
  if(!startDate&&!endDate){
    preview.style.color='#5A7A9A';
    preview.textContent='حدد تاريخ البداية والنهاية لحساب مدة المؤتمر تلقائيًا.';
    return;
  }
  if(!startDate||!endDate){
    preview.style.color='#C0392B';
    preview.textContent='يرجى إدخال تاريخ البداية وتاريخ النهاية.';
    return;
  }
  var period=calculateConferencePeriod(startDate,endDate);
  if(!period.valid){
    preview.style.color='#C0392B';
    preview.textContent=period.error==='end_before_start'
      ?'تاريخ نهاية المؤتمر يجب ألا يسبق تاريخ البداية.'
      :'أحد تاريخي المؤتمر غير صالح.';
    return;
  }
  if(daysInput)daysInput.value=period.days;
  var schedule=buildConferenceSchedule(startDate,endDate);
  preview.style.color='#1F4E79';
  preview.innerHTML='<div style="font-weight:800;margin-bottom:5px">مدة المؤتمر: '+period.days+' أيام — '+period.nights+' ليالٍ</div>'+
    '<div>'+schedule.map(function(item){
      return 'اليوم '+item.dayNumber+': '+formatConferenceScheduleDate(item.date);
    }).join(' | ')+'</div>';
}

var conferenceCanonicalCreatePending=null;
var conferenceCanonicalCreateDraft=null;
function createConferenceFromSelection(){
  var name = ge('cfg_name') ? ge('cfg_name').value.trim() : '';
  var startDate = ge('cfg_start') ? ge('cfg_start').value : '';
  var endDate = ge('cfg_end') ? ge('cfg_end').value : '';
  var days = parseInt(ge('cfg_days') ? ge('cfg_days').value : 1, 10) || 1;
  var place = ge('cfg_place') ? ge('cfg_place').value.trim() : '';
  var period=null;
  if(startDate||endDate){
    if(!startDate||!endDate){
      alert('يرجى إدخال تاريخ البداية وتاريخ النهاية.');
      return;
    }
    period=calculateConferencePeriod(startDate,endDate);
    if(!period.valid){
      alert(period.error==='end_before_start'
        ?'تاريخ نهاية المؤتمر يجب ألا يسبق تاريخ البداية.'
        :'أحد تاريخي المؤتمر غير صالح.');
      return;
    }
    days=period.days;
  }
  var nights=period?period.nights:Math.max(0,days-1);
  var schedule=period?buildConferenceSchedule(startDate,endDate):[];

  if (conferenceDialogMode === 'edit') {
    var current = getCurrentConference();
    if (!current) return;
    var canonicalLink=getCanonicalConferenceCoreLink(current.id);
    if(canonicalLink){
      var integration=window.PlatformIntegration;
      var canonicalState=integration&&
        integration.getConferenceCoreState(current.id);
      if(!canonicalState||window.navigator&&window.navigator.onLine===false){
        showToast('تعذر تعديل بيانات المؤتمر دون اتصال بالخادم.','error');
        return false;
      }
      return integration.mutateConferenceCore(current.id,{
        name:name,place:place,startDate:startDate,endDate:endDate,status:canonicalState.core.status
      }).then(function(){
        closeNewConferenceModal();
        invalidateConferenceTabHydration(current.id);
        renderTab(currentTab);
        showToast('✅ تم تحديث بيانات المؤتمر');
        return true;
      }).catch(function(error){
        var code=String(error&&error.code||'');
        if(code==='CONFERENCE_CORE_REVISION_CONFLICT'){
          hydrateCanonicalConferenceCore(current.id,{silent:true})
            .catch(function(){});
        }
        showToast(code==='CONFERENCE_CORE_REVISION_CONFLICT'
          ?'تم تعديل المؤتمر من جلسة أخرى. راجع البيانات وحاول مجددًا.'
          :'تعذر تحديث بيانات المؤتمر. راجع الاتصال والصلاحيات.','#E74C3C');
        return false;
      });
    }
    showToast('تعديل مؤتمر غير مرتبط بالخادم غير مدعوم.','error');
    return false;
  }

  if(!name||!startDate||!endDate||!period||!period.valid){
    showToast('اسم المؤتمر وتاريخا البداية والنهاية مطلوبة.','error');
    return false;
  }
  if(!window.PlatformDeviceSession||typeof window.PlatformDeviceSession.invokeModuleProtected!=='function'||
     !window.StartupConferenceDiscovery||typeof window.StartupConferenceDiscovery.refresh!=='function'){
    showToast('خدمة إنشاء المؤتمرات غير متاحة.','error');
    return false;
  }
  if(conferenceCanonicalCreatePending)return conferenceCanonicalCreatePending;
  if(!conferenceCanonicalCreateDraft||conferenceCanonicalCreateDraft.name!==name||
     conferenceCanonicalCreateDraft.startDate!==startDate||conferenceCanonicalCreateDraft.endDate!==endDate){
    if(!window.crypto||typeof window.crypto.randomUUID!=='function'){
      showToast('تعذر إنشاء معرّف آمن للمؤتمر.','error');return false;
    }
    conferenceCanonicalCreateDraft={name:name,startDate:startDate,endDate:endDate,
      operationId:window.crypto.randomUUID(),conferenceId:window.crypto.randomUUID()};
  }
  var draft=conferenceCanonicalCreateDraft;
  var button=ge('nc_save_btn');
  if(button)button.disabled=true;
  var created=false;
  var flight=window.PlatformDeviceSession.invokeModuleProtected('conference','create_canonical_conference',{
    p_operation_id:draft.operationId,p_requested_conference_id:draft.conferenceId,
    p_name:name,p_start_date:startDate,p_end_date:endDate
  }).then(function(response){
    if(!response||!['created','duplicate'].includes(response.status)||
       String(response.conferenceId)!==draft.conferenceId||
       String(response.operationId)!==draft.operationId){
      throw new Error('CANONICAL_CONFERENCE_CREATE_RESULT_INVALID');
    }
    created=true;
    return window.StartupConferenceDiscovery.refresh();
  }).then(function(listed){
    if(!listed||listed.ok!==true)throw new Error('CANONICAL_CONFERENCE_DISCOVERY_FAILED');
    var found=window.StartupConferenceDiscovery.getRecords&&
      window.StartupConferenceDiscovery.getRecords().some(function(item){return String(item.id)===draft.conferenceId;});
    if(!found)throw new Error('CREATED_CONFERENCE_NOT_DISCOVERED');
    conferenceCanonicalCreateDraft=null;
    closeNewConferenceModal();
    showStartupConferenceList();
    return Promise.resolve(openDiscoveredConferenceFromStartup(draft.conferenceId)).then(function(opened){
      if(!opened||opened.ok!==true){
        showToast('تم إنشاء المؤتمر وظهر في القائمة، لكن تعذر فتحه. يمكنك إعادة فتحه من قائمة المؤتمرات.','error');
        return false;
      }
      showToast('تم إنشاء المؤتمر وفتحه بنجاح');
      return opened;
    });
  }).catch(function(error){
    showToast(created?'تم إنشاء المؤتمر لكن تعذر تأكيد ظهوره أو فتحه. أعد تحديث قائمة المؤتمرات.':
      'تعذر تأكيد إنشاء المؤتمر. أعد المحاولة دون تغيير البيانات.','#E74C3C');
    return false;
  }).finally(function(){
    if(conferenceCanonicalCreatePending===flight)conferenceCanonicalCreatePending=null;
    if(button)button.disabled=false;
  });
  conferenceCanonicalCreatePending=flight;
  return flight;
}

function collectConferenceSelection(){
  var selected = [];
  var templates = appData.houseTemplates || [];
  templates.forEach(function(house) {
    var houseBox = ge('nc_house_' + house.id);
    if (!houseBox || !houseBox.checked) return;
    var cloned = deepClone(house);
    normalizeHouseStructure(cloned);
    var houseSelection = conferenceDraft && conferenceDraft.houses ? conferenceDraft.houses[house.id] : null;
    var roomsByFloor = houseSelection && houseSelection.rooms ? houseSelection.rooms : {};
    var filteredFloors = [];
    (cloned.floors || []).forEach(function(floor) {
      var selectedRooms = [];
      (floor.rooms || []).forEach(function(room) {
        if (roomsByFloor[room.id]) {
          selectedRooms.push(room);
        }
      });
      if (selectedRooms.length) {
        floor.rooms = selectedRooms;
        filteredFloors.push(floor);
      }
    });
    if (filteredFloors.length) {
      cloned.floors = filteredFloors;
      selected.push(cloned);
    }
  });
  return selected;
}

function openNewConferenceModal(mode){
  if(window.StartupAccessGate&&!window.StartupAccessGate.isAllowed())return false;
  conferenceDraft = null;
  // Retain the operation ID when the server outcome is still uncertain.
  conferenceDialogMode = (mode === 'edit') ? 'edit' : 'create';
  var current = getCurrentConference();
  var conf = (conferenceDialogMode === 'edit' && current) ? (current.conf || {}) : {};
  var coreState=conferenceDialogMode==='edit'&&current&&getCanonicalConferenceCoreLink(current.id)&&window.PlatformIntegration?window.PlatformIntegration.getConferenceCoreState(current.id):null;
  if(coreState&&coreState.core)conf=coreState.core;

  ge('nc_modal_title').textContent = conferenceDialogMode === 'edit' ? '✏️ تعديل المؤتمر' : '➕ مؤتمر جديد';
  ge('nc_save_btn').textContent = conferenceDialogMode === 'edit' ? '💾 حفظ التعديلات' : '💾 إنشاء المؤتمر';
  var retryDraft=conferenceDialogMode==='create'?conferenceCanonicalCreateDraft:null;
  ge('cfg_name').value = retryDraft ? retryDraft.name : (conf.name || '');
  ge('cfg_days').value = conf.days || 1;
  ge('cfg_place').value = conf.place || '';
  ge('cfg_start').value = retryDraft ? retryDraft.startDate : (conf.startDate || '');
  ge('cfg_end').value = retryDraft ? retryDraft.endDate : (conf.endDate || '');
  if(ge('cfg_place'))ge('cfg_place').disabled=false;

  ge('newConferenceModal').style.display = 'flex';
  updateConferencePeriodPreview();
  return true;
}

function closeNewConferenceModal(){
  ge('newConferenceModal').style.display = 'none';
  conferenceDraft = null;
  conferenceDialogMode = 'create';
}

function editCurrentConference(){
  var current=getCurrentConference();
  var link=current&&getCanonicalConferenceCoreLink(current.id);
  if(link&&(!window.PlatformIntegration||
    !window.PlatformIntegration.getConferenceCoreState(current.id)||
    window.navigator&&window.navigator.onLine===false)){
    showToast('تعذر تعديل بيانات المؤتمر دون اتصال بالخادم.','error');
    return false;
  }
  openNewConferenceModal('edit');
}


function renderNewConferenceModal(){
  var container = ge('nc_houses_container');
  if (!container) return;
  var templates = appData.houseTemplates || [];
  var h = '';
  if (!templates.length) {
    h = '<div style="text-align:center;padding:20px;color:var(--platform-neutral);">لا توجد بيوت محفوظة بعد</div>';
    container.innerHTML = h;
    return;
  }
  templates.forEach(function(house) {
    normalizeHouseStructure(house);
    if (!conferenceDraft.houses[house.id]) {
      conferenceDraft.houses[house.id] = { selected: false, rooms: {} };
    }
    var state = conferenceDraft.houses[house.id];
    h += '<div style="border:1px solid var(--platform-surface-muted);border-radius:10px;padding:8px;margin-bottom:8px;background:var(--platform-surface)">';
    h += '<label style="display:flex;align-items:center;gap:6px;font-weight:700;color:var(--platform-text);margin-bottom:8px"><input type="checkbox" id="nc_house_'+house.id+'" '+(state.selected ? 'checked' : '')+' onchange="toggleConferenceHouse(\''+house.id+'\', this.checked)" style="width:auto"> '+esc(house.name || 'بيت غير مسمى')+'</label>';
    h += '<div style="padding-right:18px">';
    (house.floors || []).forEach(function(floor) {
      h += '<div style="margin-bottom:6px">';
      h += '<div style="font-size:11px;font-weight:700;color:var(--platform-text-muted);margin-bottom:4px">'+esc(floor.name || 'دور غير مسمى')+'</div>';
      h += '<div style="display:flex;flex-wrap:wrap;gap:6px">';
      (floor.rooms || []).forEach(function(room) {
        var checked = !!state.rooms[room.id];
        h += '<label style="display:flex;align-items:center;gap:4px;font-size:10px;background:'+(checked?'var(--platform-success-soft)':'var(--platform-surface-soft)')+';border:1px solid '+(checked?'var(--platform-success)':'var(--platform-primary-soft)')+';border-radius:6px;padding:3px 6px">';
        h += '<input type="checkbox" '+(checked ? 'checked' : '')+' onchange="toggleConferenceRoom(\''+house.id+'\', \'" + floor.id + "\', \'" + room.id + "\', this.checked)" style="width:auto">';
        h += 'غرفة '+esc(room.number || '')+'';
        h += '</label>';
      });
      h += '</div></div>';
    });
    h += '</div></div>';
  });
  container.innerHTML = h;
}

function toggleConferenceHouse(houseId, checked){
  if (!conferenceDraft || !conferenceDraft.houses[houseId]) return;
  conferenceDraft.houses[houseId].selected = checked;
  var house = getHouseTemplateById(houseId);
  if (house) {
    (house.floors || []).forEach(function(floor) {
      (floor.rooms || []).forEach(function(room) {
        conferenceDraft.houses[houseId].rooms[room.id] = checked;
      });
    });
  }
  renderNewConferenceModal();
}

function toggleConferenceRoom(houseId, floorId, roomId, checked){
  if (!conferenceDraft) return;
  if (!conferenceDraft.houses[houseId]) conferenceDraft.houses[houseId] = { selected: false, rooms: {} };
  conferenceDraft.houses[houseId].rooms[roomId] = checked;
  if (checked) conferenceDraft.houses[houseId].selected = true;
  renderNewConferenceModal();
}

function createNewConference(){
  return openNewConferenceModal('create');
}


function renderImportHouseModal() {
  var container = ge('ih_list_container');
  if (!container) return;
  var templates = appData.houseTemplates || [];
  if (!templates.length) {
    container.innerHTML = '<div style="text-align:center;padding:20px;color:var(--platform-neutral);">لا توجد خرائط بيوت في المكتبة.</div>';
    return;
  }
  if (!importHouseDialog.templateId) {
    var h = '<div style="margin-bottom:8px;color:var(--platform-text-muted);font-size:11px">اختر بيتًا ثم اختر الغرف التي تريد استيرادها فقط.</div>';
    templates.forEach(function(ht) {
      h += '<div class="import-item" onclick="selectImportHouseTemplate(\'' + ht.id + '\')"><span>🏠 ' + esc(ht.name) + '</span><span>' + (ht.description ? ' - ' + esc(ht.description) : '') + '</span></div>';
    });
    container.innerHTML = h;
    return;
  }

  var template = null;
  for (var i = 0; i < templates.length; i++) {
    if (templates[i].id === importHouseDialog.templateId) {
      template = templates[i];
      break;
    }
  }
  if (!template) {
    importHouseDialog.templateId = null;
    renderImportHouseModal();
    return;
  }

  var selectedCount = 0;
  var totalCount = 0;
  var h2 = '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap">';
  h2 += '<button class="btn btn-gray btn-sm" onclick="backToImportHouseList()">← رجوع</button>';
  h2 += '<div style="font-size:11px;color:var(--platform-text-muted);flex:1;min-width:160px">اختر غرفًا محددة من البيت: <b>' + esc(template.name || 'بيت غير مسمى') + '</b></div>';
  h2 += '</div>';
  h2 += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">';
  h2 += '<div style="font-size:10px;color:var(--platform-text-muted)">يمكنك إلغاء أي غرفة لا تريد استيرادها.</div>';
  h2 += '<div class="row" style="gap:6px;flex-wrap:wrap">';
  h2 += '<button class="btn btn-blue btn-sm" onclick="setAllImportRooms(true)">تحديد الكل</button>';
  h2 += '<button class="btn btn-gray btn-sm" onclick="setAllImportRooms(false)">إلغاء الكل</button>';
  h2 += '<button class="btn btn-green btn-sm" onclick="importHouseFromTemplate(\'' + template.id + '\')">استيراد المحدد</button>';
  h2 += '</div></div>';

  (template.floors || []).forEach(function(floor) {
    h2 += '<div style="border:1px solid var(--platform-neutral-soft);border-radius:10px;padding:8px 10px;margin-bottom:10px;background:var(--platform-surface-soft)">';
    h2 += '<div style="font-weight:700;color:var(--platform-text);margin-bottom:6px">'+esc(floor.name || 'دور غير مسمى')+'</div>';
    if (floor.rooms && floor.rooms.length) {
      floor.rooms.forEach(function(room) {
        totalCount++;
        var key = floor.id + '::' + room.id;
        if (importHouseDialog.selectedRooms[key] === undefined) importHouseDialog.selectedRooms[key] = true;
        if (importHouseDialog.selectedRooms[key]) selectedCount++;
        h2 += '<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--platform-neutral-soft);border-radius:8px;margin-bottom:6px;background:' + (importHouseDialog.selectedRooms[key] ? 'var(--platform-success-soft)' : 'var(--platform-surface)') + ';cursor:pointer">';
        h2 += '<input type="checkbox" style="width:auto" ' + (importHouseDialog.selectedRooms[key] ? 'checked' : '') + ' onchange="toggleImportRoom(\'' + template.id + '\', \' ' + floor.id + '::' + room.id + '\', this.checked)">';
        h2 += '<div style="flex:1;min-width:0">';
        h2 += '<div style="font-weight:700">غرفة ' + esc(room.number || '') + '</div>';
        h2 += '<div style="font-size:10px;color:var(--platform-text-muted)">' + (parseInt(room.beds, 10) || 1) + ' أسرة' + (room.closed ? ' • مغلقة' : '') + '</div>';
        h2 += '</div>';
        h2 += '</label>';
      });
    } else {
      h2 += '<div style="color:var(--platform-primary-border);font-size:11px;padding:4px 0">لا توجد غرف في هذا الدور</div>';
    }
    h2 += '</div>';
  });

  h2 += '<div style="font-size:10px;color:var(--platform-text-muted);margin-top:6px">المحدد الآن: ' + selectedCount + ' من ' + totalCount + ' غرفة</div>';
  container.innerHTML = h2;
}

function selectImportHouseTemplate(templateId) {
  importHouseDialog.templateId = templateId;
  importHouseDialog.selectedRooms = {};
  renderImportHouseModal();
}

function backToImportHouseList() {
  importHouseDialog.templateId = null;
  importHouseDialog.selectedRooms = {};
  renderImportHouseModal();
}

function setAllImportRooms(checked) {
  var template = null;
  var templates = appData.houseTemplates || [];
  for (var i = 0; i < templates.length; i++) {
    if (templates[i].id === importHouseDialog.templateId) {
      template = templates[i];
      break;
    }
  }
  if (!template) return;
  (template.floors || []).forEach(function(floor) {
    (floor.rooms || []).forEach(function(room) {
      importHouseDialog.selectedRooms[floor.id + '::' + room.id] = checked;
    });
  });
  renderImportHouseModal();
}

function toggleImportRoom(templateId, roomKey, checked) {
  if (templateId !== importHouseDialog.templateId) return;
  importHouseDialog.selectedRooms[roomKey.trim()] = checked;
  renderImportHouseModal();
}

function closeImportHouseModal() {
  ge('importHouseModal').style.display = 'none';
  importHouseDialog.templateId = null;
  importHouseDialog.selectedRooms = {};
}

function importHouseFromTemplate(templateId) {
  if(!requireLocalOnlyAccommodationMutation())return false;
  var template = null;
  var templates = appData.houseTemplates || [];
  for (var i = 0; i < templates.length; i++) {
    if (templates[i].id === templateId) {
      template = templates[i]; break;
    }
  }
  if (!template) return;
  var selectedRooms = importHouseDialog.selectedRooms || {};
  var newHouse = cloneHouseTemplateToConference(template, { selectedRooms: selectedRooms });
  if (!newHouse.floors.length) {
    alert('اختر غرفة واحدة على الأقل قبل الاستيراد.');
    return;
  }
  var current = getCurrentConference();
  current.houses.push(newHouse);
  if(!save())return false;
  closeImportHouseModal();
  renderAccommodation();
  showToast('✅ تم استيراد الغرف المحددة');
}
// ═══════════════════════════════════════════════════════
// BULK ASSIGN
// ═══════════════════════════════════════════════════════
var bulkSelected = {}; // name -> true/false

function openBulkAssign(){
  bulkSelected = {};
  var current = getCurrentConference();
  var transports = getConferenceTransportVehicles(current);
  // populate transport select
  var sel = ge('bulk_trans');
  sel.innerHTML = '<option value="">— اختر —</option>';
  transports.forEach(function(t){
    var freeSeats = 0;
    (t.seats || []).forEach(function(s) {
      if (!s.name) freeSeats++;
    });
    var opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.icon + ' ' + t.name + ' (' + freeSeats + ' كرسي فارغ)';
    sel.appendChild(opt);
  });
  ge('bulk_guests').innerHTML = '<div style="color:var(--platform-primary-border);text-align:center;padding:14px;font-size:11px">اختر وسيلة المواصلات أولاً</div>';
  ge('bulk_info').textContent = '';
  ge('bulk_count').textContent = '';
  ge('bulkModal').style.display = 'flex';
}
function closeBulk(){ ge('bulkModal').style.display = 'none'; }

function renderBulkGuests(){
  var current = getCurrentConference();
  var transports = getConferenceTransportVehicles(current);
  var tid = ge('bulk_trans').value;
  if(!tid){ ge('bulk_guests').innerHTML = ''; return; }
  var t = null;
  for (var i = 0; i < transports.length; i++) {
    if (transports[i].id === tid) { t = transports[i]; break; }
  }
  if(!t) return;

  var freeSeats = 0;
  (t.seats || []).forEach(function(s) {
    if (!s.name) freeSeats++;
  });

  var guests = unassigned(''); // all unassigned across all transports
  ge('bulk_info').textContent = 'كراسي فارغة: ' + freeSeats + ' | أفراد لم يُوزَّعوا: ' + guests.length;

  if(!guests.length){
    ge('bulk_guests').innerHTML = '<div style="color:var(--platform-success);text-align:center;padding:14px;font-size:11px">✅ كل الأفراد تم توزيعهم على المواصلات</div>';
    return;
  }
  // group by room
  var byRoom = {};
  guests.forEach(function(g){
    if(!byRoom[g.room]) byRoom[g.room] = [];
    byRoom[g.room].push(g);
  });
  var h = '';
  Object.keys(byRoom).sort().forEach(function(roomNum){
    h += '<div style="font-size:10px;font-weight:700;color:var(--platform-text);margin:6px 0 3px;padding:3px 5px;background:var(--platform-primary-soft);border-radius:5px">🏨 غرفة ' + esc(roomNum) + '</div>';
    byRoom[roomNum].forEach(function(g){
      var checked = bulkSelected[g.participationId] !== false; // default selected
      if(bulkSelected[g.participationId] === undefined) bulkSelected[g.participationId] = true;
      h += '<label style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;margin-bottom:2px;background:'+(checked?'var(--platform-success-soft)':'var(--platform-surface-soft)')+';border:1px solid '+(checked?'var(--platform-success)':'var(--platform-border)')+'" id="blbl_'+esc(g.participationId)+'">';
      h += '<input type="checkbox" '+(checked?'checked':'')+' style="width:auto" onchange="toggleBulk(\''+esc(g.participationId)+'\',this.checked)">';
      h += '<span style="font-size:12px;font-weight:'+(checked?'700':'400')+'">'+(g.guardian?'🧒':'👤')+' '+esc(g.name)+'</span>';
      if(g.guardian) h += '<span style="font-size:9px;color:var(--platform-warning-strong)">مع '+esc(g.guardian)+'</span>';
      h += '</label>';
    });
  });
  ge('bulk_guests').innerHTML = h;
  updateBulkCount();
}

function toggleBulk(participationId, val){
  bulkSelected[participationId] = val;
  updateBulkCount();
}
function bulkSelectAll(val){
  Object.keys(bulkSelected).forEach(function(k){ bulkSelected[k] = val; });
  // re-render list preserving structure
  renderBulkGuests();
  // restore selection state
  Object.keys(bulkSelected).forEach(function(k){ bulkSelected[k] = val; });
  ge('bulk_guests').querySelectorAll('input[type="checkbox"]').forEach(function(cb){ cb.checked = val; });
  ge('bulk_guests').querySelectorAll('label').forEach(function(lbl){
    lbl.style.background = val ? '#D5F5E3' : '#F8F9FA';
    lbl.style.border = '1px solid ' + (val ? '#27AE60' : 'var(--platform-border)');
    var sp = lbl.querySelector('span');
    if(sp) sp.style.fontWeight = val ? '700' : '400';
  });
  updateBulkCount();
}
function updateBulkCount(){
  var n = Object.keys(bulkSelected).filter(function(k){ return bulkSelected[k]; }).length;
  ge('bulk_count').textContent = n + ' محدد';
}

function doBulkAssign(){
  var current = getCurrentConference();
  var transports = getConferenceTransportVehicles(current);
  var tid = ge('bulk_trans').value;
  if(!tid){ alert('اختر وسيلة مواصلات'); return; }
  var t = null;
  for (var i = 0; i < transports.length; i++) {
    if (transports[i].id === tid) { t = transports[i]; break; }
  }
  if(!t) return;
  var allUnassigned = unassigned('');
  var toAssign = [];
  for (var i = 0; i < allUnassigned.length; i++) {
    if (bulkSelected[allUnassigned[i].participationId]) {
      toAssign.push(allUnassigned[i]);
    }
  }
  if(!toAssign.length){ alert('لم تحدد أي أسماء'); return; }
  var freeSeats = []; (t.seats || []).forEach(function(s) { if (!s.name) freeSeats.push(s); });
  if(freeSeats.length < toAssign.length){
    if(!window.confirm('الكراسي الفارغة ('+freeSeats.length+') أقل من المحدد ('+toAssign.length+'). سيُسكَّن أول '+freeSeats.length+' فقط. تأكيد؟')) return;
    toAssign = toAssign.slice(0, freeSeats.length);
  }
  if(!isCanonicalTransportConference(current))return false;
  var state=window.CanonicalConferenceTransport.getState(current.id);
  if(!state||!state.canManage){showToast('ليست لديك صلاحية إدارة المواصلات','error');return false;}
  var conferenceId=String(current.id);
  toAssign.reduce(function(sequence,guest,index){
    return sequence.then(function(){
      return window.CanonicalConferenceTransport.setAssignment(conferenceId,{participationId:guest.participationId,vehicleId:t.id,mode:'independent',riderKind:guest.guardianParticipationId?'child':'adult',seatNumber:freeSeats[index].seat,expectedRevision:null});
    });
  },Promise.resolve()).then(function(){
    var active=getCurrentConference();if(!active||String(active.id)!==conferenceId)return;
    closeBulk();if(currentTab===1)renderTransports();showToast('⚡ تم توزيع '+toAssign.length+' شخص','info');
  },function(){showToast('تعذر إكمال التوزيع الجماعي','error');});
  return false;
}

// ═══════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════
//__S__
//__E__
function recordStartupStage(stage,status,errorCode){
  if(window.StartupAccessGate&&typeof window.StartupAccessGate.recordStage==='function'){
    window.StartupAccessGate.recordStage(stage,status,errorCode);
  }
}
function requireStartupResult(stage,result){
  if(result&&result.ok===false){
    recordStartupStage(stage,'failed',result.status||'STARTUP_STAGE_FAILED');
    var error=new Error(String(stage||'STARTUP_STAGE').toUpperCase()+'_FAILED');
    error.startupStage=stage;
    throw error;
  }
  return result;
}
function completeApplicationStartup(){
  if(!window.applicationStorageReadyPromise){
    recordStartupStage('storage','started');
    window.applicationStorageReadyPromise=Promise.resolve(initializeApplicationStorage()).then(function(){
      syncCurrentConferenceRefs();
      recordStartupStage('storage','completed');
      return true;
    }).catch(function(error){
      recordStartupStage('storage','failed',error&&error.message||'STORAGE_FAILED');
      throw error;
    });
  }
  return window.applicationStorageReadyPromise;
}
function restoreAuthorizedApplicationView(){
  recordStartupStage('view_restore','started');
  var platformRoute=getPlatformShellPathname();
  var conferenceRoute=getCanonicalConferenceRoute();
  if(platformRoute==='/'){
    setApplicationMode('startup');
    showPlatformModules({preservePathname:true});
    recordStartupStage('view_restore','completed','PLATFORM_HOME_ROUTE');
    return true;
  }
      if(platformRoute&&/^\/(?:warehouse|reservations|platform-administration)(?:\/|$)/.test(platformRoute)){
        setApplicationMode('startup');
        if(window.PlatformIntegration&&typeof window.PlatformIntegration.reconcileRoute==='function')window.PlatformIntegration.reconcileRoute();
        recordStartupStage('view_restore','completed','PLATFORM_MODULE_ROUTE');
        return true;
      }
  var authorization=window.ConferenceActivationAuthorization;
  var current=getCurrentConference();
  if(conferenceRoute&&conferenceRoute.kind==='home'){
    openStartupScreen({clearCurrentConference:false,persistView:false});
    recordStartupStage('view_restore','completed','CONFERENCE_HOME_ROUTE');
    return true;
  }
  var activationDecision=currentConferenceRuntimeActivationDecision;
  if(!current||!authorization||!activationDecision||
    activationDecision.ok!==true||activationDecision.active!==true||
    String(activationDecision.conferenceId||'')!==String(current.id||'')){
    appData.currentConferenceId=null;
    if(conferenceRoute){
      replacePlatformShellPathname('/conference');
      openStartupScreen({clearCurrentConference:false,persistView:false});
    }else showSelectConferenceModal();
    recordStartupStage('view_restore','completed','NO_AUTHORIZED_CONFERENCE');
    return true;
  }
  syncCurrentConferenceRefs();
  if(!getCurrentConference()){
    showSelectConferenceModal();
  }else if(conferenceRoute&&conferenceRoute.kind==='application'){
    setApplicationMode('application');
    restoreLastApplicationTab({tabId:conferenceRoute.tabId});
  }else{
    replacePlatformShellPathname('/conference');
    openStartupScreen({clearCurrentConference:false,persistView:false});
  }
  var body=ge('applicationBody'),startup=ge('startupScreen');
  if(!(body&&body.style.display!=='none'||startup&&startup.style.display!=='none')){
    recordStartupStage('view_restore','failed','APPLICATION_VIEW_NOT_VISIBLE');
    throw new Error('APPLICATION_VIEW_NOT_VISIBLE');
  }
  recordStartupStage('view_restore','completed');
  return true;
}
function completeAuthorizedApplicationStartup(){
  recordStartupStage('auth','passed');
  recordStartupStage('account','passed');
  recordStartupStage('device','passed');
  return Promise.resolve(completeApplicationStartup()).then(function(){
    return initializePlatformAdministrationContext();
  }).then(function(){
    recordStartupStage('discovery','started');
    var discovery=window.StartupConferenceDiscovery&&typeof window.StartupConferenceDiscovery.refresh==='function'
      ?window.StartupConferenceDiscovery.refresh():Promise.resolve({ok:true,status:'unavailable'});
    return Promise.resolve(discovery).then(function(result){
      requireStartupResult('discovery',result);
      recordStartupStage('discovery','completed');
      // Discovery updates its store asynchronously; render the authorized list now.
      showStartupConferenceList();
      var authorization=window.ConferenceActivationAuthorization;
      var candidate=String(window.applicationPersistedConferenceCandidate||'').trim();
      if(!candidate||!authorization){
        appData.currentConferenceId=null;
        currentConferenceRuntimeActivationDecision=null;
        return result;
      }
      var discovered=result&&result.data&&Array.isArray(result.data.conferences)
        ?result.data.conferences:[];
      var canonicalRecord=discovered.find(function(item){
        return item&&String(item.id||'')===candidate;
      });
      // A persisted selection is not authority. Reopen only a discovered canonical ID.
      if(!canonicalRecord){
        appData.currentConferenceId=null;
        currentConferenceRuntimeActivationDecision=null;
        persistConferenceSelectionPreference(null);
        return result;
      }
      var opener=window.DiscoveredConferenceOpenService;
      if(!opener||typeof opener.open!=='function'){
        appData.currentConferenceId=null;
        currentConferenceRuntimeActivationDecision=null;
        return result;
      }
      return opener.open(candidate,{enterApplication:false}).then(function(openResult){
        if(!openResult||openResult.ok!==true){
          appData.currentConferenceId=null;
          currentConferenceRuntimeActivationDecision=null;
        }
        return result;
      });
    }).catch(function(error){
      if(!(error&&error.startupStage)){
        recordStartupStage('discovery','failed',
          error&&error.message||'DISCOVERY_FAILED');
      }
      throw error;
    });
  }).then(function(){
    return restoreAuthorizedApplicationView();
  });
}
window.applicationStorageReadyPromise=null;
(function startIntegratedPlatform(){
  if(window.StartupAccessGate&&typeof window.StartupAccessGate.run==='function'){
    window.StartupAccessGate.run({
      completeApplicationStartup:completeAuthorizedApplicationStartup
    });
  }else{
    throw new Error('STARTUP_ACCESS_GATE_REQUIRED');
  }
})();