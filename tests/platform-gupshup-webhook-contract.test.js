const fs=require('fs'),assert=require('assert');
const edge=fs.readFileSync('supabase/functions/platform-notifications/index.ts','utf8');
[
 "async function handleGupshupWebhook(req:Request)",
 "required('GUPSHUP_WEBHOOK_SECRET')",
 "x-gupshup-webhook-token",
 "String(event?.app||'')!==required('GUPSHUP_APP_NAME')",
 "item.gsId||item.id",
 "providerStatus:status",
 "p_operation:'record_provider_receipt'",
 "if(req.method==='POST'&&req.headers.has('x-hub-signature-256'))return await handleMetaWebhook(req)",
 "if(req.method==='POST'&&req.headers.has('x-gupshup-webhook-token'))return await handleGupshupWebhook(req)"
].forEach(contract=>assert.ok(edge.includes(contract),'missing Gupshup webhook contract: '+contract));
console.log('platform Gupshup webhook contract: PASS');
