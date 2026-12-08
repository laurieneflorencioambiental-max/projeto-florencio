import {createHmac,randomBytes} from 'node:crypto';
import {createIntegratedStagedService} from './integrated-staged-service.mjs';
import {createPreparedMetaServiceTransport} from './prepared-meta-service-transport.mjs';
// A fresh in-memory synthetic scenario per call. Never uses process.env,
// real databases, real account identifiers or network transport.
export async function runStagedHomologation(){
 const origin='https://fixture.invalid',root='projects/synthetic-project/databases/crm-whatsapp-live/documents/',phone='123456789012345',waba='223456789012345',now=Date.parse('2026-12-08T15:00:00Z');
 const manager='fake_manager',a='fake_finance_a',b='fake_finance_b',c='fake_schedule',contactA='12025550101',contactB='12025550102';
 const conversationSecret=randomBytes(32).toString('base64'),contactSecret=randomBytes(32).toString('base64'),budgetSecret=randomBytes(32).toString('base64'),appSecret=randomBytes(32).toString('hex');
 const sv=stringValue=>({stringValue}),bv=booleanValue=>({booleanValue}),iv=integerValue=>({integerValue:String(integerValue)});
 const docs=new Map(),attempts=[];let version=0;
 function put(path,fields){docs.set(root+path,{fields:{environment:sv('live'),schemaVersion:iv(1),...fields},updateTime:'v'+(++version)});}
 const digest=(prefix,value)=>createHmac('sha256',Buffer.from(conversationSecret,'base64')).update(prefix+':').update(value).digest('hex');
 const memberKey=uid=>digest('live-team-member',uid);
 function user(uid,sector){const key=memberKey(uid);put('whatsapp-live-team/'+key,{memberKey:sv(key),enabled:bv(true),manualSend:bv(true),availability:sv('available'),sectors:{arrayValue:{values:[sv(sector)]}}});}
 user(a,'financeiro');user(b,'financeiro');user(c,'agendamento');
 put('whatsapp-live-control/module',{enabled:bv(true)});
 put('whatsapp-live-control/send-policy',{phoneNumberId:sv(phone),roundRobinEnabled:bv(true),inboundEnabled:bv(true),manualServiceEnabled:bv(true),templatesEnabled:bv(false),autoreplyEnabled:bv(false),historyImport:bv(false),monthlyLimit:iv(2)});
 const simulatedStorage=async(url,opts)=>{
  const u=new URL(url);if(u.hostname!=='firestore.googleapis.com'||!u.pathname.startsWith('/v1/'+root.slice(0,-1)))throw Error('FIXTURE_PATH');
  const key=u.pathname.slice(4),previous=docs.get(key);
  if(opts.method==='GET')return previous?Response.json(previous):new Response(null,{status:404});
  if(opts.method==='PATCH'){if(!previous||u.searchParams.get('currentDocument.updateTime')!==previous.updateTime)return new Response(null,{status:409});docs.set(key,{fields:{...previous.fields,...JSON.parse(opts.body).fields},updateTime:'v'+(++version)});return Response.json({});}
  if(opts.method==='POST'&&u.searchParams.has('documentId')){
   const name=key+'/'+u.searchParams.get('documentId');if(docs.has(name))return new Response(null,{status:409});docs.set(name,{fields:JSON.parse(opts.body).fields,updateTime:'v'+(++version)});return Response.json({});
  }
  if(opts.method!=='POST'||u.pathname!=='/v1/'+root.slice(0,-1)+':commit')throw Error('FIXTURE_PATH');
  const {writes}=JSON.parse(opts.body);
  if(writes.some(w=>{const old=docs.get(w.update.name);return (w.currentDocument.exists===false&&old)||(w.currentDocument.updateTime&&old?.updateTime!==w.currentDocument.updateTime);}))return new Response(null,{status:409});
  for(const w of writes){const old=docs.get(w.update.name);docs.set(w.update.name,{fields:w.updateMask?{...old?.fields,...w.update.fields}:w.update.fields,updateTime:'v'+(++version)});}
  return Response.json({});
 };
 // Exercise the official API request shape, without sending anything to the network.
 const simulateProvider=createPreparedMetaServiceTransport({mode:'simulation',phoneNumberId:phone,graphVersion:'v27.0',fixtureToken:'fixture-transport-test',correlationSecret:randomBytes(32).toString('base64'),request:async(url,opts)=>{
  const target=new URL(url);if(target.hostname!=='graph.facebook.com'||target.pathname!=='/v27.0/'+phone+'/messages'||opts.method!=='POST'||opts.redirect!=='error')throw Error('FIXTURE_TRANSPORT');
  const message=JSON.parse(opts.body);attempts.push(message.to);return Response.json({messaging_product:'whatsapp',messages:[{id:'wamid.fixture-accepted-'+attempts.length}]});
 }});
 const service=createIntegratedStagedService({mode:'simulation',projectId:'synthetic-project',databaseId:'crm-whatsapp-live',accessToken:'fixture-token',conversationSecret,contactSecret,budgetSecret,adminUids:[manager],wabaId:waba,phoneNumberId:phone,appSecret,expectedOrigin:origin,verifyIdentity:async bearer=>{const uid=bearer.slice(7);if(![manager,a,b,c].includes(uid))throw Error('FIXTURE_AUTH');return uid;},request:simulatedStorage,simulateProvider,clock:()=>now});
 const post=(uid,body)=>new Request(origin+'/fixture',{method:'POST',headers:{authorization:'Bearer '+uid,origin,'content-type':'application/json'},body:JSON.stringify(body)});
 const check=[];
 function record(id,passed){check.push({id,passed:!!passed});}
 const roster=await service.manage(post(manager,{action:'roster',sector:'financeiro',memberUids:[a,b],expectedUpdateTime:null,enabled:true}));
 record('roster',roster.status===200);
 const messages=[{from:contactA,id:'wamid.fixture-a',timestamp:String((now-1000)/1000),type:'text',text:{body:'Preciso de boleto'}},{from:contactB,id:'wamid.fixture-b',timestamp:String((now-1000)/1000),type:'text',text:{body:'Preciso de boleto'}}];
 const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:waba,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages}}]}]});
 const signature=createHmac('sha256',appSecret).update(raw).digest('hex');
 const incoming=await service.receive(new Request(origin+'/fixture-incoming',{method:'POST',headers:{'x-hub-signature-256':'sha256='+signature},body:raw}));
 const received=await incoming.json();
 const keyA=digest('live-conversation',phone+':'+contactA),keyB=digest('live-conversation',phone+':'+contactB),row=k=>docs.get(root+'whatsapp-live-conversations/'+k);
 record('received',incoming.status===200&&received.counts?.opened===2&&!!row(keyA)&&!!row(keyB));
 if(!row(keyA)||!row(keyB))return {simulation:true,checks:check,passed:check.filter(x=>x.passed).length,total:check.length};
 record('rotation',row(keyA).fields.assigneeKey.stringValue===memberKey(a)&&row(keyB).fields.assigneeKey.stringValue===memberKey(b));
 const id1='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',id2='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',id3='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const send=(uid,key,id)=>service.send(post(uid,{conversationKey:key,requestId:id,body:'TESTE: Mensagem fictícia'}));
 const denied=await send(a,keyB,id1);record('isolation',denied.status===403&&attempts.length===0);
 const first=await send(a,keyA,id1),repeat=await send(a,keyA,id1);
 record('deduplication',first.status===200&&repeat.status===409&&attempts.length===1);
 const transfer=await service.manage(post(b,{action:'transfer',conversationKey:keyB,expectedUpdateTime:row(keyB).updateTime,targetUid:c,targetSector:'agendamento'}));
 const former=await send(b,keyB,id2),second=await send(c,keyB,id2);
 record('transfer',transfer.status===200&&former.status===403&&second.status===200&&row(keyB).fields.assigneeKey.stringValue===memberKey(c));
 record('destination',attempts.length===2&&attempts[0]===contactA&&attempts[1]===contactB);
 const limit=await send(a,keyA,id3);record('quota',limit.status===409&&attempts.length===2&&(await limit.json()).status==='limit_reached');
 const close=await service.manage(post(c,{action:'close',conversationKey:keyB,expectedUpdateTime:row(keyB).updateTime}));
 const closed=await send(c,keyB,id3);record('closed',close.status===200&&closed.status===403);
 const persisted=JSON.stringify([...docs]);record('privacy',![contactA,contactB,'Preciso de boleto','Mensagem fictícia',id1,id2,'fixture-token'].some(v=>persisted.includes(v)));
 return {simulation:true,checks:check,passed:check.filter(x=>x.passed).length,total:check.length};
}
