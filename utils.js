// ═══════════════════════════════════════════════════════
// GENERAL UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function uid() { return uuid(); }

function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function ge(id) { return document.getElementById(id); }

var toastHideTimer=null;
var TOAST_TONES={success:'var(--platform-success)',error:'var(--platform-danger-strong)',warning:'var(--platform-warning)',info:'var(--platform-primary-dark)',neutral:'var(--platform-neutral)'};
var TOAST_LEGACY_TONES={'#27AE60':'success','#E74C3C':'error','#C0392B':'error','#E67E22':'warning'};
function showToast(msg, tone) {
  var t = ge('toast'), key = TOAST_TONES[tone] ? tone : (TOAST_LEGACY_TONES[String(tone || '').toUpperCase()] || (tone ? '' : 'success')), failed = key === 'error';
  if (toastHideTimer) { clearTimeout(toastHideTimer); toastHideTimer = null; }
  t.textContent = msg; t.style.background = key ? TOAST_TONES[key] : tone; t.style.display = 'block';
  t.setAttribute('role', failed ? 'alert' : 'status');
  t.onclick = function() { t.style.display = 'none'; if (toastHideTimer) { clearTimeout(toastHideTimer); toastHideTimer = null; } };
  toastHideTimer = setTimeout(function() { t.style.display = 'none'; toastHideTimer = null; }, failed ? 9000 : 2500);
}

function gn(g) {
  if (typeof g === 'string') return g;
  if (g && g.personId && typeof getPersonById === 'function') {
    var person = getPersonById(g.personId);
    if (person && person.fullName) return person.fullName;
  }
  return (g && g.name) || '';
}

function gl(g, day) {
  if (typeof g === 'string') return false;
  if (!g.leftDay) return false;
  if (day === undefined) return true;
  return g.leftDay <= day;
}

function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

function dayOptions(days, selected) { var h = '<option value="">—</option>'; for (var i = 1; i <= days; i++)h += '<option value="' + i + '" ' + (selected == i ? 'selected' : '') + '>يوم ' + i + '</option>'; return h; }

var xlsxLibraryLoading=null;
function loadXlsxLibrary(){
  if(typeof XLSX!=='undefined'&&XLSX.utils)return Promise.resolve(XLSX);
  if(xlsxLibraryLoading)return xlsxLibraryLoading;
  xlsxLibraryLoading=new Promise(function(resolve,reject){
    var tag=document.createElement('script');
    tag.src='libs/xlsx.full.min.js';
    tag.onload=function(){if(typeof XLSX!=='undefined'&&XLSX.utils)resolve(XLSX);else{xlsxLibraryLoading=null;reject(new Error('XLSX_UNAVAILABLE'));}};
    tag.onerror=function(){xlsxLibraryLoading=null;reject(new Error('XLSX_LOAD_FAILED'));};
    document.head.appendChild(tag);
  });
  return xlsxLibraryLoading;
}
