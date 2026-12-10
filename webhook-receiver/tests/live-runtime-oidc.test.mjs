import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreparedLiveRuntime,inspectLiveOidcConfiguration,disabledLiveReceiver} from '../lib/live-runtime-oidc.mjs';

const env={GCP_PROJECT_ID:'studio-4254367347-1a796',GCP_PROJECT_NUMBER:'815408673372',GCP_SERVICE_ACCOUNT_EMAIL:'crm-whatsapp-live@studio-4254367347-1a796.iam.gserviceaccount.com',GCP_WORKLOAD_IDENTITY_POOL_ID:'crm-whatsapp-live-vercel',GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID:'vercel-crm-whatsapp-live',FIRESTORE_DATABASE_ID:'crm-whatsapp-live',VERCEL_ENV:'production',WHATSAPP_LIVE_ENABLED:'false'};
env.GCP_AUDIENCE=`https://iam.googleapis.com/projects/${env.GCP_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${env.GCP_WORKLOAD_IDENTITY_POOL_ID}/providers/${env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID}`;
const secrets={conversationSecret:Buffer.from(Array.from({length:32},(_,i)=>i+1)).toString('base64'),contactSecret:Buffer.from(Array.from({length:32},(_,i)=>i+33)).toString('base64'),budgetSecret:Buffer.from(Array.from({length:32},(_,i)=>i+65)).toString('base64'),adminUids:['fake_admin']};
const phone='123456789012345', sender='12025550101',now=Date.parse('2026-12-10T18:00:00Z');
const sv=stringValue=>({stringValue}),iv=integerValue=>({integerValue:String(integerValue)}),bv=booleanValue=>({booleanValue});
const root=`projects/${env.GCP_PROJECT_ID}/databases/crm-whatsapp-live/documents`;

function fixture(){
 const docs=new Map();let exchanges=0,requests=0,commits=0,version=0;
 const put=(path,fields)=>docs.set(root+'/'+path,{fields:{environment:sv('live'),schemaVersion:iv(1),...fields},updateTime:String(++version)});
 put('whatsapp-live-control/module',{enabled:bv(true)});
 put('whatsapp-live-control/send-policy',{phoneNumberId:sv(phone),inboundEnabled:bv(true),manualServiceEnabled:bv(true),templatesEnabled:bv(false),autoreplyEnabled:bv(false),historyImport:bv(false),monthlyLimit:iv(2)});
 const fetchImpl=async(url,opts)=>{requests++;assert.equal(url.origin,'https://firestore.googleapis.com');assert(url.pathname.startsWith('/v1/'+root));assert.equal(opts.headers.Authorization,'Bearer fixture-temporary-token');assert.equal(opts.redirect,'error');
  if(opts.method==='GET'){const d=docs.get(url.pathname.slice(4));return d?Response.json(d):new Response(null,{status:404});}
  assert.equal(url.pathname,'/v1/'+root+':commit');const {writes}=JSON.parse(opts.body);assert(writes.every(w=>w.update.name.startsWith(root+'/')&&w.currentDocument));
  for(const w of writes){const d=docs.get(w.update.name);if(w.currentDocument.exists===false&&d||w.currentDocument.updateTime&&d?.updateTime!==w.currentDocument.updateTime)return new Response(null,{status:409});}
  for(const w of writes){const old=docs.get(w.update.name);docs.set(w.update.name,{fields:w.updateMask?{...old.fields,...w.update.fields}:w.update.fields,updateTime:String(++version)});}commits++;return Response.json({});
 };
 const options={env,getOidcToken:async opts=>{assert.equal(opts.audience,env.GCP_AUDIENCE);return 'fixture-oidc-token';},externalAccountFactory:cfg=>({getAccessToken:async()=>{exchanges++;assert.equal(cfg.audience,'//'+env.GCP_AUDIENCE.slice(8));assert(cfg.service_account_impersonation_url.includes(env.GCP_SERVICE_ACCOUNT_EMAIL));assert.equal(await cfg.subject_token_supplier.getSubjectToken(),'fixture-oidc-token');return {token:'fixture-temporary-token'};}}),fetchImpl,clock:()=>now};
 return {options,docs,put,counts:()=>({exchanges,requests,commits})};
}

test('runtime accepts only the provisioned receiver and no private keys',()=>{
 assert.deepEqual(inspectLiveOidcConfiguration(env),{configurationValid:true,activationAllowed:false,invalid:[]});
 for(const [key,value] of [['FIRESTORE_DATABASE_ID','crm-whatsapp'],['FIRESTORE_DATABASE_ID','(default)'],['GCP_PROJECT_ID','other-project'],['GCP_SERVICE_ACCOUNT_EMAIL','another@studio-4254367347-1a796.iam.gserviceaccount.com'],['GCP_AUDIENCE','https://otro.example'],['VERCEL_ENV','preview'],['WHATSAPP_LIVE_ENABLED','true'],['GOOGLE_APPLICATION_CREDENTIALS','fixture'],['WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY','fixture'],['WHATSAPP_TEST_ACCESS_TOKEN','fixture']]){
  const result=inspectLiveOidcConfiguration({...env,[key]:value});assert.equal(result.configurationValid,false,key);assert(result.invalid.includes(key));assert.equal(result.activationAllowed,false);assert(!JSON.stringify(result).includes('fixture'));
 }
});
test('OIDC composition uses temporary token and exercises minimal storage, dedupe, quota with synthetic data',async()=>{
 const f=fixture(),runtime=createPreparedLiveRuntime(f.options);assert.equal(runtime.activationAllowed,false);assert.deepEqual(f.counts(),{exchanges:0,requests:0,commits:0});
 const service=await runtime.prepare(secrets);assert.equal(f.counts().exchanges,1);
 const input={phoneNumberId:phone,senderDigits:sender,messageId:'wamid.fixture-a',receivedAt:new Date(now-1000).toISOString(),sector:'financeiro'};
 const opened=await service.inbound.ingest(input);assert.equal(opened.status,'opened');assert.equal((await service.inbound.ingest(input)).status,'duplicate');
 const read=await service.readConversation({actorUid:'fake_admin',conversationKey:opened.conversationKey});assert.equal(read.phoneNumberId,phone);assert(!Object.hasOwn(read,'protectedContact'));
 const idA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',idB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',idC='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 assert.equal((await service.budget.reserve({phoneNumberId:phone,requestId:idA,limit:2})).reserved,true);
 assert.equal((await service.budget.reserve({phoneNumberId:phone,requestId:idA,limit:2})).reason,'duplicate');
 assert.equal((await service.budget.reserve({phoneNumberId:phone,requestId:idB,limit:2})).remaining,0);
 assert.equal((await service.budget.reserve({phoneNumberId:phone,requestId:idC,limit:2})).reason,'limit_reached');
 assert.equal(f.counts().commits,3);const stored=JSON.stringify([...f.docs]);for(const privateValue of [sender,input.messageId,idA,idB,'fixture-temporary-token','fixture-oidc-token'])assert(!stored.includes(privateValue));
});
test('disabled or wrong environment and failed token exchange never invoke Firestore',async()=>{
 const f=fixture();assert.throws(()=>createPreparedLiveRuntime({...f.options,env:{...env,VERCEL_ENV:'development'}}),/LIVE_RUNTIME_UNAVAILABLE/);
 const r=createPreparedLiveRuntime({...f.options,externalAccountFactory:()=>({getAccessToken:async()=>{throw Error('sensitive fixture');}})});
 await assert.rejects(r.prepare(secrets),{message:'LIVE_RUNTIME_UNAVAILABLE'});assert.equal(f.counts().requests,0);
});
test('public receiver remains 503 even when options appear enabled',async()=>{
 const r=disabledLiveReceiver({WHATSAPP_LIVE_ENABLED:'true'});assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'disabled',activationAllowed:false});assert.equal(r.headers.get('cache-control'),'no-store');
});
test('prepared Meta composition uses the OIDC session but performs no network or sends during preparation',async()=>{
 const f=fixture(),runtime=createPreparedLiveRuntime(f.options);let providerCalls=0;
 const options={...secrets,mode:'simulation',graphVersion:'v27.0',fixtureToken:'fixture-runtime-meta',correlationSecret:Buffer.from(Array.from({length:32},(_,i)=>i+97)).toString('base64'),wabaId:'223456789012345',phoneNumberId:phone,appSecret:'synthetic-signing-only',expectedOrigin:'https://fixture.invalid',verifyIdentity:async()=>{throw Error('fixture');},providerRequest:async()=>{providerCalls++;throw Error('must remain inactive');}};
 await assert.rejects(runtime.prepareMeta({...options,mode:'live'}),/LIVE_RUNTIME_UNAVAILABLE/);assert.equal(f.counts().exchanges,0);
 const service=await runtime.prepareMeta(options);assert.equal(service.activationAllowed,false);assert.equal(typeof service.receive,'function');assert.equal(typeof service.send,'function');assert.deepEqual(f.counts(),{exchanges:1,requests:0,commits:0});assert.equal(providerCalls,0);
});
