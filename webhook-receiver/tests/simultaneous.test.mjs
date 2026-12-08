import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {routeTestReply,pauseFromManualEcho} from '../api/webhook.mjs';
import {conversationId} from '../lib/inbox.mjs';

test('simultaneous fictitious customers rotate across available members and retain independent bot state',async()=>{
 const original=global.fetch,secret='synthetic-concurrency',token='mock';
 const sv=stringValue=>({stringValue});
 const configA={recipient:'5521999999999'},configB={recipient:'5521888888888'},configC={recipient:'5521777777777'};
 const key=c=>'whatsapp-test-human-handoffs/'+conversationId(secret,c.recipient);
 const docs=new Map();let version=0,conflicts=0;
 let members=[{uid:'fake1',label:'Teste 01',sectors:['financeiro'],availability:'available'},{uid:'fake2',label:'Teste 02',sectors:['financeiro'],availability:'available'}];
 const save=(p,fields)=>{const d={fields:{...docs.get(p)?.fields,...fields},updateTime:'v'+(++version)};docs.set(p,d);return d;};
 const conflict=(p,pre)=>pre?.exists===false?docs.has(p):pre?.updateTime!==undefined&&docs.get(p)?.updateTime!==pre.updateTime;
 global.fetch=async(url,opts={})=>{
   const u=new URL(url);assert.equal(u.hostname,'firestore.googleapis.com');
   const method=opts.method??'GET',body=opts.body?JSON.parse(opts.body):null;
   if(u.pathname.endsWith('documents:commit')){
    const writes=body.writes.map(w=>({p:w.update.name.split('/documents/')[1],fields:w.update.fields,pre:w.currentDocument}));
    if(writes.some(w=>conflict(w.p,w.pre))){conflicts++;return new Response(null,{status:409});}
    for(const w of writes)save(w.p,w.fields);
    return Response.json({});
   }
   const p=u.pathname.split('/documents/')[1];
   if(p==='whatsapp-test-team/members')return Response.json({updateTime:'roster-v1',fields:{environment:sv('test'),revision:{integerValue:'1'},membersJson:sv(JSON.stringify(members))}});
   if(method==='PATCH'){if(conflict(p,{updateTime:u.searchParams.get('currentDocument.updateTime')}))return new Response(null,{status:409});return Response.json(save(p,body.fields));}
   if(method==='POST'){const k=p+'/'+u.searchParams.get('documentId');if(docs.has(k))return new Response(null,{status:409});return Response.json(save(k,body.fields));}
   const d=docs.get(p);return d?Response.json(d):new Response(null,{status:404});
 };
 try{
  const handoff=(id,c)=>routeTestReply({id,body:'fictitious request',sector:'financeiro',intent:{human:true}},c,token,secret,{handoffReply:'human'});
  assert.deepEqual(await Promise.all([handoff('wamid.fixtureA',configA),handoff('wamid.fixtureB',configB)]),['human','human']);
  const a=docs.get(key(configA)),b=docs.get(key(configB));
  assert.equal(a.fields.openingMessageKey.stringValue,createHmac('sha256',secret).update('inbox:incoming:wamid.fixtureA').digest('hex'));
  assert.equal(b.fields.openingMessageKey.stringValue,createHmac('sha256',secret).update('inbox:incoming:wamid.fixtureB').digest('hex'));
  assert.deepEqual(new Set([a.fields.assigneeUid.stringValue,b.fields.assigneeUid.stringValue]),new Set(['fake1','fake2']));
  assert(conflicts>=1,'concurrent rotation must retry a stale precondition');
  const cursor=docs.get('whatsapp-test-team-rotation/financeiro').updateTime;
  await handoff('wamid.fixtureA',configA);
  assert.equal(docs.get('whatsapp-test-team-rotation/financeiro').updateTime,cursor);
  assert.equal(await pauseFromManualEcho({id:'echoA',sentAt:Date.now()},configA,token,secret,a.fields.assigneeUid.stringValue),true);
  assert.equal(docs.get(key(configA)).fields.status.stringValue,'em_atendimento');
  assert.equal(docs.get(key(configB)).fields.status.stringValue,'pendente');
  assert.equal(await routeTestReply({id:'incomingA',body:'info',sector:'financeiro',intent:{}},configA,token,secret,{}),null);
  save(key(configA),{status:sv('resolvido'),updatedAt:{timestampValue:new Date().toISOString()}});
  assert.equal(await routeTestReply({id:'newA',body:'info',sector:'financeiro',intent:{}},configA,token,secret,{}),'info');
  assert.equal(await routeTestReply({id:'incomingB',body:'info',sector:'financeiro',intent:{}},configB,token,secret,{}),null);
  members=members.map(m=>({...m,availability:m.uid==='fake1'?'busy':'available'}));
  await handoff('wamid.fixtureC',configC);
  assert.equal(docs.get(key(configC)).fields.assigneeUid.stringValue,'fake2');
 }finally{global.fetch=original;}
});
