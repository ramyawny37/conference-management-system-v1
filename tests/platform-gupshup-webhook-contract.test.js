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
 "if(String(result.error.code||'')==='P0002'){console.info(JSON.stringify({code:'GUPSHUP_WEBHOOK_UNLINKED_MESSAGE',providerStatus:status}));return new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'5'}});}",
 "if(req.method==='POST'&&req.headers.has('x-hub-signature-256'))return await handleMetaWebhook(req)",
 "if(req.method==='POST'&&req.headers.has('x-gupshup-webhook-token'))return await handleGupshupWebhook(req)"
].forEach(contract=>assert.ok(edge.includes(contract),'missing Gupshup webhook contract: '+contract));
assert.ok(edge.includes("const timestamp=/^\\d+$/.test(nestedTs)?new Date(Number(nestedTs)*1000).toISOString():/^\\d+$/.test(outerTs)?new Date(Number(outerTs)).toISOString():'';"),'Gupshup webhook timestamps must parse seconds/milliseconds');
console.log('platform Gupshup webhook contract: PASS');
