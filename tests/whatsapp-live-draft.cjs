// Offline build fixture for the actual TypeScript/Firebase auth composition.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const gateway=require('../webhook-receiver/lib/authenticated-staged-gateway.mjs');
const root=path.join(__dirname,'../src/lib/whatsapp');
const cache=new Map();
function load(name){
 if(cache.has(name))return cache.get(name);
 const source=fs.readFileSync(path.join(root,name+'.ts'),'utf8');
 const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.equal(out.diagnostics.length,0);
 const module={exports:{}};
 const req=id=>id==='server-only'?{}:id==='./admin.server'?load('admin.server'):id.endsWith('/authenticated-staged-gateway.mjs')?gateway:require(id);
 new Function('require','module','exports',out.outputText)(req,module,module.exports);cache.set(name,module.exports);return module.exports;
}
const original=global.fetch;
const origin='https://preview.example.test',conversationKey='a'.repeat(64),now=Date.parse('2026-12-08T15:00:00Z');
Object.assign(process.env,{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/whatsapp-embedded-signup',WHATSAPP_SIGNUP_ORIGIN:origin,FIREBASE_AUTH_API_KEY:'synthetic-key'});
let verifications=0,reservations=0,sends=0;
global.fetch=async(url,opts)=>{
 const u=new URL(url);assert.equal(u.hostname,'identitytoolkit.googleapis.com');assert.equal(u.pathname,'/v1/accounts:lookup');assert.equal(u.searchParams.get('key'),'synthetic-key');verifications++;
 const token=JSON.parse(opts.body).idToken;
 return token==='verified-fixture'?Response.json({users:[{localId:'fake_manager'}]}):Response.json({error:{message:'INVALID_ID_TOKEN'}},{status:400});
};
(async()=>{
 const {createAuthenticatedLiveDraftHandler}=load('live-draft.server');
 const options={clock:()=>now,budgetStore:{reserve:async()=>{reservations++;return {reserved:true,period:'2026-12',remaining:899};}},loadAuthorizedConversation:async({actorUid,conversationKey:id})=>{assert.equal(actorUid,'fake_manager');assert.equal(id,conversationKey);return {environment:'live-draft',actorUid,conversationKey:id,moduleEnabled:true,canSend:true,status:'em_atendimento',phoneNumberId:'123456789012345',monthlyLimit:900,lastInboundAt:new Date(now-1000).toISOString()};},simulateTransport:async()=>{sends++;return {status:'accepted'};}};
 const handle=createAuthenticatedLiveDraftHandler(options);
 const request=(token,extra={})=>new Request(origin+'/fixture',{method:'POST',headers:{'content-type':'application/json',origin,authorization:'Bearer '+token},body:JSON.stringify({conversationKey,requestId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',body:'TESTE: Mensagem fictícia',...extra})});
 assert.equal((await handle(request('bad-token'))).status,403);
 assert.equal((await handle(request('verified-fixture',{actorUid:'someone_else'}))).status,400);
 const accepted=await handle(request('verified-fixture'));assert.equal(accepted.status,200);assert.equal((await accepted.json()).status,'simulated_accepted');
 assert.equal(verifications,3);assert.equal(reservations,1);assert.equal(sends,1);
 // Compile the actual Next.js homologation route using synthetic auth only.
 const routeSource=fs.readFileSync(path.join(__dirname,'../src/app/api/whatsapp/homologation/route.ts'),'utf8');
 const routeOut=ts.transpileModule(routeSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.equal(routeOut.diagnostics.length,0);
 const routeModule={exports:{}};
 const routeRequire=id=>id==='next/server'?{NextResponse:Response}:id==='@/lib/whatsapp/admin.server'?load('admin.server'):id.endsWith('/staged-homologation.mjs')?require('../webhook-receiver/lib/staged-homologation.mjs'):require(id);
 new Function('require','module','exports',routeOut.outputText)(routeRequire,routeModule,routeModule.exports);
 const {POST}=routeModule.exports;
 process.env.WHATSAPP_ADMIN_UIDS='fake_manager';
 const requestHomologation=(token,requestOrigin=origin,body)=>new Request(origin+'/api/whatsapp/homologation',{method:'POST',headers:{origin:requestOrigin,authorization:'Bearer '+token},body});
 assert.equal((await POST(requestHomologation('bad-token'))).status,403);
 assert.equal((await POST(requestHomologation('verified-fixture','https://wrong.example.test'))).status,403);
 assert.equal((await POST(requestHomologation('verified-fixture',origin,'data'))).status,400);
 const empty=await POST(requestHomologation('verified-fixture',origin,''));assert.equal(empty.status,200);
 const hom=await POST(requestHomologation('verified-fixture'));assert.equal(hom.status,200);const result=await hom.json();assert.equal(result.simulation,true);assert.equal(result.passed,10);assert.equal(result.total,10);
 process.env.VERCEL_ENV='production';assert.throws(()=>createAuthenticatedLiveDraftHandler(options),/LIVE_DRAFT_DISABLED/);
 assert.equal((await POST(requestHomologation('verified-fixture'))).status,503);
 console.log('[WhatsApp homologation] PASS: real preview route, manager guard, 10 simulated scenarios, production disabled');
 console.log('[WhatsApp live draft] PASS: actual Firebase identity composition; preview-only; no external send');
})().catch(e=>{console.error('[WhatsApp live draft] fixture failed',e.name);process.exitCode=1;}).finally(()=>{global.fetch=original;});
