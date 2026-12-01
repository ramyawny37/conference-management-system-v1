import { createClient } from '@supabase/supabase-js';import * as webpush from 'web-push';
const ORIGIN='https://ramyawny37.github.io',cors={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'content-type, apikey','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Vary':'Origin'};
function required(name:string){const v=String(Deno.env.get(name)||'').trim();if(!v)throw new Error('MISSING_'+name);return v}
function json(status:number,body:unknown){return new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}})}
function service(){const key=JSON.parse(required('SUPABASE_SECRET_KEYS'))['default'];if(!key)throw new Error('MISSING_SUPABASE_SECRET_KEYS');return createClient(required('SUPABASE_URL'),required('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}})}
async function sha256Hex(value:string){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function validMetaSignature(raw:string,signature:string){if(!signature.startsWith('sha256='))return false;const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(required('META_WHATSAPP_APP_SECRET')),{name:'HMAC',hash:'SHA-256'},false,['sign']);const mac=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw));const expected='sha256='+[...new Uint8Array(mac)].map(x=>x.toString(16).padStart(2,'0')).join('');if(expected.length!==signature.length)return false;let diff=0;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^signature.charCodeAt(i);return diff===0}
type TemplateConfig={name:string;language:string;bodyKeys?:string[]};
function templateMap(){const parsed=JSON.parse(required('META_WHATSAPP_TEMPLATE_MAP'));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('META_WHATSAPP_TEMPLATE_MAP_INVALID');return parsed as Record<string,TemplateConfig>}
async function handleMetaWebhook(req:Request){
 const raw=await req.text();if(!await validMetaSignature(raw,String(req.headers.get('x-hub-signature-256')||'')))return json(403,{ok:false,error:{code:'META_WHATSAPP_SIGNATURE_INVALID'}});
 let payload:any;try{payload=JSON.parse(raw)}catch{return json(400,{ok:false,error:{code:'META_WHATSAPP_WEBHOOK_INVALID'}})}
 const db=service();let recorded=0,ignored=0;
 for(const entry of Array.isArray(payload?.entry)?payload.entry:[])for(const change of Array.isArray(entry?.changes)?entry.changes:[])for(const s of Array.isArray(change?.value?.statuses)?change.value.statuses:[]){
  const providerMessageId=String(s?.id||'').trim(),providerStatus=String(s?.status||'').trim();if(!providerMessageId||!['sent','delivered','read','failed'].includes(providerStatus)){ignored++;continue}
  const ts=String(s?.timestamp||'').trim(),providerTimestamp=/^\d+$/.test(ts)?new Date(Number(ts)*1000).toISOString():'',errorCode=String(s?.errors?.[0]?.code||'');
  const fingerprint=await sha256Hex(raw+'|'+providerMessageId+'|'+providerStatus+'|'+ts);
  const r=await db.schema('platform').rpc('notification_gateway',{p_operation:'record_provider_receipt',p_args:{providerMessageId,providerStatus,providerTimestamp,errorCode,payloadFingerprint:fingerprint}});
  if(r.error){if(String(r.error.code||'')==='P0002')return json(503,{ok:false,error:{code:'META_WHATSAPP_RECEIPT_NOT_LINKED'}});throw r.error}recorded++;
 }
 return json(200,{ok:true,data:{recorded,ignored}});
}
async function sendWhatsapp(db:any){
 if(String(Deno.env.get('META_WHATSAPP_ENABLED')||'').trim().toLowerCase()!=='true')return {claimed:0,sent:0,failed:0};
 const token=required('META_WHATSAPP_ACCESS_TOKEN'),phoneId=required('META_WHATSAPP_PHONE_NUMBER_ID'),version=required('META_WHATSAPP_GRAPH_VERSION'),map=templateMap(),purposes=Object.keys(map);
 if(!purposes.length)throw new Error('META_WHATSAPP_TEMPLATE_MAP_INVALID');
 const pending=await db.schema('platform').rpc('notification_gateway',{p_operation:'claim_external',p_args:{channel:'whatsapp',limit:100,messagePurposes:purposes}});if(pending.error)throw pending.error;
 const deliveries=Array.isArray(pending.data)?pending.data:[];let sent=0,failed=0;
 for(const item of deliveries){let status='failed',errorCode='',providerMessageId='';try{
   const cfg=map[String(item.messagePurpose||'')];if(!cfg?.name||!cfg?.language)throw new Error('META_WHATSAPP_TEMPLATE_CONFIG_INVALID');
   const bodyKeys=Array.isArray(cfg.bodyKeys)?cfg.bodyKeys:[],params=bodyKeys.map(k=>({type:'text',text:String(item.draftRenderData?.[k]??'')}));
   const template:any={name:cfg.name,language:{code:cfg.language}};if(params.length)template.components=[{type:'body',parameters:params}];
   const res=await fetch('https://graph.facebook.com/'+encodeURIComponent(version)+'/'+encodeURIComponent(phoneId)+'/messages',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:String(item.destination||'').replace(/^\+/,''),type:'template',template})});
   const out=await res.json().catch(()=>({}));providerMessageId=String(out?.messages?.[0]?.id||'');if(!res.ok||!providerMessageId){errorCode=String(out?.error?.code||res.status||'META_WHATSAPP_SEND_FAILED');throw new Error('META_WHATSAPP_PROVIDER_REJECTED')}status='sent';sent++;
  }catch(error){if(!errorCode)errorCode=String((error as {message?:unknown})?.message||'META_WHATSAPP_SEND_FAILED');failed++}
  const marked=await db.schema('platform').rpc('notification_gateway',{p_operation:'mark_external',p_args:{deliveryId:item.deliveryId,leaseToken:item.leaseToken,status,errorCode,providerMessageId}});if(marked.error)console.error(JSON.stringify({code:'PLATFORM_NOTIFICATION_EXTERNAL_MARK_FAILED',deliveryId:item.deliveryId}));
 }
 return {claimed:deliveries.length,sent,failed};
}
Deno.serve(async req=>{if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});try{
 const url=new URL(req.url);
 if(req.method==='GET'&&url.searchParams.get('hub.mode')==='subscribe'){const token=url.searchParams.get('hub.verify_token')||'',challenge=url.searchParams.get('hub.challenge')||'';if(token!==required('META_WHATSAPP_VERIFY_TOKEN'))return new Response('Forbidden',{status:403,headers:{'Cache-Control':'no-store'}});return new Response(challenge,{status:200,headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})}
 if(req.method==='POST'&&req.headers.has('x-hub-signature-256'))return await handleMetaWebhook(req);
 if(req.method==='GET'){if(req.headers.get('Origin')!==ORIGIN)throw new Error('PLATFORM_NOTIFICATION_ORIGIN_DENIED');return json(200,{ok:true,data:{vapidPublicKey:required('PLATFORM_WEB_PUSH_VAPID_PUBLIC_KEY')}})}
 if(req.method!=='POST')return json(405,{ok:false,error:{code:'METHOD_NOT_ALLOWED'}});
 const serviceKey=JSON.parse(required('SUPABASE_SECRET_KEYS'))['default'];if(!serviceKey)throw new Error('MISSING_SUPABASE_SECRET_KEYS');const apiKey=String(req.headers.get('apikey')||'').trim();if(apiKey!==serviceKey)throw new Error('PLATFORM_NOTIFICATION_BACKEND_REQUIRED');
 const body=await req.json();if(!body||!['emit','flush'].includes(String(body.operation||''))||(body.operation==='emit'&&(!body.event||typeof body.event!=='object')))throw new Error('PLATFORM_NOTIFICATION_ARGUMENT_INVALID');
 const db=service();let queued:any=null;if(body.operation==='emit'){queued=await db.schema('platform').rpc('notification_gateway',{p_operation:'enqueue',p_args:body.event});if(queued.error)throw queued.error}
 const staged=await db.schema('platform').rpc('dispatch_notification_outbox',{p_limit:100});if(staged.error)throw staged.error;
 const pending=await db.schema('platform').rpc('notification_gateway',{p_operation:'claim',p_args:{limit:100}});if(pending.error)throw pending.error;
 const deliveries=Array.isArray(pending.data)?pending.data:[];if(deliveries.length)webpush.setVapidDetails(required('PLATFORM_WEB_PUSH_VAPID_SUBJECT'),required('PLATFORM_WEB_PUSH_VAPID_PUBLIC_KEY'),required('PLATFORM_WEB_PUSH_VAPID_PRIVATE_KEY'));
 let sent=0,failed=0;for(const item of deliveries){let status='sent',errorCode='';try{await webpush.sendNotification({endpoint:item.endpoint,keys:{p256dh:item.p256dh,auth:item.auth}},JSON.stringify({notificationEventId:item.notificationEventId,title:item.title,body:item.body,url:(()=>{const target=String(item.targetUrl||'./');if(item.audience==='applicant')return target;const separator=target.includes('?')?'&':'?';return target+separator+'notificationOpen='+encodeURIComponent(String(item.notificationEventId||''))})(),type:item.eventType}),{TTL:86400,urgency:'high'});sent++}catch(error){const code=Number((error as {statusCode?:number}).statusCode||0);status=code===404||code===410?'expired':'failed';errorCode=code?String(code):'WEB_PUSH_SEND_FAILED';failed++}const marked=await db.schema('platform').rpc('notification_gateway',{p_operation:'mark',p_args:{deliveryId:item.deliveryId,leaseToken:item.leaseToken,status,errorCode}});if(marked.error)console.error(JSON.stringify({code:'PLATFORM_NOTIFICATION_MARK_FAILED',deliveryId:item.deliveryId}))}
 const whatsapp=await sendWhatsapp(db);
 return json(200,{ok:true,data:{notificationEventId:queued?.data?.notificationEventId||null,staged:staged.data||null,sent,failed,whatsapp}});
 }catch(error){const raw=String((error as {message?:unknown})?.message||error||'');const code=/^[A-Z][A-Z0-9_]{2,95}$/.test(raw)?raw:'PLATFORM_NOTIFICATION_FAILED';console.error(JSON.stringify({code,timestamp:new Date().toISOString()}));return json(code==='PLATFORM_NOTIFICATION_BACKEND_REQUIRED'?403:code.startsWith('MISSING_')?503:422,{ok:false,error:{code}})}});