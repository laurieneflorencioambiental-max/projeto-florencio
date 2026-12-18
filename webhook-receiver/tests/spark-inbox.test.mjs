import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSparkInbox} from '../lib/spark-inbox.mjs';

const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/whatsapp-embedded-signup'};
const oidc='eyMock.header.signature';
const base='projects/crm-grupo-florencio-whatsapp/databases/(default)/documents/whatsapp-spark-inbox-homologacao/';
const scenarios={'catalog-v1':'catalog-v1','sim-comercial':'commercial-v1','sim-agendamento':'schedule-v1'};
function fake({sts=200,identity=200,firestore=200,alter}={}){
 const calls=[];
 const request=async (url,options)=>{
  calls.push({url,options});
  if(url==='https://sts.googleapis.com/v1/token')return Response.json({access_token:'sts-test'},{status:sts});
  if(url.startsWith('https://iamcredentials.googleapis.com/'))return Response.json({accessToken:'spark-test'},{status:identity});
  const name=new URL(url).pathname.slice(4),id=name.split('/').at(-1);
  assert.equal(name,base+id);assert.equal(options.method,'GET');
  assert.equal(options.headers.Authorization,'Bearer spark-test');
  assert.equal(new URL(url).search,'?mask.fieldPaths=scenario');
  const doc={name,fields:{scenario:{stringValue:scenarios[id]},unexpected:{stringValue:'NEVER_EXPOSE'}}};
  return Response.json(alter?alter(doc):doc,{status:firestore});
 };
 return {calls,request};
}
test('production and other branches make no network calls',async()=>{
 const {calls,request}=fake();
 for(const wrong of [{...env,VERCEL_ENV:'production'},{...env,VERCEL_GIT_COMMIT_REF:'main'},{}]){
  assert.equal((await readSparkInbox({env:wrong,oidc,request})).code,404);
 }
 assert.equal(calls.length,0);
});
test('manager service sees exactly two synthetic catalog items with one Firestore read',async()=>{
 const {calls,request}=fake();
 const {code,body}=await readSparkInbox({env,oidc,request});
 assert.equal(code,200);assert.equal(body.source,'spark');
 assert.deepEqual(body.conversations.map(x=>x.id),['sim-comercial','sim-agendamento']);
 assert.equal(calls.length,3);
 assert.equal(calls[0].options.headers.Authorization,undefined);
 assert.equal(JSON.parse(calls[0].options.body).subjectToken,oidc);
 assert.equal(calls[1].options.headers.Authorization,'Bearer sts-test');
 assert.deepEqual(JSON.parse(calls[1].options.body),{scope:['https://www.googleapis.com/auth/datastore'],lifetime:'600s'});
 assert.match(calls[2].url,/\/catalog-v1\?mask/);
});
test('each selection reads only its own fixed document and does not leak raw fields',async()=>{
 for(const [selected,expected,other] of [
  ['sim-comercial',/planos/,/agendamento/],['sim-agendamento',/agendamento/,/planos/],
 ]){
  const {calls,request}=fake();
  const {body}=await readSparkInbox({env,oidc,selected,request});
  assert.equal(body.selectedId,selected);assert.equal(body.messages.length,1);
  assert.match(body.messages[0].text,expected);assert.doesNotMatch(JSON.stringify(body.messages),other);
  assert.doesNotMatch(JSON.stringify(body),/NEVER_EXPOSE|spark-test|sts-test/);
  assert.equal(calls.length,3);assert.ok(calls[2].url.endsWith('/'+selected+'?mask.fieldPaths=scenario'));
 }
});
test('malformed IDs and missing workload identity do not reach Google',async()=>{
 const {calls,request}=fake();
 for(const selected of ['../../real','__proto__','unexpected','']){
  assert.equal((await readSparkInbox({env,oidc,selected,request})).code,404);
 }
 assert.equal((await readSparkInbox({env,oidc:null,request})).body.status,'not_configured');
 assert.equal(calls.length,0);
});
test('failed identity exchange stops without trying legacy paths or credentials',async()=>{
 for(const [opts,n] of [[{sts:403},1],[{identity:403},2]]){
  const {calls,request}=fake(opts);
  assert.equal((await readSparkInbox({env,oidc,request})).body.status,'not_configured');
  assert.equal(calls.length,n);
 }
});
test('missing or forbidden documents are not returned as successful empty history',async()=>{
 for(const [firestore,status] of [[404,'fixtures_missing'],[403,'not_configured'],[429,'unavailable']]){
  const {request}=fake({firestore});
  assert.equal((await readSparkInbox({env,oidc,request})).body.status,status);
 }
});
test('rejects mismatched document identity or marker, including other conversations',async()=>{
 for(const alter of [
  doc=>({...doc,name:base+'sim-agendamento'}),
  doc=>({...doc,fields:{scenario:{stringValue:'schedule-v1'}}}),
 ]){
  const {request}=fake({alter});
  assert.equal((await readSparkInbox({env,oidc,selected:'sim-comercial',request})).body.status,'unavailable');
 }
});
