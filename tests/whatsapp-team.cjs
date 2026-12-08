// Integration fixture: two synthetic identities, actual server authorization and storage logic,
// in-memory Firebase/Firestore only. No external calls or real account creation.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const crypto=require('node:crypto');
const shared=require('../webhook-receiver/lib/training.mjs');
const cache={};
function load(relative){
  if(cache[relative])return cache[relative];
  const file=path.resolve(__dirname,'..',relative+'.ts');
  const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert.equal(out.diagnostics.length,0);
  const m={exports:{}};
  const localRequire=id=>id==='server-only'?{}:id==='next/server'?{NextResponse:{json:(body,options)=>Response.json(body,options)}}:id.startsWith('@/lib/')?load('src/'+id.slice(2)):id.endsWith('/training.mjs')?shared:id.endsWith('/module-control.mjs')?require('../webhook-receiver/lib/module-control.mjs'):id.startsWith('./')?load(path.posix.join(path.posix.dirname(relative),id)):require(id);
  new Function('require','module','exports',out.outputText)(localRequire,m,m.exports);
  return cache[relative]=m.exports;
}
const origin='https://preview.example.test',stamp='2027-01-01T00:00:00.000Z';
const manager='manager-fake',finance='finance-fake',appointments='appointments-fake',unlinked='unlinked-fake';
const f={uid:finance,label:'Teste 01',sectors:['financeiro'],availability:'available'};
const a={uid:appointments,label:'Teste 02',sectors:['agendamento'],availability:'available'};
const str=stringValue=>({stringValue});
let rev=1,version=1,members=[f,a],openingFixture=false,moduleDoc=null;
const id1='a'.repeat(64),id2='b'.repeat(64),id3='c'.repeat(64);
function handoff(id,sector,assigneeUid,assignee){
 return {name:'projects/mock-project/databases/crm-whatsapp/documents/whatsapp-test-human-handoffs/'+id,updateTime:stamp,fields:{environment:str('test'),sector:str(sector),status:str('pendente'),reason:str('human_requested'),assigneeUid:str(assigneeUid),assignee:str(assignee),createdAt:{timestampValue:stamp},updatedAt:{timestampValue:stamp}}};
}
const records=new Map([[id1,handoff(id1,'financeiro',finance,'Teste 01')],[id2,handoff(id2,'agendamento',appointments,'Teste 02')],[id3,handoff(id3,'agendamento',finance,'Teste 01')]]);
Object.assign(process.env,{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/whatsapp-embedded-signup',WHATSAPP_SIGNUP_ORIGIN:origin,FIREBASE_AUTH_API_KEY:'mock',NEXT_PUBLIC_WHATSAPP_TEST_AUTH_API_KEY:'mock-isolated',NEXT_PUBLIC_WHATSAPP_TEST_AUTH_PROJECT_ID:'florencio-whatsapp-auth-teste',WHATSAPP_ADMIN_UIDS:manager,WHATSAPP_FIRESTORE_PROJECT_ID:'mock-project',WHATSAPP_FIRESTORE_CLIENT_EMAIL:'mock@example.test',WHATSAPP_FIRESTORE_PRIVATE_KEY:crypto.generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})});
const archives=[];
const oldFetch=global.fetch;
global.fetch=async(url,opts={})=>{
  const u=new URL(String(url));const method=opts.method??'GET';
  if(u.hostname==='identitytoolkit.googleapis.com'){
    const id=JSON.parse(opts.body).idToken;
    if(u.searchParams.get('key')==='mock-isolated')return id==='isolated-fake'?Response.json({users:[{localId:'isolated-fake'}]}):Response.json({error:{message:'INVALID_ID_TOKEN'}},{status:400});
    return [manager,finance,appointments,unlinked].includes(id)?Response.json({users:[{localId:id}]}):Response.json({error:{message:'INVALID_ID_TOKEN'}},{status:400});
  }
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'mock'});
  assert.equal(u.hostname,'firestore.googleapis.com');
  if(u.pathname.endsWith('/databases/crm-whatsapp/documents:commit')){const writes=JSON.parse(opts.body).writes;assert.equal(writes.length,2);const doc=records.get(writes[0].update.name.split('/').pop());assert.equal(writes[0].currentDocument.updateTime,doc.updateTime);assert.equal(writes[1].currentDocument.exists,false);doc.fields={...doc.fields,...writes[0].update.fields};archives.push(writes[1].update);return Response.json({writeResults:[{},{}]});}
  assert(u.pathname.includes('/projects/mock-project/databases/crm-whatsapp/documents/'));
  if(u.pathname.includes('/whatsapp-test-control')){if(method==='GET')return moduleDoc?Response.json(moduleDoc):new Response(null,{status:404});if(method==='POST')assert.equal(u.searchParams.get('documentId'),'module');else assert.equal(u.searchParams.get('currentDocument.updateTime'),moduleDoc.updateTime);moduleDoc={fields:JSON.parse(opts.body).fields,updateTime:new Date(Date.parse(stamp)+Number(JSON.parse(opts.body).fields.revision.integerValue)*1000).toISOString()};return Response.json(moduleDoc);}
  if(u.pathname.endsWith('/whatsapp-test-reply-attempts'))return Response.json({documents:[{fields:{environment:str('test'),state:str('accepted'),createdAt:{timestampValue:new Date().toISOString()}}},{fields:{environment:str('production'),state:str('accepted'),createdAt:{timestampValue:new Date().toISOString()}}}]});
  if(u.pathname.endsWith('/whatsapp-test-service-metrics'))return Response.json({documents:archives});
  if(u.pathname.endsWith('/whatsapp-test-team/members')){
    const updateTime=new Date(Date.parse(stamp)+version*1000).toISOString();
    if(method==='PATCH'){assert.equal(u.searchParams.get('currentDocument.updateTime'),updateTime);const fields=JSON.parse(opts.body).fields;members=JSON.parse(fields.membersJson.stringValue);rev=Number(fields.revision.integerValue);version++;}
    return Response.json({updateTime,fields:{environment:str('test'),revision:{integerValue:String(rev)},membersJson:str(JSON.stringify(members))}});
  }
  if(u.pathname.endsWith('/whatsapp-test-inbox')){
    const message=(key,conversationId,body,at=stamp)=>({name:'projects/mock-project/databases/crm-whatsapp/documents/whatsapp-test-inbox/'+key.repeat(64),fields:{environment:str('test'),conversation:str('test-recipient'),...(conversationId?{conversationId:str(conversationId)}:{}),direction:str('incoming'),status:str('received'),body:str(body),createdAt:{timestampValue:at}}});
    if(u.searchParams.get('pageToken')==='fixture-next')return Response.json({documents:[message('d',id1,'Histórico fictício'),...(openingFixture?[message('1',id1,'Mensagem inicial','2026-12-31T23:59:59.000Z'),message('2',id1,'Ciclo anterior','2026-12-31T23:59:58.000Z')]:[])]});
    return Response.json({documents:[message('e',id2,'Outra conversa'),message('f',null,'Histórico legado sem identificação')],nextPageToken:'fixture-next'});
  }
  if(u.pathname.endsWith('/whatsapp-test-human-handoffs'))return Response.json({documents:[...records.values()]});
  const id=u.pathname.split('/').pop(),doc=records.get(id);if(!doc)return new Response(null,{status:404});
  if(method==='PATCH'){assert.equal(u.searchParams.get('currentDocument.updateTime'),doc.updateTime);doc.fields={...doc.fields,...JSON.parse(opts.body).fields};}
  return Response.json(doc);
};
async function main(){
 const route=load('src/app/api/whatsapp/team/route');
 const req=(user,method='GET',body,requestOrigin=origin)=>new Request(origin+'/api/whatsapp/team',{method,headers:{Authorization:'Bearer '+user,Origin:requestOrigin,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const get=async user=>{const response=await route.GET(req(user));assert.equal(response.status,200);return response.json();};
 const moduleAction=(user,enabled,revision,requestOrigin=origin)=>route.PATCH(req(user,'PATCH',{action:'module',enabled,revision},requestOrigin));
 assert.equal((await get(manager)).module.enabled,true);
 assert.equal((await moduleAction(finance,false,0)).status,403);
 assert.equal((await moduleAction(manager,false,0,'https://wrong.example.test')).status,403);
 assert.equal((await moduleAction(manager,false,0)).status,200);
 assert.equal((await get(manager)).module.enabled,false);
 assert.deepEqual((await get(finance)).items,[]);
 assert.equal((await route.PATCH(req(finance,'PATCH',{action:'availability',availability:'busy'}))).status,503);
 assert.equal((await load('src/app/api/whatsapp/inbox/route').GET(req(finance))).status,503);
 assert.equal((await moduleAction(manager,true,0)).status,409);
 assert.equal((await moduleAction(manager,true,1)).status,200);
 assert.equal((await get(manager)).module.enabled,true);
 assert.equal(records.size,3);

 const isolatedReq=(method='GET',body)=>new Request(origin+'/api/whatsapp/team',{method,headers:{Authorization:'Bearer isolated-fake','X-WhatsApp-Test-Auth':'isolated',Origin:origin,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const isolated=await route.GET(isolatedReq());assert.equal(isolated.status,200);assert.deepEqual(await isolated.json(),{uid:'testauth_isolated-fake',role:'unlinked',member:null,items:[],moduleEnabled:true});
 assert.equal((await route.GET(req('isolated-fake'))).status,403);
 assert.equal((await route.PUT(isolatedReq('PUT',{revision:1,members:[]}))).status,403);
 const all=await get(manager);assert.equal(all.role,'manager');assert.equal(all.items.length,3);assert.equal(all.team.members.length,2);
 const fv=await get(finance),av=await get(appointments);assert.equal(fv.role,'member');assert.equal(av.role,'member');
 assert.deepEqual(fv.items.map(i=>i.id),[id1]);assert.deepEqual(av.items.map(i=>i.id),[id2]);assert.equal(fv.team,undefined);assert.equal(av.team,undefined);
 const absent=await get(unlinked);assert.equal(absent.role,'unlinked');assert.deepEqual(absent.items,[]);assert.equal(absent.team,undefined);
 assert.equal((await route.GET(req('invalid-token'))).status,403);
 const patch=(user,action)=>route.PATCH(req(user,'PATCH',action));
 assert.equal((await patch(finance,{action:'handoff',id:id2,status:'em_atendimento'})).status,403);
 assert.equal((await patch(finance,{action:'handoff',id:id3,status:'em_atendimento'})).status,403);
 assert.equal((await patch(unlinked,{action:'handoff',id:id1,status:'em_atendimento'})).status,403);
 assert.equal((await route.PUT(req(finance,'PUT',{revision:1,members:[]}))).status,403);
 assert.equal((await route.PATCH(req(finance,'PATCH',{action:'availability',availability:'busy'},'https://wrong.example.test'))).status,403);
 const nr1=shared.pendingTeamNotice(fv.items,new Set()),nr2=shared.pendingTeamNotice(av.items,new Set());assert.equal(nr1.count,1);assert.equal(nr2.count,1);assert(nr1.hasNew&&nr2.hasNew);assert(!shared.pendingTeamNotice(fv.items,nr1.keys).hasNew);assert(!nr1.keys.has(id2+':'+stamp));assert(!nr2.keys.has(id1+':'+stamp));
 assert.equal((await patch(finance,{action:'availability',availability:'busy'})).status,200);assert.equal(members.find(m=>m.uid===finance).availability,'busy');assert.equal(members.find(m=>m.uid===appointments).availability,'available');
 assert.equal(shared.chooseAvailableMember(members,'financeiro'),null);assert.equal(shared.chooseAvailableMember(members,'agendamento').uid,appointments);
 assert.equal((await patch(finance,{action:'availability',availability:'available'})).status,200);assert.equal(shared.chooseAvailableMember(members,'financeiro').uid,finance);
 assert.equal((await patch(appointments,{action:'availability',availability:'unavailable'})).status,200);assert.equal(shared.chooseAvailableMember(members,'agendamento'),null);
 assert.equal((await patch(finance,{action:'handoff',id:id1,status:'em_atendimento'})).status,200);assert.equal((await patch(finance,{action:'handoff',id:id1,status:'resolvido'})).status,200);
 assert.equal(shared.pendingTeamNotice((await get(finance)).items,nr1.keys).count,0);assert.equal(shared.pendingTeamNotice((await get(appointments)).items,nr2.keys).count,1);
 // Transfer fixture: only the single open test conversation remains.
 records.clear();records.set(id1,handoff(id1,'financeiro',finance,'Teste 01'));
 records.get(id1).fields.status=str('em_atendimento');
 const inbox=load('src/app/api/whatsapp/inbox/route');
 const transferReq=(user,body,requestOrigin=origin)=>new Request(origin+'/api/whatsapp/inbox',{method:'PATCH',headers:{Authorization:'Bearer '+user,Origin:requestOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const inboxGet=user=>inbox.GET(new Request(origin+'/api/whatsapp/inbox',{headers:{Authorization:'Bearer '+user}}));
 const move={id:id1,sector:'agendamento',targetUid:appointments,expectedUpdatedAt:stamp};
 assert.equal((await inbox.PATCH(transferReq(finance,move))).status,409); // unavailable
 assert.equal((await patch(appointments,{action:'availability',availability:'available'})).status,200);
 assert.equal((await inbox.PATCH(transferReq(unlinked,move))).status,403);
 assert.equal((await inbox.PATCH(transferReq(appointments,move))).status,403);
 assert.equal((await inbox.PATCH(transferReq(finance,move,'https://wrong.example.test'))).status,403);
 const before=await (await inboxGet(finance)).json();assert.deepEqual(before.messages.map(m=>m.body),['Histórico fictício']);assert.equal(before.transfer.targets.length,2);
 // Multiple simultaneous synthetic conversations; verify selection and list scope.
 records.set(id2,handoff(id2,'agendamento',appointments,'Teste 02'));
 const selectedHistory=(user,id)=>inbox.GET(new Request(origin+'/api/whatsapp/inbox?conversationId='+id,{headers:{Authorization:'Bearer '+user}}));
 const managerList=await (await inboxGet(manager)).json();assert.deepEqual(managerList.conversations.map(h=>h.id),[id1,id2]);
 const financeList=await (await inboxGet(finance)).json();assert.deepEqual(financeList.conversations.map(h=>h.id),[id1]);
 const second=await (await selectedHistory(manager,id2)).json();assert.equal(second.selectedId,id2);assert.deepEqual(second.messages.map(m=>m.body),['Outra conversa']);
 const firstHistory=await (await selectedHistory(manager,id1)).json();assert.deepEqual(firstHistory.messages.map(m=>m.body),['Histórico fictício']);
 assert.equal((await selectedHistory(finance,id2)).status,403);
 assert.equal((await selectedHistory(appointments,id1)).status,403);
 records.delete(id2);
 openingFixture=true;
 records.get(id1).fields.openingMessageKey=str('1'.repeat(64));
 const opening=await (await inboxGet(finance)).json();assert.deepEqual(opening.messages.map(m=>m.body),['Mensagem inicial','Histórico fictício']);
 const result=await inbox.PATCH(transferReq(finance,move));assert.equal(result.status,200);const moved=(await result.json()).item;
 assert.equal(moved.status,'pendente');assert.equal(moved.sector,'agendamento');assert.equal(moved.assigneeUid,appointments);assert.equal(moved.createdAt,stamp);
 assert.equal((await inboxGet(finance)).status,403);
 const dest=await (await inboxGet(appointments)).json();assert.deepEqual(dest.messages.map(m=>m.body),['Mensagem inicial','Histórico fictício']);assert.equal(moved.openingMessageKey,'1'.repeat(64));openingFixture=false;assert.equal(dest.transfer.assignee,'Teste 02');
 assert(shared.pendingTeamNotice((await get(appointments)).items,new Set()).hasNew);
 assert.equal((await inbox.PATCH(transferReq(manager,move))).status,409); // stale revision
 assert.equal((await patch(appointments,{action:'handoff',id:id1,status:'em_atendimento'})).status,200);
 assert.equal((await patch(appointments,{action:'handoff',id:id1,status:'resolvido'})).status,200);
 assert.equal((await inboxGet(appointments)).status,403);
 // Measured lifecycle: finance assumes, transfers to appointments, who assumes and resolves.
 records.clear();
 const measured=handoff(id1,'financeiro',finance,'Teste 01');
 const start=new Date(Date.now()-60000).toISOString();
 Object.assign(measured.fields,{createdAt:{timestampValue:start},updatedAt:{timestampValue:start},metricsVersion:{integerValue:'1'},initialSector:str('financeiro'),firstAssumedAt:{nullValue:null},transferCount:{integerValue:'0'},transferRoutes:{mapValue:{fields:{}}},assumptions:{mapValue:{fields:{}}}});
 records.set(id1,measured);
 assert.equal((await patch(finance,{action:'handoff',id:id1,status:'em_atendimento'})).status,200);
 const first=records.get(id1).fields.firstAssumedAt.timestampValue;
 assert.equal((await inbox.PATCH(transferReq(finance,{...move,expectedUpdatedAt:records.get(id1).fields.updatedAt.timestampValue}))).status,200);
 assert.equal(records.get(id1).fields.transferCount.integerValue,'1');
 assert.equal((await patch(appointments,{action:'handoff',id:id1,status:'em_atendimento'})).status,200);
 assert.equal(records.get(id1).fields.firstAssumedAt.timestampValue,first);
 assert.equal((await patch(appointments,{action:'handoff',id:id1,status:'resolvido'})).status,200);
 assert.equal(archives.length,1);
 assert.equal(archives[0].fields.transferCount.integerValue,'1');
 assert.equal(archives[0].fields.finalSector.stringValue,'agendamento');
 const metricsRoute=load('src/app/api/whatsapp/metrics/route');
 const metrics=await (await metricsRoute.GET(req(manager))).json();
 assert.equal(metrics.metrics.resolutionShare.human,1);assert.equal(metrics.metrics.resolutionShare.bot,0);assert.equal(metrics.metrics.resolutionShare.humanPercent,100);const botArchive={fields:{environment:str('test'),version:{integerValue:'1'},resolutionMode:str('bot'),finalSector:str('agendamento'),createdAt:{timestampValue:start},closedAt:{timestampValue:new Date().toISOString()}}};const combined=load('src/lib/whatsapp/storage.server').managementMetrics([...archives,botArchive],[],[]);assert.equal(combined.resolutionShare.botPercent,50);assert.equal(combined.resolutionShare.humanPercent,50);assert.equal(combined.closed,1);assert.equal(metrics.metrics.bot.accepted,1);assert.equal(metrics.metrics.waitSla.met,1);assert.equal(metrics.metrics.timeline.reduce((n,d)=>n+d.closed,0),1);assert.equal(metrics.metrics.closed,1);assert.equal(metrics.metrics.open,0);assert(metrics.metrics.waitAverageSeconds>=59);assert(metrics.metrics.resolutionAverageSeconds>=metrics.metrics.waitAverageSeconds);
 assert.equal(metrics.metrics.transfers,1);assert.equal(metrics.metrics.sectorTransfers,1);assert.equal(metrics.metrics.routes.financeiro__agendamento,1);
 assert.deepEqual(metrics.metrics.productivity['Teste 01'],{assumed:1,resolved:0});
 assert.deepEqual(metrics.metrics.productivity['Teste 02'],{assumed:1,resolved:1});
  const filterReq=q=>new Request(origin+'/api/whatsapp/metrics?'+q,{headers:{Authorization:'Bearer '+manager}});
 const filtered=(await (await metricsRoute.GET(filterReq('sector=agendamento&attendant=Teste+02&waitMinutes=1&resolutionMinutes=1'))).json()).metrics;
 assert.equal(filtered.closed,1);assert.equal(filtered.bot.accepted,1);assert.equal(filtered.waitSla.measured,1);
 const empty=(await (await metricsRoute.GET(filterReq('sector=financeiro'))).json()).metrics;assert.equal(empty.closed,0);assert.equal(empty.waitSla.percent,null);
 const old=(await (await metricsRoute.GET(filterReq('from=2000-01-01&to=2000-01-02'))).json()).metrics;assert.equal(old.closed,0);assert.equal(old.bot.accepted,0);
 assert.equal((await metricsRoute.GET(filterReq('from=2027-01-02&to=2027-01-01'))).status,400);
 assert.equal((await metricsRoute.GET(req(finance))).status,403);
 assert.equal((await metricsRoute.GET(isolatedReq())).status,403);
 assert.equal((await patch(appointments,{action:'handoff',id:id1,status:'resolvido'})).status,409);
 assert.equal(archives.length,1);
 console.log('[WhatsApp team] PASS: two synthetic users; manager view, sector/ownership isolation, cross-user mutation denied, availability and personal notifications');
}
main().catch(e=>{console.error('[WhatsApp team] fixture failed:',e.message);process.exitCode=1;}).finally(()=>{global.fetch=oldFetch});

