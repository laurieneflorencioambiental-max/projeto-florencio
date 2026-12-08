import {createStagedServiceAdapter} from './staged-service-adapter.mjs';
import {validLiveActor,validLiveConversationKey} from './live-draft-reader.mjs';
import {validServiceRequestId} from './production-budget.mjs';
import {fictionalText} from './inbox.mjs';

const result=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const LIMIT=4096;
async function boundedBody(req){
 if(!req.body)throw Error('INVALID');
 const reader=req.body.getReader(),parts=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>LIMIT){await reader.cancel();throw Error('INVALID');}parts.push(value);}}
 finally{reader.releaseLock();}
 const raw=Buffer.concat(parts.map(x=>Buffer.from(x)),bytes).toString('utf8');
 return JSON.parse(raw);
}
/**
 * Internal authenticated, simulation-only entry point. No registered HTTP
 * route, no provider credentials or live-mode override. Caller cannot
 * specify actor, role, recipient, quota, template or last inbound time.
 */
export function createAuthenticatedStagedGateway({expectedOrigin,verifyIdentity,budgetStore,loadAuthorizedConversation,simulateTransport,clock=Date.now}){
 if(typeof verifyIdentity!=='function'||typeof expectedOrigin!=='string')throw Error('GATEWAY_INVALID');
 let origin;try{origin=new URL(expectedOrigin);}catch{throw Error('GATEWAY_INVALID');}
 if(origin.protocol!=='https:'||origin.origin!==expectedOrigin)throw Error('GATEWAY_INVALID');
 const attempt=createStagedServiceAdapter({budgetStore,loadAuthorizedConversation,simulateTransport,clock});
 return async function handle(req){
  if(req.method!=='POST')return result(405,{status:'method_not_allowed'});
  if(req.headers.get('origin')!==expectedOrigin)return result(403,{status:'forbidden'});
  const authorization=req.headers.get('authorization');
  if(!authorization||!/^Bearer [^\s]{1,8192}$/.test(authorization)||req.headers.get('x-whatsapp-test-auth')==='isolated')return result(403,{status:'forbidden'});
  let actorUid;try{actorUid=await verifyIdentity(authorization);}catch{return result(403,{status:'forbidden'});}
  if(!validLiveActor(actorUid))return result(403,{status:'forbidden'});
  if(!req.headers.get('content-type')?.startsWith('application/json'))return result(415,{status:'invalid'});
  let input;try{input=await boundedBody(req);}catch{return result(400,{status:'invalid'});}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['conversationKey','requestId','body'].includes(k))||!validLiveConversationKey(input.conversationKey)||!validServiceRequestId(input.requestId)||typeof input.body!=='string'||!/^TESTE:\s*/i.test(input.body)||!fictionalText(input.body.replace(/^TESTE:\s*/i,'')))return result(400,{status:'invalid'});
  const outcome=await attempt({mode:'simulation',kind:'manual-service-text',actorUid,conversationKey:input.conversationKey,requestId:input.requestId,body:input.body});
  const status=outcome.status;
  if(status==='blocked')return result(403,{status});
  if(status==='invalid')return result(400,{status});
  if(['duplicate','limit_reached','contention','reserved_not_sent'].includes(status))return result(409,{status});
  if(status==='unavailable')return result(503,{status});
  if(!['simulated_accepted','simulated_rejected','simulated_uncertain'].includes(status))return result(503,{status:'unavailable'});
  return result(200,{...outcome,simulation:true});
 };
}
