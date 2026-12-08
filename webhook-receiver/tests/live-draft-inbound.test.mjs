import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {createLiveDraftInboundStore,openProtectedContact} from '../lib/live-draft-inbound-store.mjs';
import {createStagedInboundHandler} from '../lib/staged-inbound-handler.mjs';
import {createLiveDraftLifecycle} from '../lib/live-draft-lifecycle.mjs';
const phone='123456789012345',waba='223456789012345',a='12025550101',b='12025550102',now=Date.parse('2026-12-08T15:00:00Z');
const sv=stringValue=>({stringValue}),bv=booleanValue=>({booleanValue}),iv=integerValue=>({integerValue:String(integerValue)});
function fixture(){
 const ckey=randomBytes(32).toString('base64'),contactSecret=randomBytes(32).toString('base64'),appSecret=randomBytes(32).toString('hex'),docs=new Map(),root='projects/synthetic-project/databases/crm-whatsapp-live/documents/';
 let version=0,commits=0,conflicts=0,ambiguous=false;
 function put(path,fields){docs.set(root+path,{fields:{environment:sv('live'),schemaVersion:iv(1),...fields},updateTime:'v'+(++version)});}
 put('whatsapp-live-control/module',{enabled:bv(true)});
 put('whatsapp-live-control/send-policy',{phoneNumberId:sv(phone),inboundEnabled:bv(true),historyImport:bv(false)});
 const request=async(url,opts)=>{
  const u=new URL(url);assert.equal(u.hostname,'firestore.googleapis.com');assert(u.pathname.startsWith('/v1/'+root.slice(0,-1)));
  if(opts.method==='GET'){const d=docs.get(u.pathname.slice(4));return d?Response.json(d):new Response(null,{status:404});}
  if(opts.method==='PATCH'){
   const name=u.pathname.slice(4),d=docs.get(name);
   if(!d||u.searchParams.get('currentDocument.updateTime')!==d.updateTime)return new Response(null,{status:409});
   docs.set(name,{fields:{...d.fields,...JSON.parse(opts.body).fields},updateTime:'v'+(++version)});return Response.json({});
  }
  assert.equal(u.pathname,'/v1/'+root.slice(0,-1)+':commit');const {writes}=JSON.parse(opts.body);assert.equal(writes.length,2);
  for(const w of writes){const d=docs.get(w.update.name);if((w.currentDocument.exists===false&&d)||(w.currentDocument.updateTime!==undefined&&d?.updateTime!==w.currentDocument.updateTime)){conflicts++;return new Response(null,{status:409});}}
  for(const w of writes){const previous=docs.get(w.update.name);docs.set(w.update.name,{fields:w.updateMask?{...previous.fields,...w.update.fields}:w.update.fields,updateTime:'v'+(++version)});}commits++;
  if(ambiguous){ambiguous=false;throw Error('mock connection lost');}
  return Response.json({});
 };
 const store=createLiveDraftInboundStore({projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'mock-token',conversationSecret:ckey,contactSecret,request,clock:()=>now});
 const handler=createStagedInboundHandler({mode:'simulation',wabaId:waba,phoneNumberId:phone,appSecret,store});
 const lifecycle=createLiveDraftLifecycle({mode:'simulation',projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'mock-token',conversationSecret:ckey,adminUids:['fake_manager'],request,clock:()=>now});
 function member(uid,sector){const memberKey=createHmac('sha256',Buffer.from(ckey,'base64')).update('live-team-member:').update(uid).digest('hex');put('whatsapp-live-team/'+memberKey,{memberKey:sv(memberKey),enabled:bv(true),manualSend:bv(true),sectors:{arrayValue:{values:[sv(sector)]}}});return memberKey;}
 const message=(from,id,body,time=now-1000)=>({from,id:'wamid.'+id,type:'text',text:{body},timestamp:String(time/1000)});
 function req(messages,{wabaId=waba,phoneId=phone,field='messages',valid=true}={}){
  const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:wabaId,changes:[{field,value:{metadata:{phone_number_id:phoneId},messages}}]}]});
  const sig=createHmac('sha256',appSecret).update(raw).digest('hex');return new Request('https://fixture.invalid/staged',{method:'POST',headers:{'x-hub-signature-256':'sha256='+(valid?sig:'0'.repeat(64))},body:raw});
 }
 const conversations=()=>[...docs.entries()].filter(([key])=>key.includes('/whatsapp-live-conversations/')).map(([,v])=>v);
 return {docs,root,store,handler,message,req,conversations,contactSecret,lifecycle,member,commits:()=>commits,conflicts:()=>conflicts,ambiguous:()=>{ambiguous=true;}};
}
test('staged receiver opens distinct sector queues with opaque IDs and encrypted contact only',async()=>{
 const f=fixture();const first=f.message(a,'fixture-a','Preciso de boleto'),second=f.message(b,'fixture-b','Quero agendar exame admissional');
 const res=await f.handler(f.req([first,second]));assert.equal(res.status,200);assert.equal((await res.json()).counts.opened,2);
 const rows=f.conversations(),bySector=new Map(rows.map(d=>[d.fields.sector.stringValue,d.fields]));
 assert.equal(rows.length,2);assert.notEqual(rows[0].fields.conversationKey.stringValue,rows[1].fields.conversationKey.stringValue);
 assert.equal(bySector.get('financeiro').status.stringValue,'pendente');assert.equal(bySector.get('agendamento').assigneeKey.nullValue,null);
 for(const [sector,sender] of [['financeiro',a],['agendamento',b]]){const fields=bySector.get(sector);assert.equal(openProtectedContact({secret:f.contactSecret,phoneNumberId:phone,conversationKey:fields.conversationKey.stringValue,protectedContact:fields.protectedContact.stringValue}),sender);}
 const encoded=JSON.stringify([...f.docs]);for(const v of [a,b,first.id,second.id,first.text.body,second.text.body,'mock-token'])assert(!encoded.includes(v));
 const wrong=rows[0].fields;assert.throws(()=>openProtectedContact({secret:f.contactSecret,phoneNumberId:phone,conversationKey:'f'.repeat(64),protectedContact:wrong.protectedContact.stringValue}),/LIVE_INBOUND_INVALID/);
});
test('invalid signature, foreign asset, history and disabled module produce no writes',async()=>{
 const f=fixture(),m=f.message(a,'fixture-a','Preciso de boleto');
 assert.equal((await f.handler(f.req([m],{valid:false}))).status,403);
 for(const options of [{phoneId:'343456789012345'},{wabaId:'343456789012345'},{field:'history'}]){const r=await f.handler(f.req([m],options));assert.equal(r.status,200);assert.equal((await r.json()).counts.opened,0);}
 f.docs.get(f.root+'whatsapp-live-control/module').fields.enabled=bv(false);
 const disabled=await f.handler(f.req([m]));assert.equal((await disabled.json()).counts.paused,1);assert.equal(f.commits(),0);
});
test('concurrent duplicates commit exactly once and never open two conversations',async()=>{
 const f=fixture(),m=f.message(a,'same','Preciso de boleto');
 const responses=await Promise.all([f.handler(f.req([m])),f.handler(f.req([m]))]);const counts=await Promise.all(responses.map(r=>r.json()));
 assert.equal(counts.reduce((n,r)=>n+r.counts.opened,0),1);assert.equal(counts.reduce((n,r)=>n+r.counts.duplicate,0),1);assert.equal(f.commits(),1);assert.equal(f.conversations().length,1);assert(f.conflicts()>0);
});
test('active cycle retains owner and sector; delayed event cannot roll back latest interaction',async()=>{
 const f=fixture();await f.handler(f.req([f.message(a,'open','Preciso de boleto')]));
 const row=f.conversations()[0];row.fields.assigneeKey=sv('b'.repeat(64));row.fields.status=sv('em_atendimento');
 let r=await f.handler(f.req([f.message(a,'different','Quero agendar exame admissional',now-2000)]));assert.equal((await r.json()).counts.updated,1);
 const next=f.conversations()[0].fields;assert.equal(next.sector.stringValue,'financeiro');assert.equal(next.assigneeKey.stringValue,'b'.repeat(64));assert.equal(next.lastInboundAt.timestampValue,new Date(now-1000).toISOString());
});
test('resolved cycle ignores old events and opens new cycle only for newer inbound message',async()=>{
 const f=fixture();await f.handler(f.req([f.message(a,'open','Preciso de boleto',now-5000)]));
 const row=f.conversations()[0];row.fields.status=sv('resolvido');row.fields.closedAt={timestampValue:new Date(now-3000).toISOString()};row.fields.assigneeKey=sv('d'.repeat(64));
 let r=await f.handler(f.req([f.message(a,'old','Preciso de boleto',now-4000)]));assert.equal((await r.json()).counts.ignored_stale,1);assert.equal(f.conversations()[0].fields.status.stringValue,'resolvido');
 r=await f.handler(f.req([f.message(a,'new','Quero agendar exame admissional',now-1000)]));assert.equal((await r.json()).counts.opened,1);
 const next=f.conversations()[0].fields;assert.equal(next.status.stringValue,'pendente');assert.equal(next.sector.stringValue,'agendamento');assert.equal(next.assigneeKey.nullValue,null);
});
test('ambiguous commit is acknowledged on later retry without duplicate writes',async()=>{
 const f=fixture(),m=f.message(a,'ambiguous','Preciso de boleto');f.ambiguous();
 assert.equal((await f.handler(f.req([m]))).status,503);assert.equal(f.commits(),1);
 const response=await f.handler(f.req([m]));assert.equal((await response.json()).counts.duplicate,1);assert.equal(f.commits(),1);
});
test('authenticated lifecycle assigns, assumes, transfers and closes; unrelated identity and stale edits are blocked',async()=>{
 const f=fixture();await f.handler(f.req([f.message(a,'open-lifecycle','Preciso de boleto')]));
 const owner=f.member('fake_finance','financeiro'),target=f.member('fake_schedule','agendamento'),row=()=>f.conversations()[0],conversationKey=row().fields.conversationKey.stringValue;
 const action=(actorUid,action,extra={})=>f.lifecycle({actorUid,action,conversationKey,expectedUpdateTime:row().updateTime,...extra});
 assert.equal((await action('fake_finance','assume')).status,'forbidden');
 assert.equal((await action('fake_manager','assign',{targetUid:'fake_schedule'})).status,'invalid_target');
 assert.equal((await action('fake_manager','assign',{targetUid:'fake_finance'})).status,'simulated_updated');
 assert.equal(row().fields.assigneeKey.stringValue,owner);
 assert.equal((await action('fake_schedule','close')).status,'forbidden');
 assert.equal((await action('fake_finance','assume',{expectedUpdateTime:'old'})).status,'conflict');
 assert.equal((await action('fake_finance','assume')).status,'simulated_updated');
 assert.equal(row().fields.status.stringValue,'em_atendimento');
 assert.equal((await action('fake_finance','transfer',{targetUid:'fake_schedule',targetSector:'agendamento'})).status,'simulated_updated');
 assert.equal(row().fields.assigneeKey.stringValue,target);assert.equal(row().fields.sector.stringValue,'agendamento');
 assert.equal((await action('fake_finance','close')).status,'forbidden');
 assert.equal((await action('fake_schedule','assume')).status,'simulated_updated');
 assert.equal((await action('fake_schedule','close')).status,'simulated_updated');
 assert.equal(row().fields.status.stringValue,'resolvido');assert.equal(row().fields.closedAt.timestampValue,new Date(now).toISOString());
 assert.equal((await action('fake_schedule','close')).status,'forbidden');
});
