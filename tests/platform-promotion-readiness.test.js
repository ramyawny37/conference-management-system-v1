'use strict';
const assert=require('node:assert/strict');
const childProcess=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const test=require('node:test');
const vm=require('node:vm');
const readiness=require('../tools/release-preflight/verify-promotion-readiness.cjs');
const manifest=require('../tools/production-release/controlled-production-manifest.json');
const incrementalPackage=require('../tools/production-release/controlled-production-incremental-3.6.4.json');
const root=path.resolve(__dirname,'..');
const git=(args,options={})=>childProcess.execFileSync('git',args,{cwd:root,encoding:'utf8',...options}).trim();
function candidateCommit(base,replacements={}){
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'promotion-readiness-')),indexFile=path.join(temporary,'index'),env={...process.env,GIT_INDEX_FILE:indexFile,GIT_AUTHOR_NAME:'Promotion Readiness Test',GIT_AUTHOR_EMAIL:'promotion-readiness@example.invalid',GIT_COMMITTER_NAME:'Promotion Readiness Test',GIT_COMMITTER_EMAIL:'promotion-readiness@example.invalid'};
  try{
    git(['read-tree',base],{env});
    for(const [file,transform] of Object.entries(replacements)){
      const source=childProcess.execFileSync('git',['show',`${base}:${file}`],{cwd:root,encoding:'utf8'});
      const object=git(['hash-object','-w','--stdin'],{input:transform(source)});
      git(['update-index','--add','--cacheinfo','100644',object,file],{env});
    }
    const tree=git(['write-tree'],{env});
    return git(['commit-tree',tree,'-p',base],{input:'test: promotion marker guard fixture\n',env});
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}
const releaseBase=()=>candidateCommit(git(['rev-parse','HEAD']),{
  'tools/production-release/controlled-production-manifest.json':()=>fs.readFileSync(path.join(root,'tools/production-release/controlled-production-manifest.json'),'utf8'),
  'supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20260920221928_canonical_platform_device_authority_reconciliation.sql':()=>fs.readFileSync(path.join(root,'supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20260920221928_canonical_platform_device_authority_reconciliation.sql'),'utf8'),
  'js/supabase/public-config.js':()=>fs.readFileSync(path.join(root,'js/supabase/public-config.js'),'utf8'),
  'service-worker.js':()=>fs.readFileSync(path.join(root,'service-worker.js'),'utf8'),
  'version.js':()=>fs.readFileSync(path.join(root,'version.js'),'utf8')
});
const nextPatch=version=>{const parts=version.split('.').map(Number);return `${parts[0]}.${parts[1]}.${parts[2]+1}`;};
function runtimeConfig(pathname){
  const source=fs.readFileSync(path.join(root,'js/supabase/public-config.js'),'utf8');
  const window={location:{pathname}};
  vm.runInNewContext(source,{window});
  return window.SUPABASE_RUNTIME_CONFIG;
}

test('shared public config selects only the exact preview environment',()=>{
  assert.match(runtimeConfig('/conference-management-system-v1/').url,/mpezfbvcdfxpgflehuot/);
  assert.match(runtimeConfig('/conference-management-system-development-preview/').url,/gppwltrifgfxrkzvvxoe/);
  assert.match(runtimeConfig('/arbitrary-hosted-path/').url,/mpezfbvcdfxpgflehuot/);
});

test('promotion rejects static, wrong-ref, and secret-bearing public configs',()=>{
  const base=releaseBase();
  const fixtures=[
    ()=>"window.SUPABASE_RUNTIME_CONFIG={url:'https://gppwltrifgfxrkzvvxoe.supabase.co',publishableKey:'sb_publishable_Ibnpk0i0faZMUCoFOr8MTQ_G-iujGEp'};\n",
    ()=>"window.SUPABASE_RUNTIME_CONFIG={url:'https://mpezfbvcdfxpgflehuot.supabase.co',publishableKey:'sb_publishable_lWUuYqgGiez3RB_Kh5hhyA_PylfyAlC'};\n",
    source=>source.replace('mpezfbvcdfxpgflehuot','wrongproductionref000'),
    source=>source+"\n// sb_secret_forbidden\n"
  ];
  for(const transform of fixtures){
    const candidate=candidateCommit(base,{'js/supabase/public-config.js':transform});
    assert.throws(()=>readiness.verifyRepository(candidate,base,true),/PROMOTION_PUBLIC_CONFIG_/);
  }
});

test('current main is an ancestor of the realigned develop history',()=>{
  assert.doesNotThrow(()=>git(['merge-base','--is-ancestor','origin/main','HEAD']));
});

test('controlled Production requirements include approved Reservations and Platform sources',()=>{
  assert.ok(manifest.releaseRequirements.requiredHistoricalSourceFiles.includes('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20260908153405_reservations_v1_foundation.sql'));
  for(const name of ['20260909120000_reservations_platform_tenant_boundary_reconciliation.sql','20260909120555_production_validated_phase1c_variable_disambiguation.sql','20260909160000_reservations_conference_lifecycle_round1.sql','20260910120000_reservations_conference_scope_reconciliation.sql','20260910150000_reservations_legacy_organization_scope_retirement.sql','20260911120000_reservations_scope_partition_integrity.sql','20260912192000_platform_module_entry_access_gate.sql','20260913173000_module_permission_catalog_arabic_labels.sql'])assert.ok(manifest.releaseRequirements.requiredHistoricalSourceFiles.includes(`supabase/migration-archive/development-pre-canonical-reconciliation-20261104/${name}`));
  assert.ok(manifest.releaseRequirements.requiredHistoricalSourceFiles.includes('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20260909120000_reservations_platform_tenant_boundary_reconciliation.sql'));
  assert.ok(manifest.releaseRequirements.developmentOnlyMigrationFiles.includes('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20260913141000_platform_private_recovery_rls_hardening.sql'));
  assert.equal(manifest.releaseRequirements.requiredMigrationFiles.includes('supabase/migrations/20260913141000_platform_private_recovery_rls_hardening.sql'),false);
  assert.equal(readiness.verifyManifest(),undefined);
});
test('controlled package separates bootstrap replay, established Production history, and 3.6.4 promotion',()=>{
  assert.deepEqual(manifest.packageModel.historicalBootstrapReplay,{entryCount:57,applyCount:43,supersededCount:14,terminalVersion:'20260907150000',executionSource:'entries'});
  assert.equal(manifest.packageModel.establishedProductionHistory.length,60);
  for(const [version,logicalSourceVersion,name] of [
    ['20260913223959','20260908153405','reservations_v1_foundation'],
    ['20260913224019','20260908153406','reservations_v1_protected_dispatcher'],
    ['20260913224245','20260908171814','reservations_event_booking_domain_reconciliation'],
    ['20260913224314','20260908171822','reservations_event_booking_dispatcher'],
    ['20260913224342','20260909120000','reservations_platform_tenant_boundary_reconciliation'],
    ['20260909120555','20260909120555','production_validated_phase1c_variable_disambiguation'],
    ['20260913224419','20260909160000','reservations_conference_lifecycle_round1'],
    ['20260913224537','20260910120000','reservations_conference_scope_reconciliation'],
    ['20260913224559','20260910150000','reservations_legacy_organization_scope_retirement'],
    ['20260913224629','20260910160000','reservations_report_booking_pagination'],
    ['20260913225244','20260911120000','reservations_scope_partition_integrity'],
    ['20260913225304','20260912192000','platform_module_entry_access_gate'],
    ['20260913225419','20260913141000','platform_private_recovery_rls_hardening'],
    ['20260913225442','20260913173000','module_permission_catalog_arabic_labels']
  ])assert.equal(manifest.packageModel.establishedProductionHistory.some(entry=>entry.version===version&&(entry.logicalSourceVersion||version)===logicalSourceVersion&&entry.name===name&&entry.executable===false),true);
  const incremental=manifest.packageModel.futureIncrementalPromotion;
  for(const [version,logicalSourceVersion,name] of [
    ['20261204231301','20261204193000','customer_communication_rendering_contract'],
    ['20261204231304','20261204203000','accommodation_communication_prepare'],
    ['20261204231306','20261204210000','reservations_late_link_dependent_scope_rekey'],
    ['20261204231310','20261204223000','communication_current_workspace_dedupe'],
    ['20261204231313','20261204224500','communication_accommodation_prepare_canonical_definition'],
    ['20261205172008','20261205190000','reservations_link_excludes_deleted_bookings'],
    ['20261205182055','20261205200000','reservations_late_link_guardian_children'],
    ['20261205182102','20261205210000','guardian_projection_active_parent_guard'],
    ['20261205182109','20261205203000','reconcile_existing_linked_guardian_children'],
    ['20261206072507','20261206065907','communication_booking_followup_request_link']
  ])assert.equal(manifest.packageModel.establishedProductionHistory.some(entry=>entry.version===version&&entry.logicalSourceVersion===logicalSourceVersion&&entry.name===name&&entry.executable===false),true);

  assert.equal(incremental.releaseVersion,'3.6.4');
  assert.equal(incremental.entries.length,31);
  const establishedLogicalMigrationKeys=new Set(manifest.packageModel.establishedProductionHistory.flatMap(entry=>[
    entry.logicalSourceVersion||entry.version,
    entry.sourceFile||entry.logicalMigrationSource||''
  ]).filter(Boolean));
  for(const entry of incremental.entries){
    assert.equal(establishedLogicalMigrationKeys.has(entry.logicalSourceVersion||entry.version),false,'Production-history logical migration must never return to future incremental promotion');
    assert.equal(establishedLogicalMigrationKeys.has(entry.sourceFile),false,'Production-history source file must never return to future incremental promotion');
  }
  const generatorSource=fs.readFileSync(path.join(root,'tools/production-release/generate-controlled-manifest.cjs'),'utf8');
  assert.match(generatorSource,/PRODUCTION_HISTORY_MIGRATION_REPLAY_FORBIDDEN/);
  assert.deepEqual(incremental.entries.map(entry=>entry.order),Array.from({length:31},(_,i)=>i+1));
  assert.equal(new Set(incremental.entries.map(entry=>entry.sourceFile)).size,31);
  assert.equal(new Set(incremental.entries.map(entry=>entry.idempotencyKey)).size,31);
  for(const entry of incremental.entries){assert.equal(entry.executable,true);assert.equal(entry.action,'APPLY_ONCE');assert.match(entry.idempotencyKey,/cms-production-3-6-4-/);}
  assert.equal(incremental.entries.map(entry=>entry.name).includes('room_air_conditioning_and_bathroom_attributes'),true);
  assert.equal(incremental.entries.map(entry=>entry.name).includes('conference_house_unassign_releases_empty_rooms'),true);
  assert.equal(incremental.entries.map(entry=>entry.name).includes('room_bed_kind_counts'),true);
  assert.equal(manifest.packageModel.establishedProductionHistory.some(entry=>entry.name==='whatsapp_130472_manual_retry_after_contact'&&entry.version==='20261206231013'&&entry.executable===false),true);
  assert.equal(incrementalPackage.productionProjectRef,'mpezfbvcdfxpgflehuot');
  assert.deepEqual(incrementalPackage.forbiddenProjectRefs,['gppwltrifgfxrkzvvxoe']);
  assert.deepEqual(incrementalPackage.executionEntries,incremental.entries);
  assert.deepEqual(incrementalPackage.migrationClassification,incremental.migrationClassification);
  assert.equal(incrementalPackage.establishedProductionHistoryVerification.every(entry=>entry.executable===false),true);
  assert.equal(Array.isArray(incremental.edgeRelease),true);
  assert.deepEqual(incremental.edgeRelease.map(edge=>[edge.slug,edge.currentProductionVersion,edge.approvedDevelopmentVersion,edge.promotionRequired]),[
    ['platform-device-operation',31,78,true],
    ['platform-notifications',19,54,true]
  ]);
  for(const entry of manifest.packageModel.establishedProductionHistory){assert.equal(entry.executable,false);assert.equal(manifest.entries.some(controlled=>controlled.version===entry.version),false);}
});
test('canonical version markers remain internally consistent',()=>{
  const worker=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
  const version=fs.readFileSync(path.join(root,'version.js'),'utf8');
  const appVersion=(worker.match(/const APP_VERSION = '([^']+)'/)||[])[1];
  const releaseVersion=(version.match(/version: '([^']+)'/)||[])[1];
  assert.match(appVersion,/^\d+\.\d+\.\d+$/);assert.equal(appVersion,releaseVersion);
  assert.equal(readiness.isGreater('3.4.1','3.4.0'),true);assert.equal(readiness.isGreater('3.4.0','3.4.0'),false);assert.equal(readiness.isGreater('3.3.9','3.4.0'),false);
});
test('ordinary Development updates keep the Production release markers unchanged',()=>{
  const base=releaseBase(),candidate=candidateCommit(base);
  assert.doesNotThrow(()=>readiness.verifyRepository(candidate,base,false));
});
test('ordinary Development updates reject application version bumps outside controlled promotion',()=>{
  const base=releaseBase(),markers=readiness.extractMarkers(base),next=nextPatch(markers.appVersion);
  const candidate=candidateCommit(base,{
    'service-worker.js':source=>source.replace(`const APP_VERSION = '${markers.appVersion}';`,`const APP_VERSION = '${next}';`),
    'version.js':source=>source.replace(`version: '${markers.appVersion}'`,`version: '${next}'`)
  });
  assert.throws(()=>readiness.verifyRepository(candidate,base,false),/DEVELOPMENT_APPLICATION_VERSION_CHANGED_OUTSIDE_PROMOTION/);
});
test('ordinary Development updates reject Production cache bumps outside controlled promotion',()=>{
  const base=releaseBase(),markers=readiness.extractMarkers(base),nextCache=`${markers.productionCacheRevision}-unexpected`;
  const candidate=candidateCommit(base,{
    'service-worker.js':source=>source.replace(`: '${markers.productionCacheRevision}';`,` : '${nextCache}';`),
    'index.html':source=>source.replace(`: '${markers.shellRevision}';`,` : '${nextCache}';`)
  });
  assert.throws(()=>readiness.verifyRepository(candidate,base,false),/DEVELOPMENT_PRODUCTION_CACHE_CHANGED_OUTSIDE_PROMOTION/);
});
test('verifyRepository rejects an application version that was not advanced',()=>{
  const base=releaseBase(),candidate=candidateCommit(base);
  assert.throws(()=>readiness.verifyRepository(candidate,base,true),/PROMOTION_APPLICATION_VERSION_NOT_ADVANCED/);
});
test('verifyRepository rejects an unchanged Production cache revision',()=>{
  const base=releaseBase(),markers=readiness.extractMarkers(base),next=nextPatch(markers.appVersion);
  const candidate=candidateCommit(base,{
    'service-worker.js':source=>source.replace(`const APP_VERSION = '${markers.appVersion}';`,`const APP_VERSION = '${next}';`),
    'version.js':source=>source.replace(`version: '${markers.appVersion}'`,`version: '${next}'`)
  });
  assert.throws(()=>readiness.verifyRepository(candidate,base,true),/PROMOTION_CACHE_REVISION_NOT_ADVANCED/);
});
test('verifyRepository rejects an unchanged shell revision',()=>{
  const base=releaseBase(),markers=readiness.extractMarkers(base),next=nextPatch(markers.appVersion),nextCache=`${markers.productionCacheRevision}-next`;
  const candidate=candidateCommit(base,{
    'service-worker.js':source=>source.replace(`const APP_VERSION = '${markers.appVersion}';`,`const APP_VERSION = '${next}';`) .replace(`: '${markers.productionCacheRevision}';`,` : '${nextCache}';`),
    'version.js':source=>source.replace(`version: '${markers.appVersion}'`,`version: '${next}'`)
  });
  assert.throws(()=>readiness.verifyRepository(candidate,base,true),/PROMOTION_SHELL_REVISION_NOT_ADVANCED/);
});
test('preflight has no network, credential, or deployment path',()=>{
  const source=fs.readFileSync(path.join(root,'tools/release-preflight/verify-promotion-readiness.cjs'),'utf8');
  assert.doesNotMatch(source,/globalThis\.fetch|https\.request|process\.env|supabase db push|deploy/i);
  assert.match(source,/PROMOTION_APPLICATION_VERSION_NOT_ADVANCED/);
  assert.match(source,/DEVELOPMENT_APPLICATION_VERSION_CHANGED_OUTSIDE_PROMOTION/);
  assert.match(source,/DEVELOPMENT_PRODUCTION_CACHE_CHANGED_OUTSIDE_PROMOTION/);
  assert.match(source,/BASE_NOT_ANCESTOR_OF_CANDIDATE/);
  assert.match(source,/npm',\['run','check'\]/);
  assert.match(source,/reservations-reconciliation-rejected-architecture-guard/);
});
