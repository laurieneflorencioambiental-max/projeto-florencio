import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHmac} from 'node:crypto';
import {handleSparkReceipt,readSparkReceipt} from '../lib/spark-receipt.mjs';

const now=Date.parse('2026-12-18T17:20:00Z');
const sender='15550102000';
const run='abcdef012345';
const secret='09ab'.repeat(8);
const verify='sample-token-used-only-by-offline-tests';
const event=body=>({object:'whatsapp_business_account',entry:[{id:'1177893114843156',changes:[{field:'messages',value:{
 messaging_product:'whatsapp',metadata:{phone_number_id:'1432881259912328'},
 messages:[{from:sender,id:'wamid.fixture',timestamp:String(now/1000),type:'text',text:{body:body??'TESTE SPARK '+run}}],
}}]}]});
const url='https://preview.invalid/api/whatsapp/spark-webhook';
const oidc='offline.subject.signature';
const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/whatsapp-embedded-signup',WHATSAPP_SPARK_INGRESS_ENABLED:'true',WHATSAPP_SPARK_INGRESS_UNTIL:'2026-12-18T17:35:00Z',WHATSAPP_SPARK_INGRESS_RUN:run,WHATSAPP_SPARK_INGRESS_VERIFY_TOKEN:verify,WHATSAPP_SPARK_INGRESS_APP_SECRET:secret,WHATSAPP_SPARK_INGRESS_SENDER:sender};
function signed(body,{key=secret,header=true}={}){
 const raw=typeof body==='string'?body:JSON.stringify(body);
 return new Request(url,{method:'POST',headers:{'content-type':'application/json','x-vercel-oidc-token':oidc,
  ...(header?{'x-hub-signature-256':'sha256='+createHmac('sha256',key).update(raw).digest('hex')}:{}),
 },body:raw});
}
function storage(){
 const calls=[];const documents=new Map();
 async function request(url,o){
  calls.push({url,o});
  const u=new URL(url);
  if(u.hostname==='sts.googleapis.com'){
   assert.equal(JSON.parse(o.body).subjectToken,oidc);
   return Response.json({access_token:'sts-offline'});
  }
  if(u.hostname==='iamcredentials.googleapis.com'){
   assert.match(u.pathname,/crm-spark-test-ingress@crm-grupo-florencio-whatsapp\.iam\.gserviceaccount\.com:generateAccessToken$/);
   assert.equal(o.headers.Authorization,'Bearer sts-offline');
   return Response.json({accessToken:'firestore-offline'});
  }
  assert.equal(u.hostname,'firestore.googleapis.com');
  assert.equal(o.headers.Authorization,'Bearer firestore-offline');
  const prefix='projects/crm-grupo-florencio-whatsapp/databases/(default)/documents/whatsapp-spark-recebimento';
  if(o.method==='POST'){
   assert.equal(u.pathname,'/v1/'+prefix);
   const id=u.searchParams.get('documentId');assert.equal(id,'run-'+run);
   if(documents.has(id))return new Response(null,{status:409});
   const doc={name:prefix+'/'+id,...JSON.parse(o.body)};documents.set(id,doc);
   return Response.json(doc);
  }
  assert.equal(o.method,'GET');
  assert.equal(u.pathname,'/v1/'+prefix+'/run-'+run);
  const doc=documents.get('run-'+run);
  return doc?Response.json(doc):new Response(null,{status:404});
 }
 return {request,calls,documents};
}

test('one signed synthetic notification is readable by receipt; repeat delivery creates no second record',async()=>{
 const {request,calls,documents}=storage();
 assert.deepEqual(await readSparkReceipt({env,oidc,request,now}),{code:200,body:{status:'waiting',run}});
 const first=await handleSparkReceipt(signed(event()),{env,request,now});
 assert.equal(first.status,200);assert.equal(await first.text(),'received');
 const duplicate=await handleSparkReceipt(signed(event()),{env,request,now});
 assert.equal(duplicate.status,200);assert.equal(await duplicate.text(),'already_received');
 assert.equal(documents.size,1);
 const doc=documents.get('run-'+run);
 assert.deepEqual(doc.fields,{kind:{stringValue:'meta_sandbox_message'},receivedAt:{timestampValue:'2026-12-18T17:20:00.000Z'}});
 assert.doesNotMatch(JSON.stringify(doc),/wamid|15550102000|TESTE SPARK/);
 assert.deepEqual(await readSparkReceipt({env,oidc,request,now}),{code:200,body:{status:'received',run,at:'2026-12-18T17:20:00.000Z'}});
 assert.equal(calls.filter(c=>c.url.includes('firestore.googleapis.com')&&c.o.method==='GET').length,2);
 assert.ok(calls.every(c=>!/graph\.facebook|studio-425436/.test(c.url)));
});

test('production, non-test branches, disabled, expired and overlong windows never call cloud',async()=>{
 const options=[{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},{WHATSAPP_SPARK_INGRESS_ENABLED:'false'},
  {WHATSAPP_SPARK_INGRESS_UNTIL:'2026-12-18T17:19:59Z'},{WHATSAPP_SPARK_INGRESS_UNTIL:'2026-12-18T18:00:00Z'}];
 for(const change of options){
  const {request,calls}=storage();
  assert.equal((await handleSparkReceipt(signed(event()),{env:{...env,...change},request,now})).status,404);
  assert.equal((await readSparkReceipt({env:{...env,...change},oidc,request,now})).body.status,'disabled');
  assert.equal(calls.length,0);
 }
});

test('callback verification is separate from receiving messages and never writes',async()=>{
 const {request,calls}=storage();
 const challenge=new URL(url);challenge.search=new URLSearchParams({'hub.mode':'subscribe','hub.verify_token':verify,'hub.challenge':'9001'});
 const accepted=await handleSparkReceipt(new Request(challenge),{env,request,now});
 assert.equal(accepted.status,200);assert.equal(await accepted.text(),'9001');
 challenge.searchParams.set('hub.verify_token','incorrect');
 assert.equal((await handleSparkReceipt(new Request(challenge),{env,request,now})).status,403);
 assert.equal(calls.length,0);
});

test('missing/wrong signature, malformed payload and oversized body cannot write',async()=>{
 const {request,calls}=storage();
 for(const [req,code] of [[signed(event(),{header:false}),403],[signed(event(),{key:'not-valid'}),403],
  [signed('{"unfinished"'),400],[signed('a'.repeat(65537)),413]]){
  assert.equal((await handleSparkReceipt(req,{env,request,now})).status,code);
 }
 assert.equal(calls.length,0);
});

test('other number, WhatsApp account, sender, media, text and status events are ignored',async()=>{
 const {request,calls}=storage();
 const changed=(edit)=>{const payload=event();const e=payload.entry[0];edit(e,e.changes[0],e.changes[0].value,e.changes[0].value.messages[0]);return payload;};
 const cases=[
  changed(e=>e.id='other-waba'),
  changed((_,__,v)=>v.metadata.phone_number_id='other-phone'),
  changed((_,__,___,m)=>m.from='15550103000'),
  changed((_,__,___,m)=>m.type='image'),
  changed((_,__,___,m)=>m.timestamp=String(now/1000-1900)),
  changed((_,__,v)=>{v.statuses=[{status:'delivered'}];delete v.messages;}),
  event('Qualquer texto diferente'),
 ];
 for(const payload of cases){
  const response=await handleSparkReceipt(signed(payload),{env,request,now});
  assert.equal(response.status,200);assert.equal(await response.text(),'ignored');
 }
 assert.equal(calls.length,0);
});

test('identity outage or Firestore rejection is retryable, not a receipt',async()=>{
 const failure=await handleSparkReceipt(signed(event()),{env,request:async()=>new Response(null,{status:403}),now});
 assert.equal(failure.status,503);
 const {request,calls,documents}=storage();
 const refused=await handleSparkReceipt(signed(event()),{env,now,request:(url,o)=>url.includes('firestore.googleapis.com')?new Response(null,{status:403}):request(url,o)});
 assert.equal(refused.status,503);assert.equal(calls.length,2);assert.equal(documents.size,0);
});
