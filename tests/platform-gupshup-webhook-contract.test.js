const fs=require('fs'),assert=require('assert');
const edge=fs.readFileSync('supabase/functions/platform-notifications/index.ts','utf8');
[
 "async function handleGupshupWebhook(req:Request)",
 "required('GUPSHUP_WEBHOOK_SECRET')",
 "x-gupshup-webhook-token",
 "String(event?.app||'')!==required('GUPSHUP_APP_NAME')",
 "item.gsId||item.id",
 "item?.gs_id||item?.gsId||item?.id",
 "Array.isArray(event?.entry)",
 "Array.isArray(change?.value?.statuses)",
 "GUPSHUP_APP_ID",
 "providerStatus:receipt.status",
 "p_operation:'record_provider_receipt'",
 "return new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'5'}});",
 "if(req.method==='POST'&&req.headers.has('x-gupshup-webhook-token'))return await handleGupshupWebhook(req)"
].forEach(contract=>assert.ok(edge.includes(contract),'missing Gupshup webhook contract: '+contract));
assert.ok(edge.includes("const rawTs=nestedTs||outerTs,number=Number(rawTs);"),'Gupshup V2 timestamps must parse seconds/milliseconds');
assert.ok(edge.includes("const timestamp=Number.isFinite(number)&&number>0?new Date(number<(1e12)?number*1000:number).toISOString():'';"),'Gupshup V3 timestamps must parse seconds/milliseconds');
assert.doesNotMatch(edge,/x-hub-signature-256|META_WHATSAPP/);
console.log('Gupshup webhook contract: PASS');
