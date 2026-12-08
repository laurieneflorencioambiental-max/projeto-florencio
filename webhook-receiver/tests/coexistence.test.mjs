import test from 'node:test';
import assert from 'node:assert/strict';
import {manualEchoCandidate,pauseFromManualEcho,routeTestReply} from '../api/webhook.mjs';
const now=Date.now(),config={recipient:'5521999999999'};
const raw={from:'15551532839',to:config.recipient,id:'wamid.manual1',timestamp:String(Math.floor(now/1000)),type:'text',text:{body:'fictional test reply'}};
const candidate=manualEchoCandidate(raw,config,now);
const sv=stringValue=>({stringValue});
test('strict test recipient, valid new echo, no message content retained',()=>{
 assert.deepEqual(candidate,{id:raw.id,sentAt:Number(raw.timestamp)*1000});
 assert.equal(manualEchoCandidate({...raw,to:'5521888888888'},config,now),null);
 assert.equal(manualEchoCandidate({...raw,from:'15550000000'},config,now),null);
 assert.equal(manualEchoCandidate({...raw,type:'revoke'},config,now),null);
 assert.equal(manualEchoCandidate({...raw,timestamp:String(Math.floor((now-86400001)/1000))},config,now),null);
 assert.equal(manualEchoCandidate(raw,null,now),null);
});
test('manual echo pauses, preserves ownership, suppresses bot, deduplicates and does not reopen after close',async()=>{
 const original=global.fetch;
 let state={fields:{environment:sv('test'),status:sv('pendente'),sector:sv('agendamento'),reason:sv('address_insistence'),assignee:sv('Teste 02'),assigneeUid:sv('fake2'),createdAt:{timestampValue:new Date(now-10000).toISOString()},updatedAt:{timestampValue:new Date(now-10000).toISOString()}},updateTime:'mock-v1'},writes=0;
 global.fetch=async(url,opts={})=>{
   assert(String(url).includes('/databases/crm-whatsapp/documents/whatsapp-test-human-handoffs'));
   if(opts.method==='PATCH'){assert.equal(new URL(url).searchParams.get('currentDocument.updateTime'),state.updateTime);state={fields:{...state.fields,...JSON.parse(opts.body).fields},updateTime:'mock-v'+(++writes+1)};return Response.json(state);}
   return Response.json(state);
 };
 try{
  assert.equal(await pauseFromManualEcho(candidate,config,'mock','secret'),true);
  assert.equal(state.fields.status.stringValue,'em_atendimento');
  assert.equal(state.fields.reason.stringValue,'manual_reply');
  assert.equal(state.fields.assigneeUid.stringValue,'fake2');
  assert(!JSON.stringify(state).includes('fictional test reply'));
  assert.equal(await routeTestReply({id:'wamid.inbound',body:'form',sector:'agendamento',intent:{}},config,'mock','secret',{handoffReply:'human'}),null);
  assert.equal(await pauseFromManualEcho(candidate,config,'mock','secret'),false);
  assert.equal(writes,1);
  state.fields.status=sv('resolvido');state.fields.updatedAt={timestampValue:new Date(now+1000).toISOString()};
  assert.equal(await pauseFromManualEcho({...candidate,id:'wamid.delayed'},config,'mock','secret'),false);
  assert.equal(await routeTestReply({id:'wamid.inbound2',body:'form',sector:'agendamento',intent:{}},config,'mock','secret',{handoffReply:'human'}),'form');
 }finally{global.fetch=original;}
});
test('fresh manual echo without existing handoff creates unassigned active conversation',async()=>{
 const original=global.fetch;let state=null;
 global.fetch=async(url,opts={})=>{if(opts.method==='POST'){state=JSON.parse(opts.body);return Response.json(state);}return new Response(null,{status:404});};
 try{assert.equal(await pauseFromManualEcho(candidate,config,'mock','secret'),true);assert.equal(state.fields.status.stringValue,'em_atendimento');assert.equal(state.fields.assigneeUid.nullValue,null);assert.equal(state.fields.sector.stringValue,'central_relacionamento');}finally{global.fetch=original;}
});

test('signed test echo reaches pause handler; foreign assets and delivery statuses do not trigger pause',async()=>{
 const original=global.fetch, env={...process.env};
 const {createHmac,generateKeyPairSync}=await import('node:crypto');
 const {default:receiver}=await import('../api/webhook.mjs');
 Object.assign(process.env,{WHATSAPP_WEBHOOK_TEST_ENABLED:'true',WHATSAPP_WEBHOOK_VERIFY_TOKEN:'fake',META_APP_SECRET:'fixture-secret',WHATSAPP_FIRESTORE_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'}),WHATSAPP_TEST_REPLY_ENABLED:'true',WHATSAPP_TEST_ACCESS_TOKEN:'fixture',WHATSAPP_TEST_RECIPIENT_DIGITS:config.recipient,WHATSAPP_TEST_GRAPH_VERSION:'v25.0'});
 let writes=0, calls=0;
 global.fetch=async(url,opts={})=>{
   calls++;const u=new URL(url);
   if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fake'});
   assert.equal(u.hostname,'firestore.googleapis.com');
  if(u.pathname.endsWith('/whatsapp-test-control/module'))return new Response(null,{status:404});
   if(opts.method==='POST'){if(u.pathname.endsWith('/whatsapp-test-inbox'))return Response.json({});writes++;const fields=JSON.parse(opts.body).fields;assert.equal(fields.status.stringValue,'em_atendimento');assert.equal(fields.reason.stringValue,'manual_reply');return Response.json({});}
   return new Response(null,{status:404});
 };
 const make=(id='1177893114843156',phone='1432881259912328',field='smb_message_echoes')=>({object:'whatsapp_business_account',entry:[{id,changes:[{field,value:{metadata:{phone_number_id:phone},message_echoes:[raw]}}]}]});
 const send=async(body,valid=true)=>{const data=JSON.stringify(body);const sig=valid?createHmac('sha256','fixture-secret').update(data).digest('hex'):'0'.repeat(64);return receiver.fetch(new Request('https://test.invalid/api/webhook',{method:'POST',headers:{'x-hub-signature-256':'sha256='+sig},body:data}));};
 try{
  assert.equal((await send(make(),false)).status,403);assert.equal(calls,0);
  assert.equal(await (await send(make('wrong'))).text(),'ignored');assert.equal(calls,0);
  assert.equal(await (await send(make(undefined,'wrong'))).text(),'ignored');assert.equal(calls,0);
  assert.equal(await (await send(make(undefined,undefined,'messages'))).text(),'ignored');assert.equal(calls,0);
  assert.equal((await send(make())).status,200);assert.equal(writes,1);
 }finally{global.fetch=original;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

test('customer confirmation requires accepted informational response, archives once and never counts human-active',async()=>{
 const original=global.fetch;let doc=null,archived=0,accepted=false;
 global.fetch=async(url,opts={})=>{
  const u=new URL(url),body=opts.body?JSON.parse(opts.body):null;
  if(u.pathname.endsWith('documents:commit')){assert.equal(body.writes[0].currentDocument.updateTime,doc.updateTime);assert.equal(body.writes[1].currentDocument.exists,false);assert.equal(body.writes[1].update.fields.resolutionMode.stringValue,'bot');doc.fields={...doc.fields,...body.writes[0].update.fields};archived++;return Response.json({});}
  if(u.pathname.includes('whatsapp-test-reply-attempts'))return accepted?Response.json({fields:{environment:sv('test'),state:sv('accepted')}}):new Response(null,{status:404});
  if(opts.method==='POST'){doc={fields:body.fields,updateTime:'v1'};return Response.json(doc);}
  if(opts.method==='PATCH'){doc.fields={...doc.fields,...body.fields};return Response.json(doc);}
  return doc?Response.json(doc):new Response(null,{status:404});
 };
 try{
  const confirm={id:'wamid.confirm',confirmation:true,receivedAt:Date.now()+1000,body:'confirmation'};
  const question={id:'wamid.question',body:'approved hours',sector:'agendamento',intent:{info:true},confirmable:true};
  assert.equal(await routeTestReply(confirm,config,'mock','secret',{}),null);
  assert.match(await routeTestReply(question,config,'mock','secret',{}),/Consegui esclarecer/);
  assert.equal(await routeTestReply(confirm,config,'mock','secret',{}),null);
  accepted=true;
  assert.equal(await routeTestReply(confirm,config,'mock','secret',{}),'Obrigado pela confirmação!');
  assert.equal(await routeTestReply(confirm,config,'mock','secret',{}),null);
  assert.equal(archived,1);
  doc.fields.status=sv('em_atendimento');
  assert.equal(await routeTestReply(confirm,config,'mock','secret',{}),null);assert.equal(archived,1);
 }finally{global.fetch=original;}
});

test('office hours use Brasília timezone and weekday boundaries',async()=>{
 const {isBusinessHours,defaultOfficeHours}=await import('../lib/training.mjs');
 const at=s=>Date.parse(s);
 for(const [stamp,expected] of [['2026-12-07T10:59:59Z',false],['2026-12-07T11:00:00Z',true],['2026-12-10T19:59:59Z',true],['2026-12-10T20:00:00Z',false],['2026-12-11T10:59:59Z',false],['2026-12-11T11:00:00Z',true],['2026-12-11T18:59:59Z',true],['2026-12-11T19:00:00Z',false],['2026-12-11T20:00:00Z',false],['2026-12-12T14:00:00Z',false],['2026-12-13T14:00:00Z',false]])assert.equal(isBusinessHours(defaultOfficeHours(),at(stamp)),expected,stamp);
});
test('outside hours returns office notice, does not open a bot resolution and preserves human pause',async()=>{
 const {defaultOfficeHours}=await import('../lib/training.mjs');const OFFICE_NOTICE=defaultOfficeHours().notice;
 const original=global.fetch;let doc=null,writes=0;
 global.fetch=async(url,opts={})=>{
  if(opts.method==='POST'||opts.method==='PATCH'){writes++;throw Error('unexpected write');}
  return doc?Response.json(doc):new Response(null,{status:404});
 };
 try{
  const question={id:'wamid.office',body:'approved hours',sector:'agendamento',intent:{info:true},confirmable:true,outsideOffice:true};
  assert.equal(await routeTestReply(question,config,'mock','secret',{}),OFFICE_NOTICE);
  assert.equal(writes,0);
  doc={fields:{environment:sv('test'),status:sv('em_atendimento'),sector:sv('agendamento')},updateTime:'v1'};
  assert.equal(await routeTestReply(question,config,'mock','secret',{}),null);
  assert.equal(writes,0);
 }finally{global.fetch=original;}
});

test('explicit human request after hours queues without counting a resolution',async()=>{
 const {defaultOfficeHours}=await import('../lib/training.mjs');const OFFICE_HANDOFF=defaultOfficeHours().handoff;
 const original=global.fetch;let doc=null;
 global.fetch=async(url,opts={})=>{
  const u=new URL(url);
  if(u.pathname.includes('whatsapp-test-human-handoffs')&&opts.method==='POST'){doc={fields:JSON.parse(opts.body).fields,updateTime:'v1'};return Response.json(doc);}
  if(u.pathname.includes('whatsapp-test-human-handoffs')&&doc)return Response.json(doc);
  return new Response(null,{status:404});
 };
 try{
  const request={id:'wamid.afterhours',body:'handoff',sector:'agendamento',intent:{human:true},outsideOffice:true};
  assert.equal(await routeTestReply(request,config,'mock','secret',{}),OFFICE_HANDOFF);
  assert.equal(doc.fields.status.stringValue,'pendente');assert.equal(doc.fields.metricsVersion.integerValue,'1');
  assert.equal(await routeTestReply({...request,id:'wamid.afterhours2'},config,'mock','secret',{}),null);
 }finally{global.fetch=original;}
});

test('CRM office configuration migrates old knowledge, validates changes and supplies actual notice',async()=>{
 const {defaultKnowledge,defaultOfficeHours,validateKnowledge,isBusinessHours}=await import('../lib/training.mjs');
 const old=defaultKnowledge();delete old.officeHours;
 assert.deepEqual(validateKnowledge(old).officeHours,defaultOfficeHours());
 const custom=defaultKnowledge();custom.officeHours.days.Fri={open:'09:30',close:'15:15'};custom.officeHours.notice='Aviso fictício configurado no CRM';
 const clean=validateKnowledge(custom).officeHours;
 assert.equal(isBusinessHours(clean,Date.parse('2026-12-11T12:29:59Z')),false);
 assert.equal(isBusinessHours(clean,Date.parse('2026-12-11T12:30:00Z')),true);
 assert.equal(isBusinessHours(clean,Date.parse('2026-12-11T18:15:00Z')),false);
 assert.equal(isBusinessHours({...clean,enabled:false},Date.parse('2026-12-12T03:00:00Z')),true);
 assert.throws(()=>validateKnowledge({...custom,officeHours:{...clean,days:{...clean.days,Fri:{open:'17:00',close:'08:00'}}}}),/INVALID_KNOWLEDGE/);
 const original=global.fetch;global.fetch=async()=>new Response(null,{status:404});
 try{assert.equal(await routeTestReply({id:'wamid.customoffice',sector:'agendamento',outsideOffice:true,body:'ignored'},config,'mock','secret',{},clean),clean.notice);}finally{global.fetch=original;}
});
