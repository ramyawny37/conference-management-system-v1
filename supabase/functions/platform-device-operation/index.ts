import { createClient } from '@supabase/supabase-js';
const ORIGIN='https://ramyawny37.github.io',cors={'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin'};
const platform=new Set(['list_system_owner_pending_device_authorizations','get_user_management_actor_capabilities','search_user_management_users','get_user_management_overview','get_user_management_devices','get_user_management_account','device_guarded_manage_system_user','list_module_permission_grants','search_module_permission_candidates','list_module_permission_catalog_for_administration','list_module_permission_resources_for_administration','manage_catalog_module_grant','recover_revoke_final_module_manager']);
platform.add('list_library_templates');
platform.add('apply_library_template_content_operation');
platform.add('list_my_notifications');
platform.add('mark_my_notification_read');
platform.add('mark_my_notification_resource_read');
platform.add('get_notification_push_subscription_state');
platform.add('upsert_notification_push_subscription');
platform.add('disable_notification_push_subscription');
platform.add('get_my_notification_preferences');
platform.add('set_my_notification_preferences');
const conference=new Set(['create_canonical_conference','mutate_conference_core','get_conference_core','list_conference_participations','create_conference_participation','set_conference_participation_status','set_conference_participation_guardian','delete_conference_participation','list_conference_houses','mutate_conference_house_directory','assign_conference_house','list_conference_house_room_options','assign_conference_room','get_conference_accommodation','assign_conference_accommodation','move_conference_accommodation','remove_conference_accommodation','acquire_conference_lock','renew_conference_lock','release_conference_lock','get_conference_lock','acquire_conference_section_lock','renew_conference_section_lock','release_conference_section_lock','get_conference_section_lock']);
const warehouse=new Set(['discover_parties','get_beneficiary_balance','create_party','update_party','search_people','quick_create_beneficiary','list_stores','list_item_master','view_stock','discover_stores','list_documents','get_document','list_approval_queue','list_reversal_requests','list_history','list_balances','create_store','update_store','upsert_item_master','upsert_item_units','create_receipt_draft','create_issue_draft','create_transfer_draft','create_adjustment_draft','update_document_draft','cancel_document_draft','submit_adjustment_for_approval','decide_adjustment_approval','post_receipt','post_issue','post_transfer','post_adjustment','create_reversal_request','submit_reversal_request','decide_reversal_approval','post_reversal','authorize_report_export','record_beneficiary_payment','cancel_beneficiary_payment','get_beneficiary_statement','list_beneficiary_balances','record_supplier_payment','cancel_supplier_payment','get_supplier_statement','list_supplier_balances']);
conference.add('list_accessible_conferences');
conference.add('create_conference_participation_with_person');
conference.add('search_conference_people');
conference.add('get_conference_canonical_person');
conference.add('update_conference_canonical_person');
conference.add('get_conference_transport');
conference.add('mutate_conference_transport_vehicle');
conference.add('set_conference_transport_assignment');
conference.add('remove_conference_transport_assignment');
conference.add('get_conference_restaurant');
conference.add('mutate_conference_restaurant');
conference.add('mutate_conference_accommodation_pricing');
conference.add('mutate_conference_accommodation_operations');
conference.add('get_conference_air_conditioning');
conference.add('mutate_conference_air_conditioning');
conference.add('get_conference_finance');
conference.add('mutate_conference_finance');
conference.add('get_conference_branding');
conference.add('mutate_conference_branding');
conference.add('list_conference_activity');
conference.add('record_conference_output_event');
conference.add('save_conference_accommodation_room_draft');
conference.add('save_conference_family_accommodation_draft');
for(const operation of ['acquire_resource_lease','renew_resource_lease','release_resource_lease','get_resource_lease'])conference.add(operation);
const reservations=new Set(['get_public_registration_settings','update_public_registration_settings','upload_public_registration_invite_image','decide_public_registration_family_request','create_staff_family_registration','add_staff_family_member','decide_public_registration_added_member','update_staff_family_dependent','remove_staff_family_dependent','set_event_intake_limit','set_booking_intake_class','set_public_registration_intake_class','update_public_registration_member_profile','list_public_registration_requests','get_public_registration_request','list_conference_options','get_booking_creation_context','get_booking_accommodation','get_dashboard_summary','list_events','get_event','list_event_periods','list_booking_types','list_bookings','get_booking_detail','search_participants_bookings','list_booking_payments','list_attendance','get_operational_state','get_report_source_data','get_report_booking_page','create_event','update_event','delete_event','create_event_period','update_event_period','delete_event_period','reorder_event_periods','create_booking_type','update_booking_type','create_booking','update_participant_booking','correct_public_registration_member_role','delete_booking','record_payment','void_payment','update_payment','update_attendance','update_operational_review','link_standalone_event_to_conference']);
for(const operation of ['search_module_permission_candidates','list_module_permission_catalog_for_administration','list_module_permission_resources_for_administration','manage_catalog_module_grant'])platform.add(operation);
warehouse.add('list_permission_administration_stores');
conference.add('check_module_access');
conference.add('export_conference_canonical_bundle');
conference.add('validate_conference_canonical_bundle');
conference.add('restore_conference_canonical_bundle');
warehouse.add('check_module_access');
reservations.add('check_module_access');
reservations.add('get_effective_capabilities');
reservations.add('search_people');
for(const operation of ['cancel_booking','redeem_person_credit','disburse_refund','get_booking_settlement','get_cancellation_financial_summary','list_note_reads','set_note_read'])reservations.add(operation);
for(const operation of ['stage_public_registration_invitation','prepare_accommodation_communications','list_communication_intents','review_communication_intent','retry_communication_delivery','get_communication_event_policy','configure_communication_event_policy'])reservations.add(operation);
for(const operation of ['list_customer_conversations','get_customer_conversation','open_customer_conversation','send_customer_service_message','link_customer_conversation'])reservations.add(operation);
function required(name:string){const value=String(Deno.env.get(name)||'').trim();if(!value)throw new Error(`MISSING_${name}`);return value;}function json(status:number,body:unknown){return new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});}function bytes(value:unknown){const text=String(value||'');if(!/^[A-Za-z0-9_-]{43}$/.test(text))throw new Error('DEVICE_SESSION_TOKEN_INVALID');const normalized=text.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(normalized+'='.repeat((4-normalized.length%4)%4)),c=>c.charCodeAt(0));}function bytea(value:Uint8Array){return `\\x${Array.from(value).map(x=>x.toString(16).padStart(2,'0')).join('')}`;}
function classified(error:unknown,module=''){const candidate=error&&typeof error==='object'?error as {code?:unknown,message?:unknown}:{};const sqlState=typeof candidate.code==='string'?candidate.code:'';const raw=String(candidate.message||'');const application=/^[A-Z][A-Z0-9_]{0,95}$/.test(raw)?raw:'';const authentication=new Set(['AUTH_REQUIRED']);const authorization=new Set(['ACCOUNT_APPROVAL_REQUIRED','ACTOR_DEVICE_OVERRIDE_DENIED','BOUND_PRIVATE_KEY_REQUIRED','CONFERENCE_OPERATION_NOT_ALLOWED','DEVICE_AUTHORIZATION_REQUIRED','DEVICE_SESSION_DENIED','DEVICE_SESSION_EXPIRED','DEVICE_SESSION_INVALID','DEVICE_SESSION_MISSING','DEVICE_SESSION_TOKEN_INVALID','MODULE_PERMISSION_REQUIRED','PLATFORM_MODULE_NOT_ALLOWED','PLATFORM_OPERATION_NOT_ALLOWED','PLATFORM_OPERATION_ORIGIN_DENIED','RESERVATIONS_OPERATION_NOT_ALLOWED','SESSION_ID_INVALID','WAREHOUSE_OPERATION_NOT_ALLOWED']);const safeWarehouseBusiness=new Set(['WAREHOUSE_OPENING_BALANCE_EXISTING_HISTORY','WAREHOUSE_CANCELLATION_ARGUMENTS_REQUIRED','WAREHOUSE_CANCELLATION_REASON_REQUIRED','WAREHOUSE_DOCUMENT_STATE_INVALID','WAREHOUSE_CANCELLATION_APPROVAL_STATE_INVALID','WAREHOUSE_ITEM_UNIT_NOT_CONFIGURED','WAREHOUSE_ITEM_UNIT_INACTIVE','WAREHOUSE_CONVERSION_FACTOR_INVALID','WAREHOUSE_BASE_UNIT_CHANGE_WITH_HISTORY','WAREHOUSE_UNIT_CONVERSION_PRECISION_INVALID','WAREHOUSE_ITEM_UNIT_DUPLICATE','WAREHOUSE_LINE_PAID_INVALID','WAREHOUSE_PAYMENT_EXCEEDS_REMAINING','WAREHOUSE_PAYMENT_LINE_NOT_PAYABLE','WAREHOUSE_PAYMENT_ALLOCATIONS_INVALID','WAREHOUSE_PAYMENT_DATE_INVALID','WAREHOUSE_PAYMENT_NOTES_INVALID','WAREHOUSE_PAYMENT_CANCEL_REASON_INVALID','WAREHOUSE_PAYMENT_NOT_CANCELLABLE','WAREHOUSE_PAYMENT_REQUIRED','WAREHOUSE_REVERSAL_BLOCKED_BY_PAYMENTS','WAREHOUSE_BENEFICIARY_REQUIRED','WAREHOUSE_REVERSAL_BLOCKED_BY_SUPPLIER_PAYMENTS','WAREHOUSE_REVERSAL_REQUIRES_LATEST_MOVEMENT_LINEAGE','WAREHOUSE_ORIGINAL_ALREADY_REVERSED','WAREHOUSE_NEGATIVE_STOCK_PROHIBITED','WAREHOUSE_ISSUE_TYPE_INVALID','WAREHOUSE_ISSUE_PRICE_INVALID','WAREHOUSE_PRICE_OVERRIDE_REASON_REQUIRED','WAREHOUSE_GIFT_RECIPIENT_INVALID','WAREHOUSE_PARTY_INACTIVE','WAREHOUSE_PARTY_ROLE_MISMATCH','WAREHOUSE_CATEGORY_HAS_ACTIVE_ITEMS','WAREHOUSE_UNIT_HAS_ACTIVE_ITEMS','WAREHOUSE_STORE_HAS_UNRESOLVED_WORK','WAREHOUSE_CATEGORY_CYCLE','WAREHOUSE_TRANSFER_STORES_MUST_DIFFER','WAREHOUSE_DOCUMENT_LINES_REQUIRED','WAREHOUSE_INBOUND_COST_REQUIRED','WAREHOUSE_DAMAGE_LOSS_OUTBOUND_ONLY','WAREHOUSE_OPENING_BALANCE_INBOUND_ONLY','WAREHOUSE_POSTED_DOCUMENT_IMMUTABLE','WAREHOUSE_REVERSED_DOCUMENT_IMMUTABLE','WAREHOUSE_DRAFT_REQUIRED','WAREHOUSE_APPROVAL_STATE_INVALID','WAREHOUSE_REVERSAL_APPROVAL_STATE_INVALID','WAREHOUSE_REVERSAL_STATUS_INVALID','WAREHOUSE_APPROVED_REVERSAL_REQUIRED','WAREHOUSE_POSTED_ORIGINAL_REQUIRED','WAREHOUSE_DATE_RANGE_INVALID']);if(authentication.has(application))return {status:401,code:application};if(authorization.has(application)||sqlState==='42501')return {status:403,code:application||'PLATFORM_OPERATION_FORBIDDEN'};if(sqlState==='40001'||application.endsWith('_REVISION_CONFLICT')||application.endsWith('_IDEMPOTENCY_CONFLICT'))return {status:409,code:application||'PLATFORM_OPERATION_CONFLICT'};if(sqlState==='23505')return {status:409,code:module==='warehouse'?'WAREHOUSE_IDENTIFIER_ALREADY_EXISTS':module==='reservations'?'RESERVATIONS_IDENTIFIER_ALREADY_EXISTS':'PLATFORM_IDENTIFIER_ALREADY_EXISTS'};if(safeWarehouseBusiness.has(application))return {status:422,code:application};if(application.startsWith('RESERVATIONS_')&&(sqlState.startsWith('22')||sqlState.startsWith('23')))return {status:422,code:application};if(sqlState.startsWith('22')||sqlState.startsWith('23'))return {status:422,code:module==='warehouse'?'WAREHOUSE_VALIDATION_FAILED':module==='reservations'?'RESERVATIONS_VALIDATION_FAILED':'PLATFORM_VALIDATION_FAILED'};if(application&&!application.startsWith('WAREHOUSE_')&&(application.endsWith('_INVALID')||application.endsWith('_REQUIRED')||application.endsWith('_INACTIVE')||application.endsWith('_MISMATCH')||application.startsWith('ACTIVE_')||application.includes('_HAS_ACTIVE_')))return {status:422,code:application};return {status:500,code:'PLATFORM_DEVICE_OPERATION_FAILED'};}
Deno.serve(async(request)=>{
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(request.method!=='POST')return json(405,{ok:false,error:{code:'METHOD_NOT_ALLOWED'}});
  const requestId=crypto.randomUUID();let requestedModule='',requestedOperation='',stage='origin_validation';
  try{
    if(request.headers.get('Origin')!==ORIGIN)throw new Error('PLATFORM_OPERATION_ORIGIN_DENIED');
    stage='authentication';
    const authorization=request.headers.get('Authorization')||'';
    if(!/^Bearer\s+\S+$/.test(authorization))throw new Error('AUTH_REQUIRED');
    const userClient=createClient(required('SUPABASE_URL'),required('SUPABASE_ANON_KEY'),{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}}),user=await userClient.auth.getUser();
    if(user.error||!user.data.user)throw new Error('AUTH_REQUIRED');
    stage='request_validation';
    const body=await request.json(),module=String(body.module||''),operation=String(body.operation||''),args=body.args;
    requestedModule=module;requestedOperation=operation;
    if(module!=='platform'&&module!=='conference'&&module!=='warehouse'&&module!=='reservations')throw new Error('PLATFORM_MODULE_NOT_ALLOWED');
    const allowed=module==='platform'?platform:module==='conference'?conference:module==='warehouse'?warehouse:reservations;
    if(!allowed.has(operation))throw new Error('PLATFORM_OPERATION_NOT_ALLOWED');
    if(!args||typeof args!=='object'||Array.isArray(args))throw new Error('PLATFORM_OPERATION_ARGUMENTS_INVALID');
    if(Object.prototype.hasOwnProperty.call(args,'p_actor_device_id')||Object.prototype.hasOwnProperty.call(args,'p_actor_user_id')||(module==='warehouse'&&Object.prototype.hasOwnProperty.call(args,'p_device_id'))||(module==='reservations'&&Object.prototype.hasOwnProperty.call(args,'p_device_id')))throw new Error('ACTOR_DEVICE_OVERRIDE_DENIED');
    stage='session_validation';
    const sessionId=String(body.sessionId||'');
    if(!/^[0-9a-f-]{36}$/i.test(sessionId))throw new Error('SESSION_ID_INVALID');
    const token=bytes(body.token),hash=new Uint8Array(await crypto.subtle.digest('SHA-256',token));
    stage='operation_dispatch';
    const service=createClient(required('SUPABASE_URL'),required('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
    let inviteUpload:null|{eventId:string,mime:string,binary:Uint8Array}=null;
    let dispatchArgs=args;
    if(module==='reservations'&&operation==='upload_public_registration_invite_image'){
      const eventId=String((args as Record<string,unknown>).p_event_id||''),mime=String((args as Record<string,unknown>).p_mime_type||''),base64=String((args as Record<string,unknown>).p_base64||'');
      if(!/^[0-9a-f-]{36}$/i.test(eventId)||!['image/jpeg','image/png','image/webp'].includes(mime)||!base64||base64.length>7200000)throw new Error('PUBLIC_REGISTRATION_INVITE_IMAGE_INVALID');
      let binary:Uint8Array;try{binary=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));}catch{throw new Error('PUBLIC_REGISTRATION_INVITE_IMAGE_INVALID');}
      if(binary.byteLength===0||binary.byteLength>5242880)throw new Error('PUBLIC_REGISTRATION_INVITE_IMAGE_INVALID');
      inviteUpload={eventId,mime,binary};dispatchArgs={p_event_id:eventId,p_mime_type:mime,p_size:binary.byteLength};
    }
    const result=await service.schema('platform').rpc('execute_device_operation',{p_user_id:user.data.user.id,p_session_id:sessionId,p_token_hash:bytea(hash),p_module:module,p_operation:operation,p_args:dispatchArgs});
    if(result.error)throw result.error;
    if(inviteUpload){const ext=inviteUpload.mime==='image/png'?'png':inviteUpload.mime==='image/webp'?'webp':'jpg',path=inviteUpload.eventId+'/invite.'+ext;const uploaded=await service.storage.from('public-registration-invites').upload(path,inviteUpload.binary,{contentType:inviteUpload.mime,upsert:true,cacheControl:'3600'});if(uploaded.error)throw uploaded.error;for(const stale of ['jpg','jpeg','png','webp'].filter(x=>x!==ext))await service.storage.from('public-registration-invites').remove([inviteUpload.eventId+'/invite.'+stale]);const publicUrl=service.storage.from('public-registration-invites').getPublicUrl(path).data.publicUrl;return json(200,{ok:true,data:{path,publicUrl}});}
    if(module==='reservations'&&operation==='get_public_registration_settings'&&result.data&&typeof result.data==='object'&&(result.data as Record<string,unknown>).inviteImagePath){const path=String((result.data as Record<string,unknown>).inviteImagePath);(result.data as Record<string,unknown>).inviteImageUrl=service.storage.from('public-registration-invites').getPublicUrl(path).data.publicUrl;}
    if(module==='reservations'&&operation==='decide_public_registration_family_request'){try{const secretKey=JSON.parse(required('SUPABASE_SECRET_KEYS'))['default'];if(!secretKey)throw new Error('MISSING_SUPABASE_SECRET_KEYS_DEFAULT');const flushed=await fetch(required('SUPABASE_URL')+'/functions/v1/platform-notifications',{method:'POST',headers:{'Content-Type':'application/json','apikey':secretKey},body:JSON.stringify({operation:'flush'})});if(!flushed.ok)console.error(JSON.stringify({code:'PLATFORM_NOTIFICATION_DECISION_FLUSH_FAILED',requestId,timestamp:new Date().toISOString()}));}catch(_notificationError){console.error(JSON.stringify({code:'PLATFORM_NOTIFICATION_DECISION_FLUSH_FAILED',requestId,timestamp:new Date().toISOString()}));}}
    return json(200,{ok:true,data:result.data});
  }catch(error){
    const safe=classified(error,requestedModule),candidate=error&&typeof error==='object'?error as {code?:unknown,message?:unknown}:{},sqlstate=typeof candidate.code==='string'&&/^[A-Z0-9]{5}$/.test(candidate.code)?candidate.code:null,raw=String(candidate.message||''),applicationCode=/^[A-Z][A-Z0-9_]{0,95}$/.test(raw)?raw:null;
    const diagnostic={module:requestedModule||null,operation:requestedOperation||null,stage,sqlstate,applicationCode,requestId,timestamp:new Date().toISOString()};
    console.error(JSON.stringify({...diagnostic,code:safe.code,status:safe.status}));
    return json(safe.status,{ok:false,error:{code:safe.code},diagnostic});
  }
});

