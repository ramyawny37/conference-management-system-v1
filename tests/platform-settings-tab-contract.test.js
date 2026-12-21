const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const script=fs.readFileSync('script.js','utf8');
const css=fs.readFileSync('style.css','utf8');
function fn(name){
  const start=script.indexOf('function '+name+'(');
  assert.ok(start>=0,name);
  const next=script.indexOf('\nfunction ',start+10);
  return script.slice(start,next);
}
const settings=fn('renderSettings')+fn('renderSettingsContent')+fn('renderPeopleDatabaseSection')+fn('renderTrashSection')+fn('renderConferenceBrandingSettings')+fn('renderActivityLogSection');

test('settings tab keeps every control and handler',()=>{
  ['editCurrentConference','createNewConference','saveTemplate','exportJsonFile','loadFromFile','downloadFullApplicationBackup','inspectFullApplicationBackup','completeCurrentConference','deleteCurrentConference','returnToStartupScreen','ConferenceTemplateHousesEditor.open','applyTemplate','moveTemplateToTrash','restoreTrashItem','clearActivityLog','toggleActivityLogSection','toggleConferenceBrandingSection','openPersonDialog','deletePersonFromDatabase','openPeopleExcelImport'].forEach(h=>assert.ok(settings.includes(h),h));
  ['conf_select','settingsConferenceBundleInput','fullBackupPreflightInput','branding_card_theme','branding_banner_file','branding_service_logo_file','branding_primary_color','branding_secondary_color','branding_text_color','branding_font_family','branding_auto_colors','branding_card_preview','activityLogSearch','activityLogSectionFilter','activityLogList'].forEach(i=>assert.ok(settings.includes(i),i));
  ['إعدادات الحدث','عدد المؤتمرات','عدد الأشخاص','عدد القوالب','عمليات حساسة','نسخة البرنامج الكاملة','الحضور اليومي','سلة المحذوفات فارغة'].forEach(t=>assert.ok(settings.includes(t),t));
});

test('settings tab has no hard-coded colours in markup or settings css',()=>{
  const body=fn('renderSettingsContent')+fn('renderTrashSection');
  assert.doesNotMatch(body,/style="[^"]*#[0-9a-fA-F]{3,6}/);
  const layer=css.split('\n').filter(l=>/(^|[ ,}])(\.settings-|#tab6|\.sync-settings-)/.test(l)&&!/reservations/.test(l)).join('\n');
  assert.doesNotMatch(layer,/#[0-9a-fA-F]{3,6}\b/);
});

test('settings re-render keeps the tab height and scroll position',()=>{
  const body=fn('renderSettings');
  assert.match(body,/offsetHeight/);
  assert.match(body,/style\.minHeight/);
  assert.match(body,/scrollTo\(0,scrollTop\)/);
  assert.match(body,/renderSettingsContent\(\)/);
});

test('people tab keeps every action and uses one button hierarchy',()=>{
  const body=fn('renderPeopleDatabaseSection');
  ['openPeopleExcelImport','openPersonDialog','setCanonicalParticipantStatus','deletePersonFromDatabase','retryCanonicalConferencePeople','settings-people-search','filterConferencePeopleList'].forEach(h=>assert.ok(body.includes(h)||script.includes(h),h));
  assert.doesNotMatch(body,/btn-purple|btn-soft-danger|style="/);
  assert.match(body,/btn btn-red btn-sm" onclick="deletePersonFromDatabase/);
  assert.doesNotMatch(css,/var\(--platform-[a-z0-9-]+,var\(/);
  assert.equal((css.match(/^#tab6 \.settings-people-search\{/gm)||[]).length,1);
});

test('people tab renders PeopleDesk cards with KPIs, filter chips and keeps search',()=>{
  const body=fn('renderPeopleDatabaseSection');
  ['people-kpis','people-chips','people-card','people-menu','people-avatar','data-people-tags','setConferencePeopleFilter','getConferencePeopleHousingMap'].forEach(t=>assert.ok(body.includes(t)||script.includes(t),t));
  ['الكل','نشط','معتذر','غير مسكّنين','أطفال'].forEach(t=>assert.ok(script.includes("'"+t+"'"),t));['إجمالي المشاركين','مسكّنون','بدون سكن'].forEach(t=>assert.ok(body.includes(t),t));
  assert.match(fn('applyConferencePeopleFilters'),/details\.textContent\.toLocaleLowerCase\(\)\.includes\(normalized\)/);
  assert.match(css,/^#tab6 \.settings-people-list\{display:grid;grid-template-columns:repeat\(3/m);
  assert.doesNotMatch(body,/style="/);
});

test('people tab never calls people unhoused before accommodation state is loaded',()=>{
  const body=fn('renderPeopleDatabaseSection');
  assert.match(body,/housingKnown/);
  assert.match(body,/ensureConferencePeopleHousing\(current\.id\)/);
  assert.match(fn('getConferencePeopleHousingMap'),/if\(!state\)return null/);
});
