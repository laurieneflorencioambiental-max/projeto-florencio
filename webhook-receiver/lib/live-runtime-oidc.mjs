import {createLiveDraftInboundStore} from './live-draft-inbound-store.mjs';
import {createBudgetStore} from './production-budget.mjs';
import {createLiveDraftReader} from './live-draft-reader.mjs';
import {createPreparedMetaOrchestration} from './prepared-meta-orchestration.mjs';

// Only the independently provisioned receiver is trusted by Google Cloud.
const IDS=Object.freeze({
 GCP_PROJECT_ID:'studio-4254367347-1a796',
 GCP_PROJECT_NUMBER:'815408673372',
 GCP_SERVICE_ACCOUNT_EMAIL:'crm-whatsapp-live@studio-4254367347-1a796.iam.gserviceaccount.com',
 GCP_WORKLOAD_IDENTITY_POOL_ID:'crm-whatsapp-live-vercel',
 GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID:'vercel-crm-whatsapp-live',
 FIRESTORE_DATABASE_ID:'crm-whatsapp-live',
});
const provider=`iam.googleapis.com/projects/${IDS.GCP_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${IDS.GCP_WORKLOAD_IDENTITY_POOL_ID}/providers/${IDS.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID}`;
const root=`/v1/projects/${IDS.GCP_PROJECT_ID}/databases/${IDS.FIRESTORE_DATABASE_ID}/documents`;
const origin='https://firestore.googleapis.com';
const fail=()=>{throw Error('LIVE_RUNTIME_UNAVAILABLE');};
const allowedCollections=new Set(['whatsapp-live-control','whatsapp-live-conversations','whatsapp-live-inbound-events','whatsapp-live-send-reservations','whatsapp-live-send-budget','whatsapp-live-team','whatsapp-live-routing','whatsapp-live-delivery','whatsapp-live-delivery-index']);

export function inspectLiveOidcConfiguration(env={}) {
 const invalid=Object.entries({...IDS,GCP_AUDIENCE:'https://'+provider,VERCEL_ENV:'production'}).filter(([k,v])=>env[k]!==v).map(([k])=>k);
 // Do not accept credential files, persistent service account keys or pilot credentials.
 for(const k of Object.keys(env))if((k==='GOOGLE_APPLICATION_CREDENTIALS'||k==='WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY'||k==='WHATSAPP_TEST_FIRESTORE_PRIVATE_KEY'||k.startsWith('WHATSAPP_TEST_'))&&env[k])invalid.push(k);
 if(env.WHATSAPP_LIVE_ENABLED!==undefined&&env.WHATSAPP_LIVE_ENABLED!=='false')invalid.push('WHATSAPP_LIVE_ENABLED');
 return Object.freeze({configurationValid:invalid.length===0,activationAllowed:false,invalid:Object.freeze(invalid)});
}

function permittedDocument(path) {
 const parts=path.split('/');
 return parts.length===2&&allowedCollections.has(parts[0])&&/^[A-Za-z0-9_-]{1,160}$/.test(parts[1]);
}
/** Only the named database and known collection paths can be used. No redirect or arbitrary URL. */
function scopedRequest(fetchImpl,accessToken) {
 return async (input,options={})=>{
  let url;try{url=new URL(input);}catch{return fail();}
  if(url.origin!==origin||url.username||url.password||url.hash||!url.pathname.startsWith(root)||typeof options.method!=='string')return fail();
  const suffix=url.pathname.slice(root.length);
  if(suffix===':commit') {
   if(options.method!=='POST'||url.search)return fail();
   let payload;try{payload=JSON.parse(options.body);}catch{return fail();}
   if(!Array.isArray(payload.writes)||payload.writes.length===0||payload.writes.length>12||payload.writes.some(w=>typeof w?.update?.name!=='string'||!w.update.name.startsWith(root.slice(4)+'/')||!permittedDocument(w.update.name.slice(root.length-4+1))||!w.currentDocument))return fail();
  }else{
   if(!suffix.startsWith('/')||!permittedDocument(suffix.slice(1))||!['GET','PATCH'].includes(options.method))return fail();
   if(options.method==='PATCH'&&!url.searchParams.has('currentDocument.updateTime'))return fail();
  }
  try{return await fetchImpl(url,{...options,headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail();}
 };
}

/** Internal composition; deliberately not exported through any HTTP route.
 * A caller supplies verified credential factories from the official SDKs.
 * The returned operations are never wired into public routes in this release.
 */
export function createPreparedLiveRuntime({env, getOidcToken, externalAccountFactory, fetchImpl, clock=Date.now}) {
 if(!inspectLiveOidcConfiguration(env).configurationValid||typeof getOidcToken!=='function'||typeof externalAccountFactory!=='function'||typeof fetchImpl!=='function'||typeof clock!=='function')return fail();
 async function exchange(){
  try{
   const client=externalAccountFactory({type:'external_account',audience:'//'+provider,subject_token_type:'urn:ietf:params:oauth:token-type:jwt',token_url:'https://sts.googleapis.com/v1/token',service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+IDS.GCP_SERVICE_ACCOUNT_EMAIL+':generateAccessToken',scopes:['https://www.googleapis.com/auth/datastore'],subject_token_supplier:{getSubjectToken:()=>getOidcToken({audience:'https://'+provider})}});
   const {token}=await client.getAccessToken();if(typeof token!=='string'||!token)return fail();
   return {projectId:IDS.GCP_PROJECT_ID,databaseId:IDS.FIRESTORE_DATABASE_ID,accessToken:token,request:scopedRequest(fetchImpl,token),clock};
  }catch{return fail();}
 }
 return Object.freeze({activationAllowed:false,
  async prepare({conversationSecret,contactSecret,budgetSecret,adminUids}) {
   if(new Set([conversationSecret,contactSecret,budgetSecret]).size!==3)return fail();
   const session=await exchange();
   // Prepare the same minimal persistence and atomic quota implementation that
   // passed the draft tests. Real invocation remains gated outside this module.
   return Object.freeze({inbound:createLiveDraftInboundStore({...session,conversationSecret,contactSecret}),budget:createBudgetStore({...session,secret:budgetSecret}),readConversation:createLiveDraftReader({...session,conversationKeySecret:conversationSecret,adminUids,includeProtectedContact:false})});
  },
  async prepareMeta(options){
   // This integration is still a fixture-only contract. Actual provider tokens
   // and enabling flags are rejected by the composition. No HTTP route calls it.
   if(options?.mode!=='simulation'||typeof options?.providerRequest!=='function'||typeof options?.fixtureToken!=='string'||! /^fixture-[A-Za-z0-9_-]{8,80}$/.test(options.fixtureToken))return fail();
   const session=await exchange();
   return createPreparedMetaOrchestration({...options,...session});
  }
 });
}

// A deployment cannot activate itself by setting an environment variable.
export function disabledLiveReceiver(){return Response.json({status:'disabled',activationAllowed:false},{status:503,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});}
