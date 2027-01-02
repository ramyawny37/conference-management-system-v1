'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');

const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const migration=read('supabase/migrations/20261007135551_flatten_platform_device_operation_dispatcher.sql');
const edge=read('supabase/functions/platform-device-operation/index.ts');
const conferenceRouter=read('supabase/migrations/20261007121524_reservations_organization_free_scope_runtime.sql');
const conferenceCore=read('supabase/migrations/20261007132807_platform_dispatcher_organization_retirement.sql');
const conferencePeoplePatches=[
  'supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20261014182000_conference_people_search_canonical_device_route.sql',
  'supabase/migrations/20261014172510_conference_canonical_person_revision_update.sql',
  'supabase/migrations/20261014174526_conference_canonical_person_exact_read.sql',
].map(read).join('\n');
const conferenceHousePatch=read('supabase/migrations/20261020113924_canonical_central_conference_houses.sql')+'\n'+read('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20261020131411_conference_room_assignment_foundation.sql');
const dispatcher=migration.match(/create or replace function platform\.execute_device_operation\([\s\S]*?end \$\$;/i)?.[0]||'';
const dispatcherPatches=read('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20261013141000_reservations_canonical_people_device_dispatch.sql');
const ownerPendingReadPatch=read('supabase/migrations/20261018173157_canonical_owner_pending_device_session_read.sql');
const canonicalTemplateReadPatch=read('supabase/migrations/20261021194949_canonical_library_template_read.sql');
const canonicalBundlePatch=read('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20261021203000_conference_canonical_bundle_export_restore.sql');
const canonicalFamilyAccommodationPatch=read('supabase/migrations/20261028080942_canonical_family_accommodation_lifecycle_cutover.sql');
const canonicalAccommodationOperationsPatch=[
  'supabase/migrations/20261023103201_canonical_accommodation_arrivals_and_room_keys.sql',
  'supabase/migrations/20261025202253_atomic_accommodation_room_draft_save.sql',
  'supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20261025224500_conference_scoped_extra_bed_capacity.sql'
].map(read).join('\n');
const publicRegistrationAdminPatch=read('supabase/migrations/20261125100000_public_registration_admin_review.sql');
const publicRegistrationDecisionPatch=read('supabase/migrations/20261125113000_public_registration_protected_decision.sql');
const publicRegistrationSettingsPatch=read('supabase/migrations/20261125123000_public_registration_channel_settings_admin.sql');
const platformNotificationPatch=read('supabase/migrations/20261125150000_platform_notification_foundation.sql');
const platformNotificationInboxPatch=read('supabase/migrations/20261126113000_platform_notification_durable_inbox.sql');
const platformNotificationResourceReadPatch=read('supabase/migrations/20261207013000_notification_resource_read_inbox.sql');
const platformNotificationPushStatePatch=read('supabase/migrations/20261126130000_platform_notification_push_subscription_server_state.sql');
const publicRegistrationFamilyDecisionPatch=read('supabase/migrations/20261125161000_public_registration_family_decision.sql');
const publicRegistrationProfileCorrectionPatch=read('supabase/migrations/20261126200000_public_registration_profile_correction_dispatch.sql');
const publicRegistrationInviteUploadPatch=read('supabase/migrations/20261128004500_public_registration_invite_upload_route.sql');
const publicRegistrationMemberLifecyclePatch=read('supabase/migrations/20261128122000_public_registration_member_lifecycle_cutover.sql');
const publicRegistrationApprovedRoleCorrectionDispatchPatch=read('supabase/migrations/20261208222500_approved_member_role_correction_dispatch.sql');
const staffFamilyRegistrationDispatchPatch=read('supabase/migrations/20261211150100_staff_family_registration_dispatch.sql');
const staffFamilyAddMemberDispatchPatch=read('supabase/migrations/20261211160100_staff_family_add_member_dispatch.sql');
const staffFamilyDependentDispatchPatch=read('supabase/migrations/20261211170100_staff_family_dependent_dispatch.sql');
const intakeClassDispatchPatch=read('supabase/migrations/20261212100100_booking_intake_class_dispatch.sql');
const updatePaymentDispatchPatch=read('supabase/migrations/20261214120000_reservations_update_payment.sql');
const notificationPreferenceDispatchPatch=read('supabase/migrations/20261214150000_notification_conversation_mute_preference.sql');
const paymentEditGuardPatch=read('supabase/migrations/20261214160000_reservations_payment_edit_guard.sql');
const familyMemberSkipPatch=read('supabase/migrations/20261214170000_public_registration_family_member_skip.sql');
const beneficiaryAccountDispatchPatch=read('supabase/migrations/20261227110000_warehouse_beneficiary_account_dispatch.sql');
const supplierAccountDispatchPatch=read('supabase/migrations/20261228131000_warehouse_supplier_account_dispatch.sql');
const personBankDispatchPatch=read('supabase/migrations/20261229100100_warehouse_parties_on_person_bank_dispatch.sql');
const effectiveDispatcher=dispatcher+dispatcherPatches+ownerPendingReadPatch+canonicalTemplateReadPatch+canonicalBundlePatch+publicRegistrationAdminPatch+publicRegistrationDecisionPatch+publicRegistrationSettingsPatch+platformNotificationPatch+platformNotificationInboxPatch+platformNotificationResourceReadPatch+platformNotificationPushStatePatch+publicRegistrationFamilyDecisionPatch+publicRegistrationProfileCorrectionPatch+publicRegistrationInviteUploadPatch+publicRegistrationMemberLifecyclePatch+publicRegistrationApprovedRoleCorrectionDispatchPatch+staffFamilyRegistrationDispatchPatch+staffFamilyAddMemberDispatchPatch+staffFamilyDependentDispatchPatch+intakeClassDispatchPatch+updatePaymentDispatchPatch+notificationPreferenceDispatchPatch+paymentEditGuardPatch+familyMemberSkipPatch+beneficiaryAccountDispatchPatch+supplierAccountDispatchPatch+personBankDispatchPatch;

function edgeOperations(module){
  const initial=edge.match(new RegExp(`const ${module}=new Set\\(\\[([^;]+)\\]\\)`));
  assert.ok(initial,`${module} Edge set`);
  const operations=new Set([...initial[1].matchAll(/'([^']+)'/g)].map(match=>match[1]));
  for(const match of edge.matchAll(new RegExp(`${module}\\.add\\('([^']+)'\\)`,'g')))operations.add(match[1]);
  return operations;
}

test('one top-level dispatcher owns the verified session and has no predecessor delegation',()=>{
  assert.match(dispatcher,/auth\.jwt\(\)->>'role'[\s\S]*service_role/);
  assert.match(dispatcher,/session\.purpose='PLATFORM_DEVICE_SESSION'/);
  assert.match(dispatcher,/binding\.algorithm='ECDSA_P256_SHA256'/);
  assert.match(dispatcher,/join platform\.user_device_authorizations device_auth on device_auth\.id=session\.device_authorization_id/);
  assert.match(dispatcher,/device_auth\.status='approved'/);
  assert.doesNotMatch(dispatcher,/join platform\.user_device_authorizations authorization\b/i);
  assert.match(dispatcher,/profile\.account_status='approved'/);
  assert.match(dispatcher,/set_config\('platform\.phase1c_context'/);
  assert.match(dispatcher,/ACTOR_DEVICE_OVERRIDE_DENIED/);
  assert.match(dispatcher,/require_effective_module_permission\(v_session\.device_id,p_module,p_module\|\|'\.module\.access'/);
  assert.doesNotMatch(dispatcher,/execute_device_operation_pre_/);
});

test('every current Edge operation remains represented by its canonical module route',()=>{
  for(const operation of edgeOperations('platform'))assert.match(effectiveDispatcher,new RegExp(`'${operation}'`),`platform:${operation}`);
  for(const operation of edgeOperations('reservations'))assert.match(effectiveDispatcher,new RegExp(`'${operation}'`),`reservations:${operation}`);
  for(const operation of edgeOperations('warehouse'))assert.match(effectiveDispatcher,new RegExp(`'${operation}'`),`warehouse:${operation}`);
  assert.match(dispatcher,/'apply_library_template_content_operation'/);
  assert.match(dispatcher,/p_module='conference'[\s\S]*platform\.execute_conference_device_operation\(/);
  for(const operation of edgeOperations('conference')){
    const route=operation==='check_module_access'?dispatcher:conferenceRouter+conferenceCore+conferencePeoplePatches+conferenceHousePatch+canonicalBundlePatch+canonicalAccommodationOperationsPatch+canonicalFamilyAccommodationPatch;
    assert.match(route,new RegExp(operation),`conference:${operation}`);
  }
});

test('Reservations, Warehouse and permission administration keep exact canonical routing',()=>{
  assert.match(dispatcher,/return reservations\.read\(v_session\.device_id,p_operation,p_args\)/);
  assert.match(dispatcher,/return reservations\.mutate\(v_session\.device_id,p_operation,p_args\)/);
  assert.match(dispatcher,/reservations_private\.link_standalone_event_to_conference/);
  assert.match(dispatcher,/p_args->>'p_scope_type'<>'standalone'/);
  assert.match(dispatcher,/route_permission_administration\(p_user_id,p_operation,p_args\)/);
  assert.match(dispatcher,/warehouse\.upsert_item_units/);
  assert.match(dispatcher,/warehouse\.cancel_document_draft/);
  assert.match(dispatcher,/require_exact_jsonb_keys/g);
});

test('retirement is exhaustive, non-cascading and Organization-free',()=>{
  assert.match(migration,/procedure\.proname like 'execute_device_operation_pre_%'/);
  assert.match(migration,/PLATFORM_DISPATCHER_PREDECESSOR_RETIREMENT_INCOMPLETE/);
  assert.doesNotMatch(migration,/\bdrop\b[\s\S]{0,80}\bcascade\b/i);
  assert.doesNotMatch(migration,/organization_id|organizationId|organization_members|public\.organizations/i);
});
