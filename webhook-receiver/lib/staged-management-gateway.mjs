import {validLiveActor,validLiveConversationKey} from './live-draft-reader.mjs';
const sectors=new Set(['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento']);
const response=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
async function readInput(req){
 if(!req.body)throw Error('INVALID');const reader=req.body.getReader(),parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw Error('INVALID');}parts.push(Buffer.from(value));}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(parts,size).toString('utf8'));
}
const revision=v=>typeof v==='string'&&v.length>0&&v.length<=128;
const exact=(input,keys)=>Object.keys(input).length===keys.length&&keys.every(k=>Object.hasOwn(input,k));
// Authenticated internal route contract. No registered live route.
export function createStagedManagementGateway({expectedOrigin,verifyIdentity,transition,routingAdmin}){
 let u;try{u=new URL(expectedOrigin);}catch{throw Error('MANAGEMENT_INVALID');}
 if(u.protocol!=='https:'||u.origin!==expectedOrigin||typeof verifyIdentity!=='function'||typeof transition!=='function'||typeof routingAdmin?.setAvailability!=='function'||typeof routingAdmin?.saveRoster!=='function')throw Error('MANAGEMENT_INVALID');
 return async function handle(req){
  if(req.method!=='POST')return response(405,{status:'method_not_allowed'});
  const auth=req.headers.get('authorization');
  if(req.headers.get('origin')!==expectedOrigin||!auth||!/^Bearer [^\s]{1,8192}$/.test(auth)||req.headers.get('x-whatsapp-test-auth')==='isolated')return response(403,{status:'forbidden'});
  let actorUid;try{actorUid=await verifyIdentity(auth);}catch{return response(403,{status:'forbidden'});}
  if(!validLiveActor(actorUid))return response(403,{status:'forbidden'});
  if(!req.headers.get('content-type')?.startsWith('application/json'))return response(415,{status:'invalid'});
  let input;try{input=await readInput(req);}catch{return response(400,{status:'invalid'});}
  if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.action!=='string')return response(400,{status:'invalid'});
  const action=input.action;let outcome;
  try{
   if(['assign','assume','transfer','close'].includes(action)){
    const fields=['action','conversationKey','expectedUpdateTime',...(action==='assign'?['targetUid']:action==='transfer'?['targetUid','targetSector']:[])];
    if(!exact(input,fields)||!validLiveConversationKey(input.conversationKey)||!revision(input.expectedUpdateTime)||(['assign','transfer'].includes(action)&&!validLiveActor(input.targetUid))||(action==='transfer'&&!sectors.has(input.targetSector)))return response(400,{status:'invalid'});
    outcome=await transition({...input,actorUid});
   }else if(action==='availability'){
    if(!exact(input,['action','availability','expectedUpdateTime'])||!['available','busy','unavailable'].includes(input.availability)||!revision(input.expectedUpdateTime))return response(400,{status:'invalid'});
    outcome=await routingAdmin.setAvailability({actorUid,availability:input.availability,expectedUpdateTime:input.expectedUpdateTime});
   }else if(action==='roster'){
    if(!exact(input,['action','sector','memberUids','expectedUpdateTime','enabled'])||!sectors.has(input.sector)||!Array.isArray(input.memberUids)||input.memberUids.length>30||input.memberUids.some(v=>!validLiveActor(v))||new Set(input.memberUids).size!==input.memberUids.length||!(input.expectedUpdateTime===null||revision(input.expectedUpdateTime))||typeof input.enabled!=='boolean')return response(400,{status:'invalid'});
    outcome=await routingAdmin.saveRoster({...input,actorUid});
   }else return response(400,{status:'invalid'});
  }catch{return response(503,{status:'unavailable'});}
  const status=outcome?.status;
  if(status==='simulated_updated')return response(200,{status,simulation:true});
  if(status==='forbidden')return response(403,{status});
  if(['invalid','invalid_target'].includes(status))return response(400,{status});
  if(status==='conflict')return response(409,{status});
  return response(503,{status:'unavailable'});
 };
}
