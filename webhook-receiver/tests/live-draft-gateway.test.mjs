import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {createLiveDraftReader} from '../lib/live-draft-reader.mjs';
import {createAuthenticatedStagedGateway} from '../lib/authenticated-staged-gateway.mjs';
import {createBudgetStore} from '../lib/production-budget.mjs';

const origin='https://preview.example.test',projectId='synthetic-project',databaseId='crm-whatsapp-live';
const manager='fake_manager',finance='fake_finance',schedule='fake_schedule',phoneNumberId='123456789012345';
const a='a'.repeat(64),b='b'.repeat(64),one='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',two='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const now=Date.parse('2026-12-08T15:00:00Z');
const sv=stringValue=>({stringValue}),bv=booleanValue=>({booleanValue}),iv=integerValue=>({integerValue:String(integerValue)});
function fixture(){
 const key=randomBytes(32).toString('base64'),budgetSecret=randomBytes(32).toString('base64'),root='projects/'+projectId+'/databases/'+databaseId+'/documents/';
 const actorKey=uid=>createHmac('sha256',Buffer.from(key,'base64')).update('live-team-member:').update(uid).digest('hex');
 const docs=new Map();let version=0,readCount=0,writes=0,simulated=0,auths=0,unavailable=false;
 const path=(p)=>root+p;
 const put=(p,fields)=>docs.set(path(p),{updateTime:'v'+(++version),fields:{environment:sv('live'),schemaVersion:iv(1),...fields}});
 const control='whatsapp-live-control/module',policy='whatsapp-live-control/send-policy';
 put(control,{enabled:bv(true)});
 put(policy,{manualServiceEnabled:bv(true),templatesEnabled:bv(false),autoreplyEnabled:bv(false),historyImport:bv(false),phoneNumberId:sv(phoneNumberId),monthlyLimit:iv(2)});
 const team=(uid,sector)=>put('whatsapp-live-team/'+actorKey(uid),{memberKey:sv(actorKey(uid)),enabled:bv(true),manualSend:bv(true),sectors:{arrayValue:{values:[sv(sector)]}}});
 team(finance,'financeiro');team(schedule,'agendamento');
 const conv=(id,uid,sector)=>put('whatsapp-live-conversations/'+id,{conversationKey:sv(id),phoneNumberId:sv(phoneNumberId),sector:sv(sector),assigneeKey:sv(actorKey(uid)),status:sv('em_atendimento'),lastInboundAt:{timestampValue:new Date(now-1000).toISOString()}});
 conv(a,finance,'financeiro');conv(b,schedule,'agendamento');
 const request=async(url,opts)=>{
  const u=new URL(url);assert.equal(u.hostname,'firestore.googleapis.com');assert(u.pathname.startsWith('/v1/'+root.slice(0,-1)));assert.equal(opts.headers.Authorization,'Bearer synthetic-token');
  if(unavailable)return new Response(null,{status:503});
  if(opts.method==='GET'){readCount++;const doc=docs.get(u.pathname.slice(4));return doc?Response.json(doc):new Response(null,{status:404});}
  const tx=JSON.parse(opts.body);assert.equal(u.pathname,'/v1/'+root.slice(0,-1)+':commit');
  for(const op of tx.writes){assert(/whatsapp-live-send-(budget|reservations)\//.test(op.update.name));const old=docs.get(op.update.name);if((op.currentDocument.exists===false&&old)||(op.currentDocument.updateTime&&old?.updateTime!==op.currentDocument.updateTime))return new Response(null,{status:409});}
  for(const op of tx.writes){writes++;docs.set(op.update.name,{updateTime:'v'+(++version),fields:op.update.fields});}
  return Response.json({});
 };
 const loadAuthorizedConversation=createLiveDraftReader({projectId,databaseId,accessToken:'synthetic-token',conversationKeySecret:key,adminUids:[manager],request});
 const budgetStore=createBudgetStore({projectId,databaseId,accessToken:'synthetic-token',secret:budgetSecret,request,clock:()=>now});
 const gateway=createAuthenticatedStagedGateway({expectedOrigin:origin,verifyIdentity:async bearer=>{auths++;const uid=bearer.slice(7);if(![manager,finance,schedule,'testauth_fake'].includes(uid))throw Error('bad identity');return uid;},budgetStore,loadAuthorizedConversation,simulateTransport:async()=>{simulated++;return {status:'accepted'};},clock:()=>now});
 function req(uid,conversationKey=a,requestId=one,extra={},requestOrigin=origin){return new Request(origin+'/internal-fixture',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+uid,origin:requestOrigin},body:JSON.stringify({conversationKey,requestId,body:'TESTE: Mensagem fictícia',...extra})});}
 return {docs,put,control,policy,path,actorKey,request,loadAuthorizedConversation,gateway,req,setUnavailable:v=>{unavailable=v;},counts:()=>({readCount,writes,simulated,auths})};
}
test('auth gateway rejects unverified identity, wrong origin, isolated account and caller-supplied actor or recipient',async()=>{
 const f=fixture();
 for(const request of [f.req('invalid'),f.req(finance,a,one,{},'https://unrelated.example.test'),f.req('testauth_fake'),f.req(finance,a,one,{actorUid:manager}),f.req(finance,a,one,{recipient:'12345678901'}),f.req(finance,a,one,{mode:'live'}),f.req(finance,a,one,{body:'Mensagem sem marcador'})])assert([400,403].includes((await f.gateway(request)).status));
 assert.equal(f.counts().readCount,0);assert.equal(f.counts().writes,0);assert.equal(f.counts().simulated,0);
});
test('member sees only own authorized conversation; manager may send from assigned or active conversation',async()=>{
 const f=fixture();
 assert.equal((await f.gateway(f.req(finance,b))).status,403);
 assert.equal((await f.gateway(f.req(schedule,a))).status,403);
 assert.equal(f.counts().writes,0);
 let res=await f.gateway(f.req(finance,a));assert.equal(res.status,200);assert.equal((await res.json()).status,'simulated_accepted');
 res=await f.gateway(f.req(manager,b,two));assert.equal(res.status,200);assert.equal((await res.json()).simulation,true);
 assert.equal(f.counts().writes,4);assert.equal(f.counts().simulated,2);
 assert.equal((await f.gateway(f.req(schedule,b,two))).status,409);
 assert.equal(f.counts().simulated,2);
});
test('missing control, closed conversation, disabled member, wrong account and expired window block before reservation',async()=>{
 const f=fixture(),control=f.docs.get(f.path(f.control));
 f.docs.delete(f.path(f.control));assert.equal((await f.gateway(f.req(finance))).status,403);
 f.docs.set(f.path(f.control),control);const conv=f.docs.get(f.path('whatsapp-live-conversations/'+a));
 conv.fields.status=sv('resolvido');assert.equal((await f.gateway(f.req(finance))).status,403);
 conv.fields.status=sv('em_atendimento');conv.fields.phoneNumberId=sv('1432881259912328');assert.equal((await f.gateway(f.req(finance))).status,403);
 conv.fields.phoneNumberId=sv(phoneNumberId);conv.fields.lastInboundAt={timestampValue:new Date(now-86400000).toISOString()};assert.equal((await f.gateway(f.req(finance))).status,403);
 conv.fields.lastInboundAt={timestampValue:new Date(now-1000).toISOString()};const member=f.docs.get(f.path('whatsapp-live-team/'+f.actorKey(finance)));member.fields.enabled=bv(false);
 assert.equal((await f.gateway(f.req(finance))).status,403);
 assert.equal(f.counts().writes,0);assert.equal(f.counts().simulated,0);
});
test('unavailable storage and unauthorized policy prevent dispatch; no data writes on failure',async()=>{
 const f=fixture();f.setUnavailable(true);assert.equal((await f.gateway(f.req(manager))).status,503);
 f.setUnavailable(false);let rule=f.docs.get(f.path(f.policy));rule.fields.templatesEnabled=bv(true);assert.equal((await f.gateway(f.req(manager))).status,403);
 rule.fields.templatesEnabled=bv(false);rule.fields.monthlyLimit=iv(901);assert.equal((await f.gateway(f.req(manager))).status,403);
 assert.equal(f.counts().writes,0);assert.equal(f.counts().simulated,0);
});
test('gateway enforces body size and does not store message text in quota records',async()=>{
 const f=fixture();const oversize=f.req(finance,a,one,{body:'TESTE: '+ 'x'.repeat(5000)});assert.equal((await f.gateway(oversize)).status,400);
 assert.equal(f.counts().writes,0);
 const res=await f.gateway(f.req(finance));assert.equal(res.status,200);
 const stored=JSON.stringify([...f.docs.entries()].filter(([k])=>k.includes('whatsapp-live-send-')));
 for(const value of ['Mensagem fictícia',manager,finance,one,phoneNumberId,'synthetic-token'])assert(!stored.includes(value));
});
