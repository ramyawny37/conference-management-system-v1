'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('supabase/functions/platform-notifications/index.ts','utf8');
// Execute the actual adapter body; erase only its four TypeScript annotations.
const adapter = source.slice(source.indexOf('async function sendGupshup(db:'), source.indexOf('async function sendGupshupCustomerService(db:'))
  .replace('db:any','db').replace(':{httpStatus?:number;description?:string}','')
  .replace('out:any','out').replace(' as {message?:unknown}','');
async function run(response, throws = false) {
  const calls = [], forms = [];
  const item = {deliveryId:'delivery-fixture',leaseToken:'lease-fixture',messagePurpose:'invitation.manual',destination:'201000000000',draftRenderData:{image:'fixture.png'}};
  const db = {schema:()=>({rpc:async(name,args)=>{calls.push(args);return args.p_operation==='claim_external'?{data:[item]}:{data:{}};}}),storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:'https://example.invalid/fixture.png'}})})}};
  const sandbox = {URLSearchParams,console,Deno:{env:{get:()=> 'true'}},required:name=>name==='GUPSHUP_SOURCE_PHONE_NUMBER'?'201000000001':'fixture',templateMap:()=>({'invitation.manual':{id:'approved-template',media:{type:'image',key:'image'}}}),gupshupTemplateParams:()=>['نص الدعوة','registration-id'],fetch:async(url,options)=>{forms.push(new URLSearchParams(options.body));if(throws)throw Error('network interrupted');return {ok:response.httpStatus<400,status:response.httpStatus,text:async()=>JSON.stringify(response.body)};}};
  const send = vm.runInNewContext(adapter+';sendGupshup',sandbox);
  const result=await send(db);
  assert.equal(calls.length,2,'exactly one claim and one mark');
  assert.equal(calls[1].p_operation,'mark_external');
  assert.equal(calls[1].p_args.deliveryId,item.deliveryId);
  assert.equal(calls[1].p_args.leaseToken,item.leaseToken);
  return {result,mark:calls[1].p_args,form:forms[0]};
}
test('accepted WhatsApp preserves template, image, parameters and provider identity without claiming delivery',async()=>{
  const {result,mark,form}=await run({httpStatus:202,body:{status:'submitted',messageId:'provider-fixture'}});
  assert.equal(result.sent,1);assert.equal(mark.status,'sent');assert.equal(mark.providerMessageId,'provider-fixture');
  assert.deepEqual(JSON.parse(form.get('template')),{id:'approved-template',params:['نص الدعوة','registration-id']});
  assert.deepEqual(JSON.parse(form.get('message')),{type:'image',image:{link:'https://example.invalid/fixture.png'}});
  assert.equal(mark.providerResponse.httpStatus,202);
});
for(const code of [132018,131000,131049]) test('rejection records code '+code+' and safe provider detail',async()=>{
  const {mark}=await run({httpStatus:400,body:{status:'error',code,message:'fixture rejection'}});
  assert.equal(mark.status,'failed');assert.equal(mark.errorCode,String(code));assert.equal(mark.providerResponse.description,'fixture rejection');
});
test('transport and ambiguous server responses remain uncertain, never marked failed for blind retry',async()=>{
  for(const [response,throws] of [[{httpStatus:503,body:{}},false],[{httpStatus:202,body:{status:'submitted'}},false],[{},true]]) {
    const {mark}=await run(response,throws);assert.equal(mark.status,'submission_uncertain');assert.equal(mark.errorCode,'WHATSAPP_SUBMISSION_UNCERTAIN');
  }
});
