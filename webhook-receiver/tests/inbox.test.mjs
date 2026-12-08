import test from 'node:test';import assert from 'node:assert/strict';
import {fictionalText,inboundPreview,recordInbox,updateInbox,conversationId} from '../lib/inbox.mjs';
import {default as receiver} from '../api/inbox-v2.mjs';
test('history opt-in and content guards',()=>{
 assert.equal(inboundPreview({type:'text',text:{body:'TESTE: Olá, empresa fictícia'}}),'Olá, empresa fictícia');
 assert.match(inboundPreview({type:'text',text:{body:'Mensagem sem marcador'}}),/não armazenado/);
 assert.match(inboundPreview({type:'text',text:{body:'TESTE: CPF: 123.456.789-00'}}),/não armazenado/);
 assert.equal(fictionalText('teste@example.test'),null);assert.equal(fictionalText('Olá!'),'Olá!');
});

test('manual send claims once, pauses only allowed test recipient and keeps Meta result',async()=>{
 const old=global.fetch,prev={...process.env};
 const {generateKeyPairSync}=await import('node:crypto');
 Object.assign(process.env,{WHATSAPP_WEBHOOK_TEST_ENABLED:'true',WHATSAPP_TEST_INBOX_BRIDGE_KEY:'a'.repeat(64),WHATSAPP_FIRESTORE_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'}),META_APP_SECRET:'fixture',WHATSAPP_TEST_REPLY_ENABLED:'true',WHATSAPP_TEST_ACCESS_TOKEN:'mock',WHATSAPP_TEST_RECIPIENT_DIGITS:'5521999999999',WHATSAPP_TEST_GRAPH_VERSION:'v25.0'});
 const sv=stringValue=>({stringValue});let claimed=false,paused=false,sends=0,saved='';
 global.fetch=async(url,opts={})=>{
  const u=new URL(url);
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'mock'});
  if(u.hostname==='graph.facebook.com'){assert(paused);const b=JSON.parse(opts.body);assert.equal(b.to,'5521999999999');assert.equal(b.text.body,'TESTE: Olá, teste interno.');sends++;return Response.json({messages:[{id:'wamid.out'}]});}
  assert.equal(u.hostname,'firestore.googleapis.com');
  if(u.pathname.endsWith('/whatsapp-test-control/module'))return new Response(null,{status:404});
  if(u.pathname.includes('whatsapp-test-inbox')){
   if(opts.method==='POST'){if(claimed)return new Response(null,{status:409});claimed=true;return Response.json({});}
   saved=JSON.parse(opts.body).fields.status.stringValue;return Response.json({});
  }
  assert(u.pathname.includes('whatsapp-test-human-handoffs'));
  if(opts.method==='PATCH'){paused=true;return Response.json({});}
  return Response.json({updateTime:'fixture-version',fields:{environment:sv('test'),status:sv('pendente'),sector:sv('agendamento'),assigneeUid:sv('fake2'),assignee:sv('Teste 02')}});
 };
 const request=()=>new Request('https://test.invalid/api/inbox',{method:'POST',headers:{'Content-Type':'application/json','x-inbox-key':'a'.repeat(64)},body:JSON.stringify({body:'Olá, teste interno.',id:'12345678-1234-4123-8123-123456789abc',memberUid:'fake2',conversationId:conversationId('fixture','5521999999999')})});
 try{
  const wrong=new Request('https://test.invalid/api/inbox-v2',{method:'POST',headers:{'Content-Type':'application/json','x-inbox-key':'a'.repeat(64)},body:JSON.stringify({body:'Texto fictício',id:'12345678-1234-4123-8123-123456789abc',memberUid:'fake2',conversationId:conversationId('fixture','5521888888888')})});
  assert.equal((await receiver.fetch(wrong)).status,403);assert.equal(sends,0);assert.equal(claimed,false);assert.equal(paused,false);
  assert.equal((await (await receiver.fetch(request())).json()).status,'accepted');assert.equal(sends,1);assert.equal(saved,'accepted');
  assert.equal((await receiver.fetch(request())).status,409);assert.equal(sends,1);
 }finally{global.fetch=old;for(const k of Object.keys(process.env))if(!(k in prev))delete process.env[k];Object.assign(process.env,prev);}
});
test('history record is scoped, deduplicated and excludes raw identifiers',async()=>{
 let payload,url;const write=async(u,o)=>{url=new URL(u);payload=JSON.parse(o.body);return Response.json({});};
 const row=await recordInbox({id:'wamid.fake1',recipient:'5521999999999',direction:'incoming',body:'Teste fictício',status:'received',at:'2026-12-03T12:00:00.000Z'},'token','fake-secret',write);
 assert.match(url.pathname,/databases\/crm-whatsapp\/documents\/whatsapp-test-inbox$/);
 assert.match(url.searchParams.get('documentId'),/^[a-f0-9]{64}$/);assert(!JSON.stringify(payload).includes('wamid.fake1'));assert.equal(payload.fields.environment.stringValue,'test');assert.equal(payload.fields.conversationId.stringValue,conversationId('fake-secret','5521999999999'));assert(!JSON.stringify(payload).includes('5521999999999'));
 const duplicate=await recordInbox({id:'wamid.fake1',recipient:'5521999999999',direction:'incoming',body:'Teste fictício',status:'received',at:'2026-12-03T12:00:00.000Z'},'token','fake-secret',async()=>new Response(null,{status:409}));assert.equal(duplicate.created,false);assert.equal(duplicate.key,row.key);
 await updateInbox(row.key,'accepted','token',async(u,o)=>{assert.equal(new URL(u).searchParams.get('updateMask.fieldPaths'),'status');assert.equal(JSON.parse(o.body).fields.status.stringValue,'accepted');return Response.json({});});
});
test('manual endpoint rejects see-only clients without dedicated key and invalid body',async()=>{
 const prev={...process.env};Object.assign(process.env,{WHATSAPP_WEBHOOK_TEST_ENABLED:'true',WHATSAPP_TEST_INBOX_BRIDGE_KEY:'a'.repeat(64)});
 try{
 const request=(key,body)=>new Request('https://test.invalid/api/inbox',{method:'POST',headers:{'Content-Type':'application/json','x-inbox-key':key},body:JSON.stringify(body)});
 assert.equal((await receiver.fetch(request('b'.repeat(64),{}))).status,403);
 assert.equal((await receiver.fetch(request('a'.repeat(64),{body:'CPF: 12345678900'}))).status,400);
 }finally{for(const k of Object.keys(process.env))if(!(k in prev))delete process.env[k];Object.assign(process.env,prev);}
});

test('conversation IDs are stable, unique per client, and match historic handoff keys',async()=>{
 const {createHmac}=await import('node:crypto');const secret='synthetic-secret';
 const a='5521999999999',b='5521888888888';
 const first=conversationId(secret,a),second=conversationId(secret,b);
 assert.match(first,/^[a-f0-9]{64}$/);assert.notEqual(first,second);assert.equal(first,conversationId(secret,a));
 assert.equal(first,createHmac('sha256',secret).update('human-handoff:').update(a).digest('hex'));
 assert.throws(()=>conversationId(secret,'not-a-number'),/invalid_conversation_identity/);
 let ids=[];
 for(const [recipient,id] of [[a,'wamid.a'],[b,'wamid.b']])await recordInbox({recipient,id,direction:'incoming',body:'Fictício',status:'received',at:'2026-12-07T12:00:00Z'},'mock',secret,async(u,o)=>{ids.push(JSON.parse(o.body).fields.conversationId.stringValue);return Response.json({});});
 assert.deepEqual(ids,[first,second]);
});
