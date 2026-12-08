import test from 'node:test';
import assert from 'node:assert/strict';
import {readModuleControl,writeModuleControl} from '../lib/module-control.mjs';
import {generateKeyPairSync,createHmac} from 'node:crypto';
import webhook from '../api/webhook.mjs';
import {conversationId} from '../lib/inbox.mjs';
import inbox from '../api/inbox-v2.mjs';

test('module control persists only one test settings document and rejects stale revision',async()=>{
 let doc=null,writes=0;
 const fetchMock=async(url,opts={})=>{
  const u=new URL(url);
  assert(u.pathname.includes('/databases/crm-whatsapp/documents/whatsapp-test-control'));
  if(!opts.method)return doc?Response.json(doc):new Response(null,{status:404});
  if(opts.method==='POST')assert.equal(u.searchParams.get('documentId'),'module');
  else{assert.equal(opts.method,'PATCH');assert.equal(u.searchParams.get('currentDocument.updateTime'),doc.updateTime);}
  doc={fields:JSON.parse(opts.body).fields,updateTime:'v'+(++writes)};
  return Response.json(doc);
 };
 assert.equal((await readModuleControl('mock','mock',fetchMock)).enabled,true);
 assert.deepEqual(await writeModuleControl('mock','mock',false,0,fetchMock),{enabled:false,revision:1});
 assert.equal((await readModuleControl('mock','mock',fetchMock)).enabled,false);
 await assert.rejects(writeModuleControl('mock','mock',true,0,fetchMock),/MODULE_CONFLICT/);
 assert.deepEqual(await writeModuleControl('mock','mock',true,1,fetchMock),{enabled:true,revision:2});
 assert.equal(writes,2);
 await assert.rejects(readModuleControl('mock','mock',async()=>new Response(null,{status:503})),/MODULE_UNAVAILABLE/);
 await assert.rejects(readModuleControl('mock','mock',async()=>Response.json({fields:{}})),/MODULE_UNAVAILABLE/);
});
test('disabled module rejects manual delivery before any conversation write or provider call',async()=>{
 const prev={...process.env},original=global.fetch;
 Object.assign(process.env,{WHATSAPP_WEBHOOK_TEST_ENABLED:'true',WHATSAPP_WEBHOOK_VERIFY_TOKEN:'fixture',WHATSAPP_TEST_INBOX_BRIDGE_KEY:'a'.repeat(64),WHATSAPP_TEST_REPLY_ENABLED:'true',WHATSAPP_TEST_ACCESS_TOKEN:'mock',WHATSAPP_TEST_RECIPIENT_DIGITS:'12025550101',WHATSAPP_TEST_GRAPH_VERSION:'v25.0',META_APP_SECRET:'fixture',WHATSAPP_FIRESTORE_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})});
 delete process.env.WHATSAPP_TEST_ADDITIONAL_RECIPIENTS;
 let reads=0;
 global.fetch=async(url,opts={})=>{
  const u=new URL(url);
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture'});
  assert(u.pathname.endsWith('/whatsapp-test-control/module'));assert.equal(opts.method,undefined);reads++;
  return Response.json({updateTime:'mock',fields:{environment:{stringValue:'test'},enabled:{booleanValue:false},revision:{integerValue:'1'}}});
 };
 try{
  const response=await inbox.fetch(new Request('https://example.test/api/inbox-v2',{method:'POST',headers:{'content-type':'application/json','x-inbox-key':'a'.repeat(64)},body:JSON.stringify({conversationId:conversationId('fixture','12025550101'),memberUid:'fake',id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',body:'Mensagem de teste'})}));
  assert.equal(response.status,503);assert.equal((await response.json()).status,'disabled');assert.equal(reads,1);
  const body=JSON.stringify({object:'whatsapp_business_account',entry:[{id:'1177893114843156',changes:[{field:'messages',value:{metadata:{phone_number_id:'1432881259912328'},messages:[{id:'wamid.fixture',from:'12025550101',type:'text',timestamp:String(Math.floor(Date.now()/1000)),text:{body:'TESTE: Mensagem fictícia'}}]}}]}]});
  const delivery=await webhook.fetch(new Request('https://example.test/api/webhook',{method:'POST',headers:{'x-hub-signature-256':'sha256='+createHmac('sha256','fixture').update(body).digest('hex')},body}));
  assert.equal(delivery.status,200);assert.equal(await delivery.text(),'paused');assert.equal(reads,2);
 }finally{global.fetch=original;for(const k of Object.keys(process.env))if(!(k in prev))delete process.env[k];Object.assign(process.env,prev);}
});
