import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {createIntegratedStagedService} from '../lib/integrated-staged-service.mjs';
const phone='123456789012345',waba='223456789012345',recipientA='12025550101',recipientB='12025550102',origin='https://preview.example.test';
const manager='fake_manager',finance='fake_finance',schedule='fake_schedule';
const ids=['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc'];
const fixed=Date.parse('2026-12-08T15:00:00Z');
const sv=stringValue=>({stringValue}),bv=booleanValue=>({booleanValue}),iv=integerValue=>({integerValue:String(integerValue)});
function fixture(limit=2){
 let now=fixed,version=0,providerResult='accepted',budgetWrites=0,onReserve=null;
 const root='projects/synthetic-project/databases/crm-whatsapp-live/documents/',docs=new Map(),attempts=[];
 const conversationSecret=randomBytes(32).toString('base64'),contactSecret=randomBytes(32).toString('base64'),budgetSecret=randomBytes(32).toString('base64'),appSecret=randomBytes(32).toString('hex');
 function put(path,fields){docs.set(root+path,{fields:{environment:sv('live'),schemaVersion:iv(1),...fields},updateTime:'v'+(++version)});}
 put('whatsapp-live-control/module',{enabled:bv(true)});
 put('whatsapp-live-control/send-policy',{phoneNumberId:sv(phone),inboundEnabled:bv(true),manualServiceEnabled:bv(true),templatesEnabled:bv(false),autoreplyEnabled:bv(false),historyImport:bv(false),monthlyLimit:iv(limit)});
 function member(uid,sector){const hash=createHmac('sha256',Buffer.from(conversationSecret,'base64')).update('live-team-member:').update(uid).digest('hex');put('whatsapp-live-team/'+hash,{memberKey:sv(hash),enabled:bv(true),manualSend:bv(true),sectors:{arrayValue:{values:[sv(sector)]}}});}
 member(finance,'financeiro');member(schedule,'agendamento');
 const request=async(url,opts)=>{
  const u=new URL(url);assert.equal(u.hostname,'firestore.googleapis.com');assert(u.pathname.startsWith('/v1/'+root.slice(0,-1)));assert.equal(opts.headers.Authorization,'Bearer synthetic-token');
  if(opts.method==='GET'){const d=docs.get(u.pathname.slice(4));return d?Response.json(d):new Response(null,{status:404});}
  if(opts.method==='PATCH'){const k=u.pathname.slice(4),d=docs.get(k);assert(d);if(u.searchParams.get('currentDocument.updateTime')!==d.updateTime)return new Response(null,{status:409});docs.set(k,{fields:{...d.fields,...JSON.parse(opts.body).fields},updateTime:'v'+(++version)});return Response.json({});}
  assert.equal(u.pathname,'/v1/'+root.slice(0,-1)+':commit');
  const {writes}=JSON.parse(opts.body);
  if(writes.some(w=>{const old=docs.get(w.update.name);return (w.currentDocument.exists===false&&old)||(w.currentDocument.updateTime&&old?.updateTime!==w.currentDocument.updateTime);}))return new Response(null,{status:409});
  for(const w of writes){const old=docs.get(w.update.name);docs.set(w.update.name,{fields:w.updateMask?{...old?.fields,...w.update.fields}:w.update.fields,updateTime:'v'+(++version)});}
  if(writes.some(w=>w.update.name.includes('/whatsapp-live-send-budget/'))){budgetWrites++;if(onReserve){const callback=onReserve;onReserve=null;callback();}}
  return Response.json({});
 };
 const options={mode:'simulation',projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'synthetic-token',conversationSecret,contactSecret,budgetSecret,adminUids:[manager],wabaId:waba,phoneNumberId:phone,appSecret,expectedOrigin:origin,verifyIdentity:async bearer=>{const uid=bearer.slice(7);if(![manager,finance,schedule].includes(uid))throw Error('unverified');return uid;},request,simulateProvider:async input=>{attempts.push(input);if(providerResult==='uncertain')throw Error('mock timeout');return {status:providerResult};},clock:()=>now};
 const service=createIntegratedStagedService(options);
 const conv=()=>[...docs.entries()].filter(([k])=>k.includes('/whatsapp-live-conversations/')).map(([,v])=>v);
 const row=sector=>conv().find(d=>d.fields.sector.stringValue===sector);
 const key=d=>d.fields.conversationKey.stringValue;
 const inbound=async()=>{
  const messages=[{from:recipientA,id:'wamid.inbound-a',timestamp:String((now-1000)/1000),type:'text',text:{body:'Preciso de boleto'}},{from:recipientB,id:'wamid.inbound-b',timestamp:String((now-1000)/1000),type:'text',text:{body:'Quero agendar exame admissional'}}];
  const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:waba,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages}}]}]});
  const sig=createHmac('sha256',appSecret).update(raw).digest('hex');
  const response=await service.receive(new Request('https://fixture.invalid/webhook',{method:'POST',headers:{'x-hub-signature-256':'sha256='+sig},body:raw}));
  assert.equal(response.status,200);assert.equal((await response.json()).counts.opened,2);
  for(const [sector,uid] of [['financeiro',finance],['agendamento',schedule]]){const d=row(sector);assert.equal((await service.transition({actorUid:manager,conversationKey:key(d),action:'assign',targetUid:uid,expectedUpdateTime:d.updateTime})).status,'simulated_updated');}
 };
 const send=(uid,sector,requestId=ids[0],extra={})=>service.send(new Request(origin+'/fixture',{method:'POST',headers:{authorization:'Bearer '+uid,origin,'content-type':'application/json'},body:JSON.stringify({conversationKey:key(row(sector)),requestId,body:'TESTE: Mensagem fictícia',...extra})}));
 return {options,service,docs,root,attempts,inbound,row,key,send,setTime:v=>{now=v;},result:v=>{providerResult=v;},budgetWrites:()=>budgetWrites,onReserve:fn=>{onReserve=fn;}};
}
test('integrated flow resolves each selected conversation to its own contact; quota and data minimization',async()=>{
 const f=fixture();await f.inbound();
 let r=await f.send(finance,'financeiro');assert.equal(r.status,200);let body=await r.json();assert.equal(body.status,'simulated_accepted');assert.equal(body.remaining,1);assert(!JSON.stringify(body).includes(recipientA));
 r=await f.send(schedule,'agendamento',ids[1]);assert.equal(r.status,200);assert.equal((await r.json()).remaining,0);
 assert.deepEqual(f.attempts.map(x=>x.message.to),[recipientA,recipientB]);assert(f.attempts.every(x=>x.phoneNumberId===phone&&x.message.type==='text'));
 assert.equal((await f.send(finance,'financeiro',ids[2])).status,409);
 assert.equal((await f.send(schedule,'agendamento',ids[1])).status,409);
 assert.equal(f.attempts.length,2);assert.equal(f.budgetWrites(),2);
 const stored=JSON.stringify([...f.docs]);for(const value of [recipientA,recipientB,'Preciso de boleto','Mensagem fictícia',...ids,'synthetic-token'])assert(!stored.includes(value));
});
test('unauthorized conversation and client-injected recipient or live mode are rejected before quota',async()=>{
 const f=fixture();await f.inbound();
 for(const [uid,sector,extra] of [[finance,'agendamento',{}],[schedule,'financeiro',{}],[finance,'financeiro',{recipient:recipientB}],[finance,'financeiro',{mode:'live'}]])assert([400,403].includes((await f.send(uid,sector,ids[0],extra)).status));
 assert.equal(f.budgetWrites(),0);assert.equal(f.attempts.length,0);
 assert.throws(()=>createIntegratedStagedService({...f.options,mode:'live'}),/INTEGRATED_DRAFT_DISABLED/);
});
test('contact ciphertext copied from another conversation is rejected before quota',async()=>{
 const f=fixture();await f.inbound();f.row('financeiro').fields.protectedContact=f.row('agendamento').fields.protectedContact;
 assert.equal((await f.send(finance,'financeiro')).status,403);assert.equal(f.attempts.length,0);assert.equal(f.budgetWrites(),0);
});
test('paused module, closed conversation and expired interaction prohibit simulated send',async()=>{
 const f=fixture();await f.inbound();
 const control=f.docs.get(f.root+'whatsapp-live-control/module');control.fields.enabled=bv(false);
 assert.equal((await f.send(finance,'financeiro')).status,403);control.fields.enabled=bv(true);
 const row=f.row('financeiro');row.fields.status=sv('resolvido');assert.equal((await f.send(finance,'financeiro')).status,403);
 row.fields.status=sv('em_atendimento');f.setTime(fixed+86400000);assert.equal((await f.send(finance,'financeiro')).status,403);
 assert.equal(f.attempts.length,0);assert.equal(f.budgetWrites(),0);
});
test('changed cycle after reservation prevents simulated delivery and retains quota',async()=>{
 const f=fixture();await f.inbound();f.onReserve(()=>{f.row('financeiro').fields.openedAt={timestampValue:new Date(fixed).toISOString()};});
 const response=await f.send(finance,'financeiro');assert.equal(response.status,409);assert.equal((await response.json()).status,'reserved_not_sent');
 assert.equal(f.attempts.length,0);assert.equal(f.budgetWrites(),1);
});
test('ambiguous provider result never retries the reserved request',async()=>{
 const f=fixture();await f.inbound();f.result('uncertain');
 const r=await f.send(finance,'financeiro');assert.equal((await r.json()).status,'simulated_uncertain');
 assert.equal((await f.send(finance,'financeiro')).status,409);assert.equal(f.attempts.length,1);assert.equal(f.budgetWrites(),1);
});
