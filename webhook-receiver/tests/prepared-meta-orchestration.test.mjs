import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createPreparedMetaOrchestration} from '../lib/prepared-meta-orchestration.mjs';
import {deriveProviderMessageKey,derivePreparedAttemptKey} from '../lib/prepared-meta-service-transport.mjs';
const key=offset=>Buffer.from(Array.from({length:32},(_,i)=>i+offset)).toString('base64');
const phone='123456789012345',waba='223456789012345',sender='12025550101',other='12025550102',admin='fake_manager',origin='https://fixture.invalid',now=1796925600000,appSecret='synthetic-inbound-signing-only',messageId='wamid.fixture-provider-id',id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const conversationSecret=key(1),contactSecret=key(33),budgetSecret=key(65),correlationSecret=key(97);
const sv=stringValue=>({stringValue}),iv=integerValue=>({integerValue:String(integerValue)}),bv=booleanValue=>({booleanValue});
const root='projects/synthetic-project/databases/crm-whatsapp-live/documents';

function fixture({providerFailure=false,ledgerFailure=false}={}){
 const docs=new Map();let version=0,providerCalls=0,ledgerWrites=0,beforeResponse=null;const attempts=[];
 const put=(path,fields)=>docs.set(root+'/'+path,{fields:{environment:sv('live'),schemaVersion:iv(1),...fields},updateTime:String(++version)});
 put('whatsapp-live-control/module',{enabled:bv(true)});
 put('whatsapp-live-control/send-policy',{phoneNumberId:sv(phone),inboundEnabled:bv(true),manualServiceEnabled:bv(true),templatesEnabled:bv(false),autoreplyEnabled:bv(false),historyImport:bv(false),monthlyLimit:iv(1)});
 const request=async(input,opts)=>{const u=new URL(input);assert.equal(u.origin,'https://firestore.googleapis.com');assert(u.pathname.startsWith('/v1/'+root));if(opts.method==='GET'){const d=docs.get(u.pathname.slice(4));return d?Response.json(d):new Response(null,{status:404});}
  assert.equal(u.pathname,'/v1/'+root+':commit');const {writes}=JSON.parse(opts.body);
  const delivery=writes.some(w=>w.update.name.includes('/whatsapp-live-delivery/'));if(delivery&&ledgerFailure)return new Response(null,{status:503});
  for(const w of writes){const d=docs.get(w.update.name);if(w.currentDocument.exists===false&&d||w.currentDocument.updateTime&&d?.updateTime!==w.currentDocument.updateTime)return new Response(null,{status:409});}
  for(const w of writes){const old=docs.get(w.update.name);docs.set(w.update.name,{fields:w.updateMask?{...old?.fields,...w.update.fields}:w.update.fields,updateTime:String(++version)});}if(delivery)ledgerWrites++;return Response.json({});};
 const options={mode:'simulation',graphVersion:'v27.0',fixtureToken:'fixture-meta-orchestrator',correlationSecret,projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'synthetic-token',conversationSecret,contactSecret,budgetSecret,adminUids:[admin],wabaId:waba,phoneNumberId:phone,appSecret,expectedOrigin:origin,verifyIdentity:async bearer=>{if(bearer!=='Bearer '+admin)throw Error('UNVERIFIED');return admin;},request,providerRequest:async(url,opts)=>{providerCalls++;assert.equal(url,'https://graph.facebook.com/v27.0/'+phone+'/messages');assert.equal(opts.redirect,'error');const msg=JSON.parse(opts.body);attempts.push(msg);if(beforeResponse)await beforeResponse(msg);if(providerFailure)throw Error('fixture timeout');return Response.json({messages:[{id:messageId}]});},clock:()=>now};
 const service=createPreparedMetaOrchestration(options);
 const webhook=(value,{sign=true,wabaId=waba,phoneId=phone}={})=>{const body=JSON.stringify({object:'whatsapp_business_account',entry:[{id:wabaId,changes:[{field:'messages',value:{metadata:{phone_number_id:phoneId},...value}}]}]});const sig=sign?createHmac('sha256',appSecret).update(body).digest('hex'):'0'.repeat(64);return service.receive(new Request(origin+'/webhook',{method:'POST',headers:{'x-hub-signature-256':'sha256='+sig},body}));};
 const open=async()=>{const r=await webhook({messages:[{from:sender,id:'wamid.inbound-one',timestamp:String(now/1000-1),type:'text',text:{body:'Preciso de boleto'}},{from:other,id:'wamid.inbound-two',timestamp:String(now/1000-1),type:'text',text:{body:'Quero agendar exame admissional'}}]});assert.equal(r.status,200);assert.equal((await r.json()).counts.opened,2);};
 const conversation=sector=>[...docs.values()].find(d=>d.fields.sector?.stringValue===sector&&d.fields.conversationKey)?.fields.conversationKey.stringValue;
 const send=(sector='financeiro',requestId=id)=>service.send(new Request(origin+'/inbox',{method:'POST',headers:{origin,authorization:'Bearer '+admin,'content-type':'application/json'},body:JSON.stringify({conversationKey:conversation(sector),requestId,body:'TESTE: Mensagem ficticia'})}));
 const messageKey=deriveProviderMessageKey({correlationSecret,phoneNumberId:phone,providerMessageId:messageId});const attemptKey=()=>derivePreparedAttemptKey({correlationSecret,phoneNumberId:phone,conversationKey:conversation('financeiro'),requestId:id});const status=()=>docs.get(root+'/whatsapp-live-delivery/'+attemptKey())?.fields.status.stringValue;
 const receipt=(state,overrides={})=>({id:messageId,status:state,timestamp:String(now/1000+1),recipient_id:sender,errors:[{code:130497,message:'fixture detail'}],...overrides});
 return {service,options,open,send,docs,conversation,webhook,receipt,messageKey,attemptKey,status,attempts,onProviderResponse:fn=>{beforeResponse=fn;},counts:()=>({providerCalls,ledgerWrites})};
}

test('authenticated inbound, selected conversation send, budget and receipts form one isolated synthetic flow',async()=>{
 const f=fixture();assert.equal(f.service.activationAllowed,false);await f.open();
 assert.equal((await f.send()).status,200);assert.equal(f.status(),'accepted');assert.equal(f.attempts[0].to,sender);assert.equal(f.attempts[0].biz_opaque_callback_data,f.attemptKey());assert.equal(f.docs.get(root+'/whatsapp-live-delivery/'+f.attemptKey()).fields.conversationKey.stringValue,f.conversation('financeiro'));
 assert.equal((await f.send('agendamento','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).status,409);
 for(const state of ['sent','delivered','read','sent','failed'])assert.equal((await f.webhook({statuses:[f.receipt(state)]})).status,200);
 assert.equal(f.status(),'read');assert.deepEqual(f.counts(),{providerCalls:1,ledgerWrites:5});
 const stored=JSON.stringify([...f.docs]);for(const value of [sender,other,messageId,'wamid.inbound-one','Preciso de boleto','Mensagem ficticia','fixture detail',id,'fixture-meta-orchestrator'])assert(!stored.includes(value));
});
test('wrong signature, WABA, phone and unknown receipt never create or change delivery records',async()=>{
 const f=fixture();await f.open();await f.send();
 assert.equal((await f.webhook({statuses:[f.receipt('delivered')]},{sign:false})).status,403);
 assert.equal((await f.webhook({statuses:[f.receipt('delivered')]},{wabaId:'999999999999999'})).status,200);
 assert.equal((await f.webhook({statuses:[f.receipt('delivered')]},{phoneId:'999999999999999'})).status,200);
 assert.equal((await f.webhook({statuses:[f.receipt('delivered',{id:'wamid.unknown-fixture'})]})).status,200);
 assert.equal(f.status(),'accepted');assert.deepEqual(f.counts(),{providerCalls:1,ledgerWrites:2});
});
test('uncertain provider or failed stage consumes the reservation without retry',async()=>{
 for(const options of [{providerFailure:true},{ledgerFailure:true}]){const f=fixture(options);await f.open();const res=await f.send();assert.equal((await res.json()).status,'simulated_uncertain');assert.equal((await f.send()).status,409);assert.equal(f.counts().providerCalls,options.ledgerFailure?0:1);assert.equal(f.status(),options.ledgerFailure?undefined:'reserved');}
});
test('early signed read receipt is correlated before API response and cannot be downgraded',async()=>{
 const f=fixture();await f.open();f.onProviderResponse(async msg=>{assert.equal(f.status(),'reserved');const callback=msg.biz_opaque_callback_data;assert.equal(callback,f.attemptKey());
  assert.equal((await f.webhook({statuses:[f.receipt('read',{biz_opaque_callback_data:callback})]})).status,200);assert.equal(f.status(),'read');
  assert.equal((await f.webhook({statuses:[f.receipt('sent',{biz_opaque_callback_data:callback})]})).status,200);assert.equal(f.status(),'read');
 });const res=await f.send();assert.equal((await res.json()).status,'simulated_accepted');assert.equal(f.status(),'read');assert.deepEqual(f.counts(),{providerCalls:1,ledgerWrites:2});assert.equal((await f.send()).status,409);
});
test('early receipts without matching callback are not stored; bound ID supports fallback and mismatch is ignored',async()=>{
 const f=fixture();await f.open();f.onProviderResponse(async msg=>{assert.equal((await f.webhook({statuses:[f.receipt('sent'),f.receipt('delivered',{biz_opaque_callback_data:'f'.repeat(64)})]})).status,200);assert.equal(f.status(),'reserved');});await f.send();assert.equal(f.status(),'accepted');
 assert.equal((await f.webhook({statuses:[f.receipt('delivered')]})).status,200);assert.equal(f.status(),'delivered');
 assert.equal((await f.webhook({statuses:[f.receipt('read',{id:'wamid.other-fixture',biz_opaque_callback_data:f.attemptKey()})]})).status,200);assert.equal(f.status(),'delivered');assert.equal(f.counts().ledgerWrites,3);
});
test('concurrent signed early receipts converge to one primary and one index, without status regression',async()=>{
 const f=fixture();await f.open();f.onProviderResponse(async msg=>{
  const callback=msg.biz_opaque_callback_data;const responses=await Promise.all(['sent','read','delivered','read'].map(state=>f.webhook({statuses:[f.receipt(state,{biz_opaque_callback_data:callback})]})));
  assert(responses.every(r=>r.status===200));assert.equal(f.status(),'read');
 });await f.send();assert.equal(f.status(),'read');const paths=[...f.docs.keys()];assert.equal(paths.filter(p=>p.includes('/whatsapp-live-delivery/')).length,1);assert.equal(paths.filter(p=>p.includes('/whatsapp-live-delivery-index/')).length,1);assert.equal(f.counts().providerCalls,1);
});
test('live mode and real credentials remain prohibited',()=>{
 const f=fixture();assert.throws(()=>createPreparedMetaOrchestration({...f.options,mode:'live'}),/META_ORCHESTRATION_DISABLED/);assert.throws(()=>createPreparedMetaOrchestration({...f.options,fixtureToken:'nonfixture-token'}),/META_DRAFT_DISABLED/);
});
