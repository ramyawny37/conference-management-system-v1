"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),test=require("node:test"),vm=require("node:vm");
const sql=fs.readFileSync("supabase/migrations/20261020113924_canonical_central_conference_houses.sql","utf8");
const edge=fs.readFileSync("supabase/functions/platform-device-operation/index.ts","utf8");
const ui=fs.readFileSync("script.js","utf8");
const css=fs.readFileSync("style.css","utf8");
test("one permanent hierarchy and conference assignment own separate state",()=>{
 assert.match(sql,/alter table public\.conference_accommodation_houses drop column conference_id/);
 assert.match(sql,/create table public\.conference_house_assignments/);
 assert.match(sql,/unique\(conference_id,house_id\)/);
 assert.match(sql,/HOUSE_ASSIGNMENT_HAS_OCCUPANCIES/);
 assert.match(sql,/HOUSE_CONFERENCE_PERIOD_OVERLAP/);
 assert.doesNotMatch(sql,/create table public\.conference_houses/);
});
test("directory and assignment are protected, audited, revisioned and idempotent",()=>{
 for(const operation of ["list_conference_houses","mutate_conference_house_directory","assign_conference_house"])assert.ok(edge.includes("'"+operation+"'"),operation);
 for(const permission of ["conference.houses.view","conference.houses.manage","conference.accommodation.manage"])assert.ok(sql.includes(permission),permission);
 assert.match(sql,/operation_id=p_operation_id/);
 assert.match(sql,/HOUSE_REVISION_CONFLICT/);
 assert.match(sql,/insert into platform\.audit_events/);
 assert.match(sql,/APPROVED_DEVICE_SESSION_REQUIRED/);
});
test("runtime selects central houses and no longer exposes conference structure creation",()=>{
 assert.match(ui,/إضافة بيت وغرف للمؤتمر/);
 assert.match(ui,/CanonicalConferenceHouses\.assign/);
 assert.doesNotMatch(edge,/['"]create_accommodation_house['"]/);
 assert.doesNotMatch(edge,/['"]create_accommodation_room['"]/);
});
test("central client confirms server writes and refreshes without local fallback",async()=>{
 const source=fs.readFileSync("js/platform-integration.js","utf8");
 assert.match(source,/invokeProtected\('conference','mutate_conference_house_directory'/);
 assert.match(source,/invokeProtected\('conference','assign_conference_house'/);
 assert.match(source,/registerOperationalSyncTask\('conference_houses',15000/);
 assert.doesNotMatch(source,/conferenceHouseDirectory\s*=\s*global\.appData/);
});

test("house permission catalog is canonical and owner authorization is not bypassed",()=>{
 const catalog=sql.match(/insert into platform\.permissions\([\s\S]*?on conflict\(code\) do update[\s\S]*?sensitive_mutation=excluded\.sensitive_mutation;/i)?.[0]||"";
 assert.match(catalog,/\('conference\.houses\.view','conference','[^']+',false,'active','module',null,false\)/);
 assert.match(catalog,/\('conference\.houses\.manage','conference','[^']+',false,'active','module',null,true\)/);
 assert.match(sql,/require_effective_module_permission\(p_device,'conference',p_permission,null,null\)/);
 assert.match(sql,/validated_phase1c_device_authorization\(actor,p_device\)/);
 assert.doesNotMatch(sql,/grant\s+all\s+on\s+platform\.permissions\s+to\s+(?:anon|authenticated)/i);
});

test("house refresh reuses mutation hydration and redraws only the visible houses view",()=>{
 assert.match(ui,/function refreshCanonicalHouseDirectory\(message\)\{if\(currentTab===6&&settingsTab==='houses'\)renderSettings\(\)/);
 assert.match(fs.readFileSync('js/platform-integration.js','utf8'),/function refreshConferenceHouseDirectory\(\)\{return hydrateConferenceHouseDirectory\(\)[\s\S]*?function mutateConferenceHouseDirectory\(operation,payload,options\)\{[\s\S]*?call\.then\(refreshConferenceHouseDirectory\)/);
 assert.doesNotMatch(ui,/function refreshCanonicalHouseDirectory\(message\)\{return window\.CanonicalConferenceHouses\.hydrate\(/);
 assert.match(ui,/addEventListener\('conference-house-directory-change',[\s\S]*?if\(currentTab===6&&settingsTab==='houses'\)renderSettings\(\)/);
});

test('house deletion uses only the canonical writer and requires empty house and revision',()=>{
 const ui=fs.readFileSync('script.js','utf8');
 const migration=fs.readFileSync('supabase/migrations/20261117010000_canonical_central_house_safe_deletion.sql','utf8');
 assert.match(ui,/function deleteCanonicalHouse\(id\)/);
 assert.match(ui,/CanonicalConferenceHouses\.mutate\('delete_house',\{houseId:id,expectedRevision:house\.revision\}\)/);
 assert.match(ui,/if\(\(house\.floors\|\|\[\]\)\.length\)/);
 assert.match(migration,/p_operation='delete_house'/);
 assert.match(migration,/HOUSE_HAS_ASSIGNMENTS/);
 assert.match(migration,/HOUSE_NOT_EMPTY/);
 assert.match(migration,/HOUSE_REVISION_CONFLICT/);
 assert.match(migration,/delete from public\.conference_accommodation_houses where id=entity_id/);
});

test('inactive houses offer canonical reactivation rather than repeated deactivation',()=>{
 const ui=fs.readFileSync('script.js','utf8');
 assert.match(ui,/selected\.isActive\?'deactivateCanonicalHouse':'reactivateCanonicalHouse'/);
 assert.match(ui,/function reactivateCanonicalHouse\(id\)/);
 assert.match(ui,/CanonicalConferenceHouses\.mutate\('update_house',\{/);
 assert.match(ui,/isActive:true/);
});

test('central house directory is the only house renderer and action menus are not clipped',()=>{
 assert.doesNotMatch(ui,/function renderHouseTemplateDetails\(/);
 assert.doesNotMatch(ui,/house-templates-heading-stats[^>]*style=/);
 assert.match(css,/\.house-floor-accordion\{position:relative;overflow:visible;/);
 assert.match(css,/\.house-template-details-header\{display:flex;min-width:0;align-items:flex-start;/);
});
