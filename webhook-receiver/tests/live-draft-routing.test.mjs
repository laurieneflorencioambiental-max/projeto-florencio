import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {createLiveDraftInboundStore} from '../lib/live-draft-inbound-store.mjs';
import {createLiveDraftRoutingAdmin} from '../lib/live-draft-routing.mjs';
const now=Date.parse('2026-12-08T15:00:00Z'),phone='123456789012345';
const sv=stringValue=>({stringValue}),bv=booleanValue=>({booleanValue}),iv=integerValue=>({integerValue:String(integerValue)});
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64),d='d'.repeat(64);
function fixture({enabled=true}={}){
 let version=0,commits=0,conflicts=0,onCommit=null;
 const root='projects/synthetic-project/databases/crm-whatsapp-live/documents/',docs=new Map(),conversationSecret=randomBytes(32).toString('base64'),contactSecret=randomBytes(32).toString('base64');
 function put(path,fields){docs.set(root+path,{fields:{environment:sv('live'),schemaVersion:iv(1),...fields},updateTime:'v'+(++version)});}
 put('whatsapp-live-control/module',{enabled:bv(true)});put('whatsapp-live-control/send-policy',{phoneNumberId:sv(phone),inboundEnabled:bv(true),historyImport:bv(false),roundRobinEnabled:bv(enabled)});
 const member=(key,sector,availability='available',other={})=>put('whatsapp-live-team/'+key,{memberKey:sv(key),enabled:bv(true),manualSend:bv(true),availability:sv(availability),sectors:{arrayValue:{values:[sv(sector)]}},...other});
 const roster=(sector,keys,last=null)=>put('whatsapp-live-routing/'+sector,{sector:sv(sector),enabled:bv(true),memberKeys:{arrayValue:{values:keys.map(sv)}},lastAssignedKey:last?sv(last):{nullValue:null}});
 member(a,'financeiro');member(b,'financeiro');member(c,'agendamento');member(d,'financeiro','busy');
 roster('financeiro',[a,b,d]);roster('agendamento',[c]);
 const request=async(url,opts)=>{
  const u=new URL(url);assert.equal(u.hostname,'firestore.googleapis.com');assert(u.pathname.startsWith('/v1/'+root.slice(0,-1)));
  if(opts.method==='GET'){const obj=docs.get(u.pathname.slice(4));return obj?Response.json(obj):new Response(null,{status:404});}
  if(opts.method==='PATCH'){
   const k=u.pathname.slice(4),previous=docs.get(k);if(!previous||u.searchParams.get('currentDocument.updateTime')!==previous.updateTime)return new Response(null,{status:409});
   docs.set(k,{fields:{...previous.fields,...JSON.parse(opts.body).fields},updateTime:'v'+(++version)});return Response.json({});
  }
  if(opts.method==='POST'&&u.searchParams.has('documentId')){
   const k=u.pathname.slice(4)+'/'+u.searchParams.get('documentId');if(docs.has(k))return new Response(null,{status:409});docs.set(k,{fields:JSON.parse(opts.body).fields,updateTime:'v'+(++version)});return Response.json({});
  }
  assert.equal(u.pathname,'/v1/'+root.slice(0,-1)+':commit');assert.equal(opts.method,'POST');
  const {writes}=JSON.parse(opts.body);assert([2,4].includes(writes.length));
  if(onCommit){const cb=onCommit;onCommit=null;cb(writes);}
  for(const w of writes){const previous=docs.get(w.update.name),p=w.currentDocument;if((p.exists===false&&previous)||(p.updateTime!==undefined&&previous?.updateTime!==p.updateTime)){conflicts++;return new Response(null,{status:409});}}
  for(const w of writes){const previous=docs.get(w.update.name);docs.set(w.update.name,{fields:w.updateMask?{...previous.fields,...w.update.fields}:w.update.fields,updateTime:'v'+(++version)});}commits++;return Response.json({});
 };
 const store=createLiveDraftInboundStore({projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'fake-token',conversationSecret,contactSecret,request,clock:()=>now});
 const admin=createLiveDraftRoutingAdmin({mode:'simulation',projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'fake-token',conversationSecret,adminUids:['fake_manager'],request,clock:()=>now});
 const memberByUid=(uid,sector)=>{const key=createHmac('sha256',Buffer.from(conversationSecret,'base64')).update('live-team-member:').update(uid).digest('hex');member(key,sector);return key;};
 const inbound=(index,sector='financeiro',sender='12025550'+String(index).padStart(3,'0'))=>store.ingest({phoneNumberId:phone,senderDigits:sender,messageId:'wamid.fixture-'+index,receivedAt:new Date(now-1000).toISOString(),sector});
 const conv=key=>docs.get(root+'whatsapp-live-conversations/'+key).fields;
 const cursor=sector=>docs.get(root+'whatsapp-live-routing/'+sector).fields.lastAssignedKey?.stringValue??null;
 return {docs,root,member,roster,inbound,conv,cursor,admin,memberByUid,commits:()=>commits,conflicts:()=>conflicts,onCommit:fn=>{onCommit=fn;}};
}
test('new conversations alternate available owners within each independent sector',async()=>{
 const f=fixture();
 const first=await f.inbound(1),second=await f.inbound(2),third=await f.inbound(3),schedule=await f.inbound(4,'agendamento');
 assert.deepEqual([first,second,third,schedule].map(r=>f.conv(r.conversationKey).assigneeKey.stringValue),[a,b,a,c]);
 assert.equal(f.cursor('financeiro'),a);assert.equal(f.cursor('agendamento'),c);
 assert.equal(f.docs.get(f.root+'whatsapp-live-team/'+a).fields.lastAutoAssignedAt.timestampValue,new Date(now).toISOString());
});
test('simultaneous new contacts serialize rotation and choose distinct available owners',async()=>{
 const f=fixture();const pair=await Promise.all([f.inbound(1),f.inbound(2)]);
 assert.deepEqual(pair.map(r=>f.conv(r.conversationKey).assigneeKey.stringValue).sort(),[a,b]);assert(f.conflicts()>0);assert.equal(f.commits(),2);
});
test('busy, unavailable and out-of-sector users are skipped; all unavailable means unassigned',async()=>{
 const f=fixture();f.member(a,'financeiro','unavailable');f.member(b,'agendamento','available');
 const result=await f.inbound(1);assert.equal(f.conv(result.conversationKey).assigneeKey.nullValue,null);assert.equal(f.cursor('financeiro'),null);
 f.member(b,'financeiro','available',{manualSend:bv(false)});
 const second=await f.inbound(2);assert.equal(f.conv(second.conversationKey).assigneeKey.nullValue,null);
});
test('availability change during assignment forces retry before assigning',async()=>{
 const f=fixture();f.onCommit(()=>f.member(a,'financeiro','busy'));
 const r=await f.inbound(1);assert.equal(f.conv(r.conversationKey).assigneeKey.stringValue,b);assert(f.conflicts()>0);assert.equal(f.cursor('financeiro'),b);
});
test('duplicate and subsequent message keep current owner and do not advance cursor',async()=>{
 const f=fixture(),first=await f.inbound(1);assert.equal((await f.inbound(1)).status,'duplicate');
 let next=await f.inbound(2,'agendamento','12025550001');assert.equal(next.status,'updated');assert.equal(next.conversationKey,first.conversationKey);
 assert.equal(f.conv(first.conversationKey).assigneeKey.stringValue,a);assert.equal(f.conv(first.conversationKey).sector.stringValue,'financeiro');assert.equal(f.cursor('financeiro'),a);
 next=await f.inbound(3);assert.equal(f.conv(next.conversationKey).assigneeKey.stringValue,b);
});
test('disabled or missing roster preserves unassigned queue and does not touch team or cursor',async()=>{
 const disabled=fixture({enabled:false});const r=await disabled.inbound(1);assert.equal(disabled.conv(r.conversationKey).assigneeKey.nullValue,null);assert.equal(disabled.cursor('financeiro'),null);
 const missing=fixture();missing.docs.delete(missing.root+'whatsapp-live-routing/financeiro');const x=await missing.inbound(1);assert.equal(missing.conv(x.conversationKey).assigneeKey.nullValue,null);
 assert.equal(missing.docs.get(missing.root+'whatsapp-live-team/'+a).fields.lastAutoAssignedAt,undefined);
});
test('manager configures roster of existing authorized members; incorrect identity and stale revisions are denied',async()=>{
 const f=fixture(),one=f.memberByUid('fake_one','comercial'),two=f.memberByUid('fake_two','comercial');f.memberByUid('fake_third','financeiro');
 const input={actorUid:'fake_manager',sector:'comercial',memberUids:['fake_one','fake_two'],expectedUpdateTime:null,enabled:true};
 assert.equal((await f.admin.saveRoster({...input,actorUid:'fake_one'})).status,'forbidden');
 assert.equal((await f.admin.saveRoster({...input,memberUids:['fake_one','fake_third']})).status,'invalid_target');
 assert.equal((await f.admin.saveRoster(input)).status,'simulated_updated');
 assert.equal((await f.admin.saveRoster(input)).status,'conflict');
 const first=await f.inbound(7,'comercial'),second=await f.inbound(8,'comercial');
 assert.deepEqual([f.conv(first.conversationKey).assigneeKey.stringValue,f.conv(second.conversationKey).assigneeKey.stringValue],[one,two]);
});
test('attendant changes own availability; rotation uses latest value and rejects stale change',async()=>{
 const f=fixture(),one=f.memberByUid('fake_one','comercial'),two=f.memberByUid('fake_two','comercial');
 await f.admin.saveRoster({actorUid:'fake_manager',sector:'comercial',memberUids:['fake_one','fake_two'],expectedUpdateTime:null,enabled:true});
 const updateTime=f.docs.get(f.root+'whatsapp-live-team/'+one).updateTime;
 assert.equal((await f.admin.setAvailability({actorUid:'fake_one',availability:'busy',expectedUpdateTime:updateTime})).status,'simulated_updated');
 assert.equal((await f.admin.setAvailability({actorUid:'fake_one',availability:'available',expectedUpdateTime:updateTime})).status,'conflict');
 assert.equal((await f.admin.setAvailability({actorUid:'fake_unlinked',availability:'available',expectedUpdateTime:updateTime})).status,'forbidden');
 const first=await f.inbound(9,'comercial');assert.equal(f.conv(first.conversationKey).assigneeKey.stringValue,two);
});
