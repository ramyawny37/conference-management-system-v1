const fs=require('fs'),assert=require('assert');const s=fs.readFileSync('supabase/functions/platform-notifications/index.ts','utf8');assert.match(s,/META_WHATSAPP_ENABLED/);assert.match(s,/claim_external/);assert.match(s,/messagePurposes:purposes/);assert.match(s,/mark_external/);assert.match(s,/providerMessageId/);assert.match(s,/hub\.verify_token/);assert.match(s,/x-hub-signature-256/);assert.match(s,/META_WHATSAPP_APP_SECRET/);assert.match(s,/record_provider_receipt/);assert.match(s,/META_WHATSAPP_TEMPLATE_MAP/);assert.match(s,/META_WHATSAPP_PHONE_NUMBER_ID/);assert.match(s,/https:\/\/graph\.facebook\.com\//);assert.match(s,/headers:\{Authorization:'Bearer '\+token,'Content-Type':'application\/json'\}/);assert.doesNotMatch(s,/8500aa2a-f805-4b02-81d0-24865b429eb2/);console.log('whatsapp adapter contract passed');
assert.match(s,/header\?:\{type:'image'\|'document';key:string;bucket\?:string\}/);
assert.match(s,/urlButtons\?:Array/);
assert.match(s,/getPublicUrl\(mediaPath\)/);
assert.match(s,/sub_type:'url'/);
assert.match(s,/META_WHATSAPP_SUBMISSION_UNCERTAIN/);
assert.match(s,/uncertain\+\+/);
console.log('whatsapp media and uncertainty contract passed');
