import { createClient } from '@supabase/supabase-js';import * as webpush from 'web-push';
const ORIGIN='https://ramyawny37.github.io',cors={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'content-type, apikey, x-gupshup-test-key','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Vary':'Origin'};
function required(name:string){const v=String(Deno.env.get(name)||'').trim();if(!v)throw new Error('MISSING_'+name);return v}
function json(status:number,body:unknown){return new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}})}
function service(){const key=JSON.parse(required('SUPABASE_SECRET_KEYS'))['default'];if(!key)throw new Error('MISSING_SUPABASE_SECRET_KEYS');return createClient(required('SUPABASE_URL'),required('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}})}
async function sha256Hex(value:string){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
function providerTimestamp(value:unknown){const number=Number(value||'');return Number.isFinite(number)&&number>0?new Date(number<1e12?number*1000:number).toISOString():''}
function gupshupInbound(event:any){if(String(event?.type||'')!=='message')return null;const item=event?.payload&&typeof event.payload==='object'?event.payload:{};const id=String(item.id||'').trim(),source=String(item.source||item.sender?.phone||'').trim(),messageType=String(item.type||'').trim().toLowerCase(),content=item.payload&&typeof item.payload==='object'?item.payload:{};if(!id||!source||!messageType)return null;const body=messageType==='text'?String(content.text||'').trim():messageType==='button_reply'||messageType==='list_reply'?String(content.title||content.postbackText||content.text||'').trim():String(content.caption||'').trim();return {id,source,messageType,body,providerEventId:String(event.timestamp||'').trim()+'|'+id,timestamp:providerTimestamp(event.timestamp),metadata:{sender:item.sender&&typeof item.sender==='object'?{name:String(item.sender.name||'').slice(0,160)}:{},context:item.context&&typeof item.context==='object'?{id:String(item.context.id||''),gsId:String(item.context.gsId||'')}:{},content:messageType==='text'?{}:{type:messageType}},billing:event?.pricing&&typeof event.pricing==='object'?{billable:event.pricing.billable,category:event.pricing.category,pricingType:event.pricing.pricing_type,cost:event.pricing.cost,currency:event.pricing.currency}:{}}}
type GupshupTemplateParam=string|{key:string;prefix?:string;prepend?:string};
type GupshupTemplateConfig={id:string;paramKeys?:GupshupTemplateParam[];media?:{type:'image'|'video'|'document';key:string;bucket?:string}};
function templateMap(){const parsed=JSON.parse(required('GUPSHUP_TEMPLATE_MAP'));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('GUPSHUP_TEMPLATE_MAP_INVALID');for(const [purpose,cfg] of Object.entries(parsed as Record<string,GupshupTemplateConfig>)){if(!cfg?.id||!Array.isArray(cfg.paramKeys||[])||!(cfg.paramKeys||[]).every(p=>typeof p==='string'?!!p.trim():!!p&&typeof p.key==='string'&&!!p.key.trim()))throw new Error('GUPSHUP_TEMPLATE_CONFIG_INVALID_'+purpose);if(cfg.media&&(!['image','video','document'].includes(cfg.media.type)||!cfg.media.key))throw new Error('GUPSHUP_TEMPLATE_MEDIA_CONFIG_INVALID_'+purpose);}return parsed as Record<string,GupshupTemplateConfig>}
function gupshupTemplateParams(item:any,cfg:GupshupTemplateConfig){return (cfg.paramKeys||[]).map(parameter=>{const key=typeof parameter==='string'?parameter:parameter.key;let value=String(item.draftRenderData?.[key]??'').trim();if(!value)throw new Error('GUPSHUP_TEMPLATE_PARAMETER_MISSING');if(typeof parameter!=='string'&&parameter.prefix){if(!value.startsWith(parameter.prefix))throw new Error('GUPSHUP_TEMPLATE_PARAMETER_PREFIX_INVALID');value=value.slice(parameter.prefix.length);if(!value)throw new Error('GUPSHUP_TEMPLATE_PARAMETER_MISSING');}if(typeof parameter!=='string'&&typeof parameter.prepend==='string')value=parameter.prepend+value;return value;});}
async function handleGupshupWebhook(req:Request){
 const raw=await req.text();
 const supplied=String(req.headers.get('x-gupshup-webhook-token')||'').trim();
 const expected=required('GUPSHUP_WEBHOOK_SECRET');
 if(!supplied||supplied.length!==expected.length)return new Response(null,{status:401,headers:{'Cache-Control':'no-store'}});
 let mismatch=0;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^supplied.charCodeAt(i);
 if(mismatch!==0)return new Response(null,{status:401,headers:{'Cache-Control':'no-store'}});
 let event:any;try{event=JSON.parse(raw)}catch{return new Response(null,{status:400,headers:{'Cache-Control':'no-store'}})}
 if(String(event?.app||'')&&String(event.app)!==required('GUPSHUP_APP_NAME'))return new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
 const inbound=gupshupInbound(event);
 if(inbound){
  const db=service(),fingerprint=await sha256Hex(raw+'|inbound|'+inbound.id);
  const recorded=await db.schema('platform').rpc('communication_provider_gateway',{p_operation:'record_inbound',p_args:{provider:'gupshup',providerMessageId:inbound.id,providerEventId:inbound.providerEventId,source:inbound.source,messageType:inbound.messageType,body:inbound.body,providerTimestamp:inbound.timestamp,metadata:inbound.metadata,billing:inbound.billing,payloadFingerprint:fingerprint}});
  if(recorded.error){console.error(JSON.stringify({code:'GUPSHUP_INBOUND_PERSIST_FAILED'}));return new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'5'}})}
  return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}});
 }
 const billingEvents:Array<{id:string;billable:boolean|null;category:string;pricingType:string;billingSource:string}>=[];
 if(String(event?.type||'')==='billing-event'){
  const deductions=event?.payload?.deductions&&typeof event.payload.deductions==='object'?event.payload.deductions:{};
  const references=event?.payload?.references&&typeof event.payload.references==='object'?event.payload.references:{};
  const id=String(references.gsId||references.gs_id||references.id||'').trim();
  if(id)billingEvents.push({id,billable:typeof deductions.billable==='boolean'?deductions.billable:null,category:String(deductions.category||deductions.conversationType||'').trim(),pricingType:String(deductions.type||'').trim(),billingSource:String(deductions.source||'').trim()});
 }else if(Array.isArray(event?.entry)){
  const expectedAppId=String(Deno.env.get('GUPSHUP_APP_ID')||'').trim();
  if(expectedAppId&&String(event?.gs_app_id||'')!==expectedAppId)return new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
  for(const entry of event.entry)for(const change of Array.isArray(entry?.changes)?entry.changes:[]){
   if(String(change?.field||'')!=='billing-event')continue;
   const billing=change?.value?.billing&&typeof change.value.billing==='object'?change.value.billing:{};
   const deductions=billing?.deductions&&typeof billing.deductions==='object'?billing.deductions:{};
   const references=billing?.references&&typeof billing.references==='object'?billing.references:{};
   const id=String(references.gs_id||references.gsId||references.id||'').trim();
   if(id)billingEvents.push({id,billable:typeof deductions.billable==='boolean'?deductions.billable:null,category:String(deductions.category||deductions.conversation_type||'').trim(),pricingType:String(deductions.type||'').trim(),billingSource:String(deductions.source||'').trim()});
  }
 }
 if(billingEvents.length){
  const db=service();
  for(const item of billingEvents){
   const fingerprint=await sha256Hex(raw+'|billing|'+item.id+'|'+item.category+'|'+item.pricingType+'|'+String(item.billable));
   const result=await db.schema('platform').rpc('communication_provider_gateway',{p_operation:'record_billing',p_args:{providerMessageId:item.id,billable:item.billable,category:item.category,pricingType:item.pricingType,billingSource:item.billingSource,payloadFingerprint:fingerprint}});
   if(result.error){console.error(JSON.stringify({code:'GUPSHUP_BILLING_PERSIST_FAILED'}));return new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'5'}})}
  }
  return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}});
 }
 const receipts:Array<{id:string;status:string;timestamp:string;errorCode:string}>=[];
 if(String(event?.type||'')==='message-event'){
  if(String(event?.app||'')!==required('GUPSHUP_APP_NAME'))return new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
  const item=event?.payload&&typeof event.payload==='object'?event.payload:{};
  const status=String(item.type||'').toLowerCase();
  if(['sent','delivered','read','failed'].includes(status)){
   const id=String(item.gsId||item.id||'').trim();
   const nestedTs=String(item.payload?.ts||'').trim(),outerTs=String(event.timestamp||'').trim();
   const rawTs=nestedTs||outerTs,number=Number(rawTs);
   const timestamp=Number.isFinite(number)&&number>0?new Date(number<(1e12)?number*1000:number).toISOString():'';
   const errorCode=status==='failed'?[item.payload?.code,item.payload?.reason,item.code,item.reason].filter(Boolean).map(String).join(': ').slice(0,240):'';
   if(id)receipts.push({id,status,timestamp,errorCode});
  }
 }else if(Array.isArray(event?.entry)){
  const expectedAppId=String(Deno.env.get('GUPSHUP_APP_ID')||'').trim();
  if(expectedAppId&&String(event?.gs_app_id||'')!==expectedAppId)return new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
  for(const entry of event.entry)for(const change of Array.isArray(entry?.changes)?entry.changes:[])for(const item of Array.isArray(change?.value?.statuses)?change.value.statuses:[]){
   const status=String(item?.status||'').toLowerCase();
   if(!['sent','delivered','read','failed'].includes(status))continue;
   const id=String(item?.gs_id||item?.gsId||item?.id||'').trim(),number=Number(item?.timestamp||'');
   const timestamp=Number.isFinite(number)&&number>0?new Date(number<(1e12)?number*1000:number).toISOString():'';
   const errorCode=status==='failed'?(Array.isArray(item?.errors)?item.errors:[]).map((e:any)=>[e?.code,e?.title,e?.message].filter(Boolean).join(': ')).filter(Boolean).join('; ').slice(0,240):'';
   if(id)receipts.push({id,status,timestamp,errorCode});
  }
 }
 if(!receipts.length)return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}});
 const db=service();let unlinked=0;
 for(const receipt of receipts){
  const fingerprint=await sha256Hex(raw+'|'+receipt.id+'|'+receipt.status+'|'+receipt.timestamp);
  const result=await db.schema('platform').rpc('notification_gateway',{p_operation:'record_provider_receipt',p_args:{providerMessageId:receipt.id,providerStatus:receipt.status,providerTimestamp:receipt.timestamp,errorCode:receipt.errorCode,payloadFingerprint:fingerprint}});
  if(result.error){
   if(String(result.error.code||'')==='P0002'){
    unlinked++;
    console.info(JSON.stringify({code:'GUPSHUP_WEBHOOK_UNLINKED_MESSAGE',providerStatus:receipt.status,providerErrorCode:receipt.errorCode||null}));
    continue;
   }
   console.error(JSON.stringify({code:'GUPSHUP_WEBHOOK_RECEIPT_FAILED',providerStatus:receipt.status}));
   return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
  }
 }
 // Process every known receipt in a batched callback before asking Gupshup to
 // retry unresolved IDs. Replayed known receipts are idempotent by fingerprint.
 if(unlinked)return new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'5'}});
 return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}});
}
async function sendGupshupTest(){
 const apiKey=required('GUPSHUP_API_KEY');
 const source=required('GUPSHUP_SOURCE_PHONE_NUMBER').replace(/[^0-9]/g, '');
 const appName=required('GUPSHUP_APP_NAME');
 const destination=required('GUPSHUP_TEST_DESTINATION').replace(/[^0-9]/g, '');
 if(!/^20[0-9]{10}$/.test(source)||!/^20[0-9]{10}$/.test(destination))throw new Error('GUPSHUP_TEST_PHONE_CONFIG_INVALID');
 const form=new URLSearchParams();
 form.set('channel','whatsapp');form.set('source',source);form.set('destination',destination);form.set('src.name',appName);
 form.set('message',JSON.stringify({type:'text',text:'مرحباً! هذه رسالة اختبار من نظام إدارة المؤتمرات – إرسالية اصنع فرق ❤️'}));
 const response=await fetch('https://api.gupshup.io/wa/api/v1/msg',{method:'POST',headers:{apikey:apiKey,'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()});
 const raw=await response.text();let payload:any=null;try{payload=JSON.parse(raw)}catch{}
 if(!response.ok||String(payload?.status||'').toLowerCase()!=='submitted'||!payload?.messageId){
  console.error(JSON.stringify({code:'GUPSHUP_TEST_SEND_REJECTED',httpStatus:response.status,providerCode:payload?.code||null}));
  throw new Error('GUPSHUP_TEST_SEND_REJECTED');
 }
 return {status:'submitted',providerMessageId:String(payload.messageId),destination};
}
async function sendGupshup(db:any){
 if(String(Deno.env.get('GUPSHUP_ENABLED')||'').trim().toLowerCase()!=='true')return {claimed:0,sent:0,failed:0,uncertain:0};
 const apiKey=required('GUPSHUP_API_KEY'),source=required('GUPSHUP_SOURCE_PHONE_NUMBER').replace(/[^0-9]/g,''),appName=required('GUPSHUP_APP_NAME'),map=templateMap(),purposes=Object.keys(map);
 if(!/^20[0-9]{10}$/.test(source)||!purposes.length)throw new Error('GUPSHUP_SENDER_CONFIG_INVALID');
 const pending=await db.schema('platform').rpc('notification_gateway',{p_operation:'claim_external',p_args:{channel:'whatsapp',limit:100,messagePurposes:purposes}});if(pending.error)throw pending.error;
 const deliveries=Array.isArray(pending.data)?pending.data:[];let sent=0,failed=0,uncertain=0;
 for(const item of deliveries){
  let status='failed',errorCode='',providerMessageId='',requestStarted=false,responseReceived=false,submissionUncertain=false;
  let providerResponse:{httpStatus?:number;description?:string}={};
  try{
   const cfg=map[String(item.messagePurpose||'')];if(!cfg?.id)throw new Error('GUPSHUP_TEMPLATE_CONFIG_MISSING');
   const params=gupshupTemplateParams(item,cfg);
   const form=new URLSearchParams();form.set('channel','whatsapp');form.set('source',source);form.set('destination',String(item.destination||'').replace(/[^0-9]/g,''));form.set('src.name',appName);form.set('template',JSON.stringify({id:cfg.id,params}));
   if(cfg.media){
    if(!['image','video','document'].includes(cfg.media.type)||!cfg.media.key)throw new Error('GUPSHUP_TEMPLATE_MEDIA_CONFIG_INVALID');
    const path=String(item.draftRenderData?.[cfg.media.key]??'').trim();if(!path||path.startsWith('/')||path.split('/').includes('..'))throw new Error('GUPSHUP_TEMPLATE_MEDIA_MISSING');
    const bucket=String(cfg.media.bucket||'public-registration-invites').trim(),mediaUrl=String(db.storage.from(bucket).getPublicUrl(path).data?.publicUrl||'');
    if(!mediaUrl.startsWith('https://'))throw new Error('GUPSHUP_TEMPLATE_MEDIA_URL_INVALID');
    form.set('message',JSON.stringify({type:cfg.media.type,[cfg.media.type]:{link:mediaUrl}}));
   }
   requestStarted=true;
   const res=await fetch('https://api.gupshup.io/wa/api/v1/template/msg',{method:'POST',headers:{apikey:apiKey,'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()});
   responseReceived=true;const raw=await res.text();let out:any=null;try{out=JSON.parse(raw)}catch{}
   providerResponse={httpStatus:res.status,description:String(out?.message||out?.error?.message||'').slice(0,1000)};
   if(!res.ok||String(out?.status||'').toLowerCase()!=='submitted'||!out?.messageId){
    errorCode=String(out?.code||out?.message||res.status||'GUPSHUP_SEND_REJECTED');
    if(res.status>=500||res.ok&&!out?.messageId){submissionUncertain=true;errorCode='WHATSAPP_SUBMISSION_UNCERTAIN';}
    throw new Error('GUPSHUP_PROVIDER_REJECTED');
   }
   providerMessageId=String(out.messageId);status='sent';sent++;
  }catch(error){
   if(requestStarted&&!responseReceived){submissionUncertain=true;errorCode='WHATSAPP_SUBMISSION_UNCERTAIN';}
   else if(!errorCode)errorCode=String((error as {message?:unknown})?.message||'GUPSHUP_SEND_FAILED');
   if(submissionUncertain){status='submission_uncertain';uncertain++;}else failed++;
  }
  const marked=await db.schema('platform').rpc('notification_gateway',{p_operation:'mark_external',p_args:{deliveryId:item.deliveryId,leaseToken:item.leaseToken,status,errorCode,providerMessageId,providerResponse}});
  if(marked.error)console.error(JSON.stringify({code:'PLATFORM_NOTIFICATION_EXTERNAL_MARK_FAILED',deliveryId:item.deliveryId}));
 }
 return {claimed:deliveries.length,sent,failed,uncertain};
}
async function sendGupshupCustomerService(db:any){
 if(String(Deno.env.get('GUPSHUP_ENABLED')||'').trim().toLowerCase()!=='true')return {claimed:0,sent:0,failed:0,uncertain:0};
 const apiKey=required('GUPSHUP_API_KEY'),source=required('GUPSHUP_SOURCE_PHONE_NUMBER').replace(/[^0-9]/g,''),appName=required('GUPSHUP_APP_NAME');
 const pending=await db.schema('platform').rpc('communication_provider_gateway',{p_operation:'claim_customer_service',p_args:{limit:100}});if(pending.error)throw pending.error;
 const deliveries=Array.isArray(pending.data)?pending.data:[];let sent=0,failed=0,uncertain=0;
 for(const item of deliveries){let status='failed',errorCode='',providerMessageId='',requestStarted=false,responseReceived=false;let providerResponse:{httpStatus?:number;description?:string}={};
  try{const form=new URLSearchParams();form.set('channel','whatsapp');form.set('source',source);form.set('destination',String(item.destination||'').replace(/[^0-9]/g,''));form.set('src.name',appName);form.set('message',JSON.stringify({type:'text',text:String(item.body||'')}));requestStarted=true;const res=await fetch('https://api.gupshup.io/wa/api/v1/msg',{method:'POST',headers:{apikey:apiKey,'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()});responseReceived=true;const raw=await res.text();let out:any=null;try{out=JSON.parse(raw)}catch{}providerResponse={httpStatus:res.status,description:String(out?.message||out?.error?.message||'').slice(0,1000)};if(!res.ok||String(out?.status||'').toLowerCase()!=='submitted'||!out?.messageId){errorCode=String(out?.code||out?.message||res.status||'GUPSHUP_SEND_REJECTED');if(res.status>=500||res.ok&&!out?.messageId){status='submission_uncertain';errorCode='WHATSAPP_SUBMISSION_UNCERTAIN';uncertain++;}else failed++;}else{providerMessageId=String(out.messageId);status='sent';sent++;}}
  catch(error){status=requestStarted&&!responseReceived?'submission_uncertain':'failed';errorCode=status==='submission_uncertain'?'WHATSAPP_SUBMISSION_UNCERTAIN':String((error as {message?:unknown})?.message||'GUPSHUP_SEND_FAILED');status==='submission_uncertain'?uncertain++:failed++;}
  const marked=await db.schema('platform').rpc('communication_provider_gateway',{p_operation:'mark_customer_service',p_args:{deliveryId:item.deliveryId,leaseToken:item.leaseToken,status,errorCode,providerMessageId,providerResponse}});if(marked.error)console.error(JSON.stringify({code:'PLATFORM_CUSTOMER_SERVICE_MARK_FAILED',deliveryId:item.deliveryId}));
 }
 return {claimed:deliveries.length,sent,failed,uncertain};
}
Deno.serve(async req=>{if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});try{
 const url=new URL(req.url);
 if(req.method==='POST'&&req.headers.has('x-gupshup-webhook-token'))return await handleGupshupWebhook(req);
 if(req.method==='GET'){if(req.headers.get('Origin')!==ORIGIN)throw new Error('PLATFORM_NOTIFICATION_ORIGIN_DENIED');return json(200,{ok:true,data:{vapidPublicKey:required('PLATFORM_WEB_PUSH_VAPID_PUBLIC_KEY')}})}
 if(req.method!=='POST')return json(405,{ok:false,error:{code:'METHOD_NOT_ALLOWED'}});
 const body=await req.json();if(body?.operation==='gupshup_test'){const internalKey=JSON.parse(required('SUPABASE_SECRET_KEYS'))['default'];const suppliedInternalKey=String(req.headers.get('apikey')||'').trim();if(!internalKey||!suppliedInternalKey||suppliedInternalKey!==internalKey)throw new Error('PLATFORM_NOTIFICATION_BACKEND_REQUIRED');const result=await sendGupshupTest();return json(200,{ok:true,data:result});}
 const serviceKey=JSON.parse(required('SUPABASE_SECRET_KEYS'))['default'];if(!serviceKey)throw new Error('MISSING_SUPABASE_SECRET_KEYS');const apiKey=String(req.headers.get('apikey')||'').trim();if(apiKey!==serviceKey)throw new Error('PLATFORM_NOTIFICATION_BACKEND_REQUIRED');if(!body||!['emit','flush'].includes(String(body.operation||''))||(body.operation==='emit'&&(!body.event||typeof body.event!=='object')))throw new Error('PLATFORM_NOTIFICATION_ARGUMENT_INVALID');
 const db=service();let queued:any=null;if(body.operation==='emit'){queued=await db.schema('platform').rpc('notification_gateway',{p_operation:'enqueue',p_args:body.event});if(queued.error)throw queued.error}
 const staged=await db.schema('platform').rpc('dispatch_notification_outbox',{p_limit:100});if(staged.error)throw staged.error;
 const pending=await db.schema('platform').rpc('notification_gateway',{p_operation:'claim',p_args:{limit:100}});if(pending.error)throw pending.error;
 const deliveries=Array.isArray(pending.data)?pending.data:[];if(deliveries.length)webpush.setVapidDetails(required('PLATFORM_WEB_PUSH_VAPID_SUBJECT'),required('PLATFORM_WEB_PUSH_VAPID_PUBLIC_KEY'),required('PLATFORM_WEB_PUSH_VAPID_PRIVATE_KEY'));
 let sent=0,failed=0;for(const item of deliveries){let status='sent',errorCode='';try{await webpush.sendNotification({endpoint:item.endpoint,keys:{p256dh:item.p256dh,auth:item.auth}},JSON.stringify({notificationEventId:item.notificationEventId,title:item.title,body:item.body,url:(()=>{const target=String(item.targetUrl||'./');if(item.audience==='applicant')return target;const separator=target.includes('?')?'&':'?';return target+separator+'notificationOpen='+encodeURIComponent(String(item.notificationEventId||''))})(),type:item.eventType}),{TTL:86400,urgency:'high'});sent++}catch(error){const code=Number((error as {statusCode?:number}).statusCode||0);status=code===404||code===410?'expired':'failed';errorCode=code?String(code):'WEB_PUSH_SEND_FAILED';failed++}const marked=await db.schema('platform').rpc('notification_gateway',{p_operation:'mark',p_args:{deliveryId:item.deliveryId,leaseToken:item.leaseToken,status,errorCode}});if(marked.error)console.error(JSON.stringify({code:'PLATFORM_NOTIFICATION_MARK_FAILED',deliveryId:item.deliveryId}))}
 const whatsapp=await sendGupshup(db),customerService=await sendGupshupCustomerService(db);
 return json(200,{ok:true,data:{notificationEventId:queued?.data?.notificationEventId||null,staged:staged.data||null,sent,failed,gupshup:whatsapp,customerService}});
 }catch(error){const raw=String((error as {message?:unknown})?.message||error||'');const code=/^[A-Z][A-Z0-9_]{2,95}$/.test(raw)?raw:'PLATFORM_NOTIFICATION_FAILED';console.error(JSON.stringify({code,timestamp:new Date().toISOString()}));return json(code==='PLATFORM_NOTIFICATION_BACKEND_REQUIRED'?403:code.startsWith('MISSING_')?503:422,{ok:false,error:{code}})}});
