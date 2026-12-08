import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import receiver from '../api/inbox-v2.mjs';
import {replyConfig,replyConfigs,replyConfigForRecipient,replyConfigForConversation} from '../api/webhook.mjs';
import {conversationId} from '../lib/inbox.mjs';

const A='12025550101',B='12025550102',C='12025550103',secret='mock-multi';
function setup(){
 const prev={...process.env};
 Object.assign(process.env,{WHATSAPP_WEBHOOK_TEST_ENABLED:'true',WHATSAPP_TEST_REPLY_ENABLED:'true',WHATSAPP_TEST_ACCESS_TOKEN:'mock',WHATSAPP_TEST_RECIPIENT_DIGITS:A,WHATSAPP_TEST_GRAPH_VERSION:'v25.0',META_APP_SECRET:secret,WHATSAPP_TEST_INBOX_BRIDGE_KEY:'a'.repeat(64)});
 delete process.env.WHATSAPP_TEST_ADDITIONAL_RECIPIENTS;
 return ()=>{for(const k of Object.keys(process.env))if(!(k in prev))delete process.env[k];Object.assign(process.env,prev);};
}
test('additional recipients are opt-in, exact, bounded and fail closed on malformed configuration',()=>{
 const restore=setup();
 try{
  assert.equal(replyConfig().recipient,A);
  assert.deepEqual(replyConfigs().map(c=>c.recipient),[A]);
  assert.equal(replyConfigForRecipient(B),null);
  process.env.WHATSAPP_TEST_ADDITIONAL_RECIPIENTS=B+','+A;
  assert.deepEqual(replyConfigs().map(c=>c.recipient),[A,B]);
  assert.equal(replyConfigForRecipient(B).recipient,B);
  assert.equal(replyConfigForRecipient('+'+B),null);
  assert.equal(replyConfigForConversation(conversationId(secret,B),secret).recipient,B);
  assert.equal(replyConfigForConversation(conversationId(secret,C),secret),null);
  for(const value of [B+',',B+',invalid',B+' '+C,[B,B,B,B,B].join(',')]){
   process.env.WHATSAPP_TEST_ADDITIONAL_RECIPIENTS=value;
   assert.deepEqual(replyConfigs(),[]);
  }
 }finally{restore();}
});
test('two selected fictitious conversations send independently to their own destination with mocked services',async()=>{
 const restore=setup(),original=global.fetch;
 process.env.WHATSAPP_TEST_ADDITIONAL_RECIPIENTS=B;
 process.env.WHATSAPP_FIRESTORE_PRIVATE_KEY=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
 const a=conversationId(secret,A),b=conversationId(secret,B),sends=[],paused=new Set(),records=new Map();
 const sv=stringValue=>({stringValue});
 global.fetch=async(url,opts={})=>{
  const u=new URL(url),method=opts.method??'GET',input=opts.body&&typeof opts.body==='string'&&opts.body.startsWith('{')?JSON.parse(opts.body):null;
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'mock'});
  if(u.hostname==='graph.facebook.com'){
   const cid=conversationId(secret,input.to);
   assert(paused.has(cid));sends.push([input.to,input.text.body]);return Response.json({messages:[{id:'wamid.mock'}]});
  }
  assert.equal(u.hostname,'firestore.googleapis.com');
  if(u.pathname.endsWith('/whatsapp-test-control/module'))return new Response(null,{status:404});
  if(u.pathname.includes('whatsapp-test-inbox')){
   if(method==='POST'){const key=u.searchParams.get('documentId');if(records.has(key))return new Response(null,{status:409});records.set(key,input.fields);return Response.json({});}
   return Response.json({});
  }
  assert(u.pathname.includes('whatsapp-test-human-handoffs'));
  const cid=u.pathname.split('/').pop();
  assert([a,b].includes(cid));
  if(method==='PATCH'){paused.add(cid);return Response.json({});}
  return Response.json({updateTime:'mock-version',fields:{environment:sv('test'),status:sv('pendente'),sector:sv('financeiro'),assigneeUid:sv(cid===a?'fakeA':'fakeB'),assignee:sv(cid===a?'Teste 01':'Teste 02')}});
 };
 const request=(cid,memberUid,id,body)=>new Request('https://test.invalid/api/inbox-v2',{method:'POST',headers:{'content-type':'application/json','x-inbox-key':'a'.repeat(64)},body:JSON.stringify({conversationId:cid,memberUid,id,body})});
 try{
  const responses=await Promise.all([receiver.fetch(request(a,'fakeA','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Mensagem A')),receiver.fetch(request(b,'fakeB','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Mensagem B'))]);
  assert.deepEqual(await Promise.all(responses.map(r=>r.json())),[{status:'accepted'},{status:'accepted'}]);
  assert.deepEqual(sends.sort(),[[A,'TESTE: Mensagem A'],[B,'TESTE: Mensagem B']]);
  assert.deepEqual([...records.values()].map(f=>f.conversationId.stringValue).sort(),[a,b].sort());
  assert.equal((await receiver.fetch(request(conversationId(secret,C),'fakeA','cccccccc-cccc-4ccc-8ccc-cccccccccccc','Mensagem C'))).status,403);
  assert.equal(sends.length,2);
 }finally{global.fetch=original;restore();}
});
