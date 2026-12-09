'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');

const read=file=>fs.readFileSync(file,'utf8');
const index=read('index.html');
const worker=read('service-worker.js');
const tokens=read('shared-design-tokens.css');
const style=read('style.css');
const shell=read('canonical-platform-shell.css');
const script=read('script.js');
const guide=read('docs/platform-design-system.md');

test('design layers have one documented runtime owner and deterministic cache graph',()=>{
  const assets=[
    'shared-design-tokens.css?rev=platform-soft-controls-v5',
    'style.css?rev=accommodation-approved-design-v12',
    'canonical-platform-shell.css?rev=platform-design-cutover-canonical-v2'
  ];
  for(const asset of assets){
    assert.equal(index.split(asset).length-1,1,asset+' must load once');
    assert.equal(worker.split('./'+asset).length-1,1,asset+' must be precached once');
  }
  assert.ok(index.indexOf(assets[0])<index.indexOf(assets[1]));
  assert.ok(index.indexOf(assets[1])<index.indexOf(assets[2]));
  assert.match(guide,/Foundations[\s\S]*Shared components[\s\S]*Platform shell[\s\S]*Page patterns[\s\S]*Module-specific UI/i);
  assert.equal((shell.match(/^\.canonical-platform-shell\{/gm)||[]).length,1);
});

test('foundations centrally own shared controls and semantic states',()=>{
  for(const contract of [/\.card\{/,/\.btn\{/,/input,select,textarea\{/,/\.ui-state\{/,/\.btn:focus-visible/,/\.btn:disabled/])assert.match(tokens,contract);
  assert.doesNotMatch(style,/^\.card\{/m);
  assert.doesNotMatch(style,/^\.btn\{/m);
  assert.doesNotMatch(style,/^input,select,textarea\{/m);
  assert.match(tokens,/@media\(max-width:600px\)/);
  assert.match(tokens,/direction:rtl/);
});

test('Conference cards expose hierarchy, busy state and keyboard activation',()=>{
  const start=script.indexOf('function renderStartupConferenceCards(');
  const end=script.indexOf('\nvar startupDiscoveredOpenBusy',start);
  const renderer=script.slice(start,end);
  assert.match(renderer,/aria-busy="true"/);
  assert.match(renderer,/role="button" tabindex="0"/);
  assert.match(renderer,/event\.key===\\'Enter\\'/);
  assert.match(style,/\.conference-workspace-heading\{/);
  assert.match(style,/\.startup-conference-card:focus-visible/);
  assert.match(style,/@media\(max-width:600px\)[\s\S]*startup-conference/);
});

test('canonical accommodation composes shared states with scoped responsive patterns',()=>{
  const start=script.indexOf('function renderCanonicalAccommodation(');
  const end=script.indexOf('\nfunction deactivateAccommodationRoom',start);
  const renderer=script.slice(start,end);
  for(const marker of ['accommodation-toolbar','accommodation-canonical-summary','accommodation-room-actions','accommodation-compact-occupants','ui-state--loading','ui-state--error','ui-state--denied'])assert.match(renderer,new RegExp(marker));
  assert.ok(renderer.indexOf('accommodation-toolbar-search')<renderer.indexOf("h+='</section>'"));
  assert.ok(renderer.indexOf("renderAccommodationQuickFilters('canonical-accommodation-filter-strip')")<renderer.indexOf("h+='</section>'"));
  assert.doesNotMatch(renderer,/style="/);
  assert.match(renderer,/getConferenceOperationalDay\(getCurrentConference\(\)\)/);
  assert.match(renderer,/getCanonicalAccommodationOccupanciesOnDay\(room,operationalDay\)/);
  assert.match(renderer,/room\.isClosed\?'مغلقة'/);
  assert.match(renderer,/setCanonicalAccommodationRoomClosed/);
  assert.match(style,/#tab0 \.accommodation-toolbar\{/);
  assert.match(style,/\.accommodation-dashboard \.accommodation-room-card\.room-status-closed\{--room-status-color:/);
  for(const breakpoint of ['900','600','420'])assert.match(style,new RegExp('@media\\(max-width:'+breakpoint+'px\\)'));
});

test('Reservations and Warehouse keep module-specific layout ownership',()=>{
  assert.match(index,/modules\/reservations\/reservations-module\.css\?rev=/);
  assert.match(style,/\.warehouse-app\{/);
  assert.match(guide,/Reservations layout[\s\S]*Reservations module stylesheet/);
  assert.match(guide,/Warehouse layout[\s\S]*Warehouse-scoped section/);
});

test('canonical room command center fits the approved compact shared-pattern blueprint',()=>{
  assert.match(index,/room-command-center ui-operational-dialog/);
  assert.match(index,/room-command-summary ui-summary-strip/);
  assert.match(tokens,/\.ui-operational-dialog\{/);
  assert.match(tokens,/\.ui-summary-strip\{/);
  assert.match(style,/#roomModal\.canonical-room-readonly \.room-command-center\{display:flex;width:min\(780px,calc\(100vw - 32px\)\);max-width:780px;font-size:12px;height:auto;max-height:calc\(100dvh - 32px\);/);
  const row=style.match(/#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)\{([^}]*)\}/);
  const head=style.match(/#roomModal\.canonical-room-readonly \.canonical-room-person-head\{([^}]*)\}/);
  const actions=style.match(/#roomModal\.canonical-room-readonly \.canonical-room-person-head>\.canonical-room-guest-actions\{([^}]*)\}/);
  const stay=style.match(/#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)>\.canonical-room-stay-fields\{([^}]*)\}/);
  const icons=tokens.match(/\.ui-icon-button\{([^}]*)\}/);
  assert.ok(row&&head&&actions&&stay&&icons,'canonical room card, identity head, stay fields and shared icon control must remain present');
  assert.match(row[1],/display:grid;grid-template-columns:minmax\(0,1fr\);grid-template-areas:"identity" "stay" "replace" "status"/);
  assert.match(head[1],/grid-template-columns:auto minmax\(0,1fr\) auto auto;grid-template-areas:"avatar person chip actions"/);
  assert.match(actions[1],/gap:6px/);
  assert.match(stay[1],/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(icons[1],/width:var\(--platform-control-height\)/);
});

test('canonical room command center keeps one desktop owner and one mobile full-screen override',()=>{
  assert.equal([...style.matchAll(/#roomModal\.canonical-room-readonly \.room-command-center\{/g)].length,3,'one base owner plus bounded tablet and mobile overrides only');
  assert.match(style,/@media\(max-width:600px\)\{[\s\S]*?#roomModal\.canonical-room-readonly \.room-command-center\{width:100%;max-width:none;height:100dvh;max-height:100dvh;/);
  const identityOwner=style.match(/#roomModal\.canonical-room-readonly \.canonical-room-person-head\{([^}]*)\}/);
  const stayOwner=style.match(/#roomModal\.canonical-room-readonly \.guest-person-row\.canonical-room-guest:not\(\.canonical-room-child\)>\.canonical-room-stay-fields\{([^}]*)\}/);
  assert.ok(identityOwner&&stayOwner,'identity and stay owners must remain canonical');
  assert.match(identityOwner[1],/display:grid/);
  assert.match(identityOwner[1],/grid-template-columns:auto minmax\(0,1fr\) auto auto/);
  assert.match(identityOwner[1],/grid-template-areas:"avatar person chip actions"/);
  assert.match(stayOwner[1],/display:grid/);
  assert.match(stayOwner[1],/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
});

test('canonical room filter uses a modal-level popover that cannot be clipped by the scrolling body',()=>{
  assert.match(style,/#roomModal\.canonical-room-readonly \.canonical-room-filter-anchor\{position:relative;display:inline-flex/);
  assert.match(style,/#roomModal\.canonical-room-readonly \.canonical-room-candidate-filters\{display:none;position:fixed;z-index:10020/);
  assert.doesNotMatch(style,/\.canonical-room-candidate-filters\{[^}]*top:54px/);
  assert.match(script,/filterAnchor\.appendChild\(filterPeopleButton\);roomKeyAction\.appendChild\(filterAnchor\);ge\('roomModal'\)\.appendChild\(candidateFilters\)/);
  assert.doesNotMatch(script,/filterAnchor\.appendChild\(candidateFilters\)/);
});

test('canonical room modal has no superseded legacy layout owner',()=>{
  assert.doesNotMatch(style,/#roomModal \.room-editor-modal\{/);
  assert.doesNotMatch(style,/#roomModal \.guest-person-row\{/);
  assert.doesNotMatch(style,/#roomModal \.room-modal-footer\{/);
});

test('canonical room action spacing has one scoped desktop owner',()=>{
  assert.equal([...style.matchAll(/#roomModal\.canonical-room-readonly \.canonical-room-person-head>\.canonical-room-guest-actions\{/g)].length,1,'person actions must have one canonical desktop owner');
  const actionOwner=style.match(/#roomModal\.canonical-room-readonly \.canonical-room-person-head>\.canonical-room-guest-actions\{([^}]*)\}/);
  assert.ok(actionOwner,'person actions owner must remain present');
  assert.match(actionOwner[1],/(?:^|;)gap:6px(?:;|$)/);
});

test('canonical room settings and summary preserve approved compact geometry',()=>{
  assert.match(style,/#roomModal\.canonical-room-readonly \.room-modal-header\{min-height:56px;/);
  assert.match(style,/#roomModal\.canonical-room-readonly \.room-command-summary>div\{display:flex;min-height:50px;flex-direction:column;align-items:flex-start;justify-content:center;padding:6px 10px/);
  assert.match(style,/#roomModal\.canonical-room-readonly \.room-settings-panel\[open\] \.room-information-grid\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
});

test('room editor keeps one canonical closed-state control and no legacy flex label geometry',()=>{
  assert.equal([...index.matchAll(/class="room-closed-state"/g)].length,1);
  assert.match(style,/#roomModal\.canonical-room-readonly \.room-information-grid>\.room-closed-state\{[^}]*display:flex;[^}]*min-height:40px/);
  assert.match(style,/#roomModal\.canonical-room-readonly \.room-information-grid>\.room-closed-state>input\{[^}]*width:18px;[^}]*height:18px/);
  assert.doesNotMatch(style,/\.guest-slot-label\{flex-basis:64px\}/);
});