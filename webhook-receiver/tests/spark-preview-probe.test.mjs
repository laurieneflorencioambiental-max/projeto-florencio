import test from 'node:test';
import assert from 'node:assert/strict';
import {canRunSparkPreviewProbe,runSparkPreviewProbe,sparkPreviewTarget} from '../lib/spark-preview-probe.mjs';

const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/whatsapp-embedded-signup',WHATSAPP_SPARK_PROBE_ENABLED:'true',WHATSAPP_FIRESTORE_PROJECT_ID:'studio-4254367347-1a796',WHATSAPP_FIRESTORE_CLIENT_EMAIL:'crm-whatsapp@studio-4254367347-1a796.iam.gserviceaccount.com'};
const stamp='2026-12-17T14:00:00.123456Z';
const testToken='synthetic-access-token';
function fixture({readMismatch=false,deleteConflict=false,forbidden=false}={}){
 let doc;const calls=[];
 const request=async(url,opts)=>{
  const u=new URL(url);calls.push({method:opts.method,url:u});assert.equal(u.origin,'https://firestore.googleapis.com');
  assert(u.pathname.startsWith('/v1/projects/crm-grupo-florencio-whatsapp/databases/(default)/documents/whatsapp-preview-connectivity'));
  assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer '+testToken);
  if(opts.method==='POST'){
   if(forbidden)return new Response(null,{status:403});
   const id=u.searchParams.get('documentId');assert.match(id,/^probe-[a-f0-9-]{36}$/);
   const fields=JSON.parse(opts.body).fields;assert.deepEqual(fields,{probe:{stringValue:'synthetic-whatsapp-preview'}});
   doc={name:u.pathname.slice(4)+'/'+id,updateTime:stamp,fields};
   return Response.json(doc);
  }
  assert.equal(u.pathname.slice(4),doc.name);
  if(opts.method==='GET'){assert.equal(u.searchParams.get('mask.fieldPaths'),'probe');return Response.json(readMismatch?{...doc,fields:{probe:{stringValue:'invalid'}}}:doc);}
  assert.equal(opts.method,'DELETE');assert.equal(u.searchParams.get('currentDocument.updateTime'),stamp);
  return new Response(null,{status:deleteConflict?412:204});
 };return {request,calls};
}
test('Spark probe denied with production, other branch, missing opt-in or non-test identity',async()=>{
 for(const override of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},{WHATSAPP_SPARK_PROBE_ENABLED:undefined},{WHATSAPP_FIRESTORE_PROJECT_ID:'other'},{WHATSAPP_FIRESTORE_CLIENT_EMAIL:'admin@example.invalid'}]){
  const candidate={...env,...override};assert.equal(canRunSparkPreviewProbe(candidate),false);
  assert.deepEqual(await runSparkPreviewProbe({env:candidate,accessToken:testToken,request:async()=>assert.fail('unexpected Google request')}),{status:'disabled'});
 }
});
test('Spark probe creates, verifies and conditionally removes only its synthetic record',async()=>{
 const f=fixture();const r=await runSparkPreviewProbe({env,accessToken:testToken,request:f.request});
 assert.deepEqual(r,{status:'passed',...sparkPreviewTarget});
 assert.deepEqual(f.calls.map(x=>x.method),['POST','GET','DELETE']);
});
test('Spark missing IAM is reported without fallback or further attempts',async()=>{
 const f=fixture({forbidden:true});assert.deepEqual(await runSparkPreviewProbe({env,accessToken:testToken,request:f.request}),{status:'iam_required'});assert.equal(f.calls.length,1);
});
test('Spark verification mismatch still cleans up and is not reported as success',async()=>{
 const f=fixture({readMismatch:true});assert.deepEqual(await runSparkPreviewProbe({env,accessToken:testToken,request:f.request}),{status:'verification_failed'});assert.equal(f.calls.at(-1).method,'DELETE');
});
test('Spark changed probe is not deleted without the original revision',async()=>{
 const f=fixture({deleteConflict:true});assert.deepEqual(await runSparkPreviewProbe({env,accessToken:testToken,request:f.request}),{status:'cleanup_unconfirmed'});assert.equal(f.calls.length,3);
});
