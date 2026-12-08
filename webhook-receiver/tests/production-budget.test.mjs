import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {billingMonth,createBudgetStore} from '../lib/production-budget.mjs';
import {createStagedServiceAdapter} from '../lib/staged-service-adapter.mjs';
const phone='123456789012345',other='223456789012345';
const ids=['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd'];
const fixed=Date.parse('2026-12-08T15:00:00Z');
function fixture(start=fixed){
 let now=start,revision=0,requests=0,conflicts=0,ambiguous=false;
 const docs=new Map(),secret=randomBytes(32).toString('base64'),root='projects/synthetic-project/databases/crm-whatsapp-live/documents';
 const request=async(url,opts)=>{
  const u=new URL(url);assert.equal(u.hostname,'firestore.googleapis.com');assert(u.pathname.startsWith('/v1/'+root));requests++;
  assert.equal(opts.headers.Authorization,'Bearer mock-token');
  if(opts.method==='GET'){
   const key=u.pathname.slice(4),doc=docs.get(key);
   return doc?Response.json(doc):new Response(null,{status:404});
  }
  assert.equal(u.pathname,'/v1/'+root+':commit');assert.equal(opts.method,'POST');
  const {writes}=JSON.parse(opts.body);assert.equal(writes.length,2);
  for(const write of writes){
   const d=docs.get(write.update.name),pre=write.currentDocument;
   if((pre.exists===false&&d)||(pre.updateTime!==undefined&&d?.updateTime!==pre.updateTime)){conflicts++;return new Response(null,{status:409});}
  }
  for(const write of writes)docs.set(write.update.name,{fields:write.update.fields,updateTime:'v'+(++revision)});
  if(ambiguous){ambiguous=false;throw Error('synthetic connection lost after commit');}
  return Response.json({});
 };
 const clock=()=>now;
 const store=createBudgetStore({projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'mock-token',secret,request,clock});
 const reserve=(requestId,limit=900,phoneNumberId=phone)=>store.reserve({requestId,limit,phoneNumberId});
 return {docs,reserve,store,clock,setTime:v=>{now=v;},ambiguous:()=>{ambiguous=true;},requests:()=>requests,conflicts:()=>conflicts,
  count:()=>[...docs.entries()].filter(([p])=>p.includes('/whatsapp-live-send-budget/')).map(([,v])=>Number(v.fields.attempts.integerValue)).sort((a,b)=>a-b)};
}
test('billing period uses Brasilia and duplicate survives calendar rollover',async()=>{
 const f=fixture(Date.parse('2026-12-01T02:59:59Z'));
 assert.equal(billingMonth(f.clock()),'2026-11');
 assert.deepEqual(await f.reserve(ids[0],1),{reserved:true,period:'2026-11',remaining:0});
 f.setTime(Date.parse('2026-12-01T03:00:00Z'));
 assert.equal(billingMonth(f.clock()),'2026-12');
 assert.deepEqual(await f.reserve(ids[0],1),{reserved:false,reason:'duplicate'});
 assert.deepEqual(await f.reserve(ids[1],1),{reserved:true,period:'2026-12',remaining:0});
 assert.deepEqual(f.count(),[1,1]);
});
test('concurrent attempts cannot exceed the last remaining slot',async()=>{
 const f=fixture();
 assert.equal((await f.reserve(ids[0],900)).reserved,true);
 // Synthetic state near the approved ceiling.
 const counter=[...f.docs.values()].find(d=>d.fields.attempts);counter.fields.attempts.integerValue='899';
 const results=await Promise.all([f.reserve(ids[1],900),f.reserve(ids[2],900)]);
 assert.equal(results.filter(r=>r.reserved).length,1);assert.equal(results.filter(r=>r.reason==='limit_reached').length,1);
 assert.deepEqual(f.count(),[900]);assert(f.conflicts()>0);
 assert.equal((await f.reserve(ids[3],900,other)).reserved,true);
 assert.deepEqual(f.count(),[1,900]);
 const encoded=JSON.stringify([...f.docs]);for(const value of [phone,other,...ids,'mock-token'])assert(!encoded.includes(value));
});
test('duplicate simultaneous request reserves exactly once',async()=>{
 const f=fixture(),results=await Promise.all([f.reserve(ids[0]),f.reserve(ids[0].toUpperCase())]);
 assert.equal(results.filter(r=>r.reserved).length,1);assert.equal(results.filter(r=>r.reason==='duplicate').length,1);assert.deepEqual(f.count(),[1]);
});
test('ambiguous commit stays reserved and cannot produce another attempt',async()=>{
 const f=fixture();f.ambiguous();await assert.rejects(f.reserve(ids[0]),/BUDGET_UNAVAILABLE/);
 assert.deepEqual(f.count(),[1]);assert.deepEqual(await f.reserve(ids[0]),{reserved:false,reason:'duplicate'});
});
test('invalid or test scope, excessive limits and damaged counters fail closed',async()=>{
 const f=fixture();
 for(const [id,limit,p] of [[ids[0],901,phone],[ids[0],900,'1432881259912328'],['not-uuid',900,phone],[ids[0],0,phone]])await assert.rejects(f.reserve(id,limit,p),/BUDGET_INVALID/);
 assert.equal(f.requests(),0);
 assert.equal((await f.reserve(ids[0],900)).reserved,true);
 const counter=[...f.docs.values()].find(d=>d.fields.attempts);counter.fields.attempts.integerValue='-1';
 await assert.rejects(f.reserve(ids[1]),/BUDGET_UNAVAILABLE/);
 assert.throws(()=>createBudgetStore({projectId:'synthetic-project',databaseId:'crm-whatsapp',accessToken:'mock-token',secret:randomBytes(32).toString('base64'),request:async()=>{throw Error('unexpected');}}),/BUDGET_INVALID/);
});
function staged(f,overrides={}){
 const actorUid='fake-manager',conversationKey='a'.repeat(64);let state={environment:'live-draft',actorUid,conversationKey,moduleEnabled:true,canSend:true,status:'em_atendimento',phoneNumberId:phone,monthlyLimit:2,lastInboundAt:new Date(fixed-1000).toISOString()},dispatches=0;
 const attempt=createStagedServiceAdapter({budgetStore:f.store,clock:f.clock,loadAuthorizedConversation:async()=>({...state}),simulateTransport:async()=>{dispatches++;return {status:'accepted'};},...overrides});
 const input={mode:'simulation',kind:'manual-service-text',actorUid,conversationKey,requestId:ids[0],body:'Mensagem fictícia de teste'};
 return {attempt,input,setState:v=>{state={...state,...v};},dispatched:()=>dispatches};
}
test('staged adapter blocks live mode, templates, unauthorized or stale conversations before reservation',async()=>{
 const f=fixture(),s=staged(f);
 assert.equal((await s.attempt({...s.input,mode:'live'})).status,'blocked');
 assert.equal((await s.attempt({...s.input,kind:'template'})).status,'blocked');
 s.setState({canSend:false});assert.equal((await s.attempt(s.input)).status,'blocked');
 s.setState({canSend:true,lastInboundAt:new Date(fixed-86400000).toISOString()});assert.equal((await s.attempt(s.input)).status,'blocked');
 assert.equal(f.requests(),0);assert.equal(s.dispatched(),0);
});
test('staged send reserves first, simulates one attempt, deduplicates and stops at ceiling',async()=>{
 const f=fixture(),s=staged(f);s.setState({monthlyLimit:1});
 assert.deepEqual(await s.attempt(s.input),{status:'simulated_accepted',remaining:0});
 assert.equal((await s.attempt(s.input)).status,'duplicate');
 assert.equal((await s.attempt({...s.input,requestId:ids[1]})).status,'limit_reached');
 assert.equal(s.dispatched(),1);assert.deepEqual(f.count(),[1]);
 assert(!JSON.stringify([...f.docs]).includes(s.input.body));
});
test('permission change after reservation blocks simulated send without refund',async()=>{
 const f=fixture();let reads=0,sends=0;
 const identity={actorUid:'fake-manager',conversationKey:'b'.repeat(64)};
 const s=createStagedServiceAdapter({budgetStore:f.store,clock:f.clock,loadAuthorizedConversation:async()=>({...identity,environment:'live-draft',canSend:++reads===1,moduleEnabled:true,status:'em_atendimento',phoneNumberId:phone,monthlyLimit:1,lastInboundAt:new Date(fixed-1000).toISOString()}),simulateTransport:async()=>{sends++;return {status:'accepted'};}});
 const result=await s({...identity,mode:'simulation',kind:'manual-service-text',requestId:ids[0],body:'Texto fictício'});
 assert.equal(result.status,'reserved_not_sent');assert.equal(sends,0);assert.deepEqual(f.count(),[1]);
});
test('simulated uncertain result is not retried and remains counted',async()=>{
 const f=fixture();let sends=0;const s=staged(f,{simulateTransport:async()=>{sends++;throw Error('mock timeout');}});
 assert.equal((await s.attempt(s.input)).status,'simulated_uncertain');assert.equal((await s.attempt(s.input)).status,'duplicate');assert.equal(sends,1);assert.deepEqual(f.count(),[1]);
});
