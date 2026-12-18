import assert from 'node:assert/strict';
import {test} from 'node:test';
import {simulateSparkReceipt} from '../lib/spark-receipt-simulation.mjs';

const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/whatsapp-embedded-signup',VERCEL_URL:'projeto-florencio-example-laurienes-projects.vercel.app'};
const oidc='offline.subject.signature',now=Date.parse('2026-12-18T17:20:00Z');
function stub({createStatus=200,alter}={}){
 let doc;const calls=[],counts={create:0,read:0};
 async function request(url,o){
  calls.push(url);
  const u=new URL(url);
  if(u.hostname==='sts.googleapis.com')return Response.json({access_token:'mock-sts'});
  if(u.hostname==='iamcredentials.googleapis.com'){
   assert.match(u.pathname,/crm-spark-inbox-reader@crm-grupo-florencio-whatsapp\.iam\.gserviceaccount\.com:generateAccessToken$/);
   return Response.json({accessToken:'mock-firestore'});
  }
  assert.equal(u.hostname,'firestore.googleapis.com');
  assert.equal(o.headers.Authorization,'Bearer mock-firestore');
  const path='/v1/projects/crm-grupo-florencio-whatsapp/databases/(default)/documents/whatsapp-spark-recebimento-simulado';
  if(o.method==='POST'){
   counts.create++;assert.equal(u.pathname,path);
   if(createStatus!==200)return new Response(null,{status:createStatus});
   if(doc)return new Response(null,{status:409});
   const id=u.searchParams.get('documentId');assert.match(id,/^sim-[a-f0-9]{24}$/);
   doc={name:path.slice(4)+'/'+id,...JSON.parse(o.body)};
   assert.deepEqual(doc.fields,{kind:{stringValue:'simulated_receipt'},receivedAt:{timestampValue:new Date(now).toISOString()}});
   return Response.json({});
  }
  assert.equal(o.method,'GET');counts.read++;
  assert.equal(u.pathname,'/v1/'+doc.name);
  return Response.json(alter?alter(doc):doc);
 }
 return {request,counts,calls};
}
test('creates and rereads exactly one synthetic document, with a stable ID per deploy',async()=>{
 const {request,counts,calls}=stub();
 const first=await simulateSparkReceipt({env,oidc,request,now});
 assert.equal(first.code,200);assert.equal(first.body.status,'verified');assert.equal(first.body.simulation,true);
 assert.deepEqual(counts,{create:1,read:1});
 const replay=await simulateSparkReceipt({env,oidc,request,now:now+1000});
 assert.equal(replay.body.status,'already_verified');assert.equal(replay.body.id,first.body.id);
 assert.ok(calls.every(url=>!/graph\.facebook|studio-425436|somerealsecret/.test(url)));
});
test('only the dedicated preview may attempt a network operation',async()=>{
 const {request,calls}=stub();
 for(const e of [{...env,VERCEL_ENV:'production'},{...env,VERCEL_GIT_COMMIT_REF:'main'},{...env,VERCEL_URL:'elsewhere.vercel.app'}]){
  assert.equal((await simulateSparkReceipt({env:e,oidc,request,now})).body.status,'disabled');
 }
 assert.equal((await simulateSparkReceipt({env,oidc:null,request,now})).body.status,'not_configured');
 assert.equal(calls.length,0);
});
test('rejects permission denial and cannot misreport a mismatched read as success',async()=>{
 for(const [options,status] of [[{createStatus:403},'not_configured'],[{alter:d=>({...d,fields:{...d.fields,kind:{stringValue:'meta_sandbox_message'}}})},'verify_manually']]){
  const {request}=stub(options);
  const r=await simulateSparkReceipt({env,oidc,request,now});
  assert.equal(r.code,503);assert.equal(r.body.status,status);
 }
});
