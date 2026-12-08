import {createHmac} from 'node:crypto';
import {validLiveActor,validLiveConversationKey} from './live-draft-reader.mjs';
const sectors=new Set(['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento']);
const DB='crm-whatsapp-live';
const sv=stringValue=>({stringValue}),ts=timestampValue=>({timestampValue});
const fail=()=>{throw Error('LIVE_DRAFT_LIFECYCLE_UNAVAILABLE');};
const docOk=d=>d?.fields?.environment?.stringValue==='live'&&d.fields.schemaVersion?.integerValue==='1'&&typeof d.updateTime==='string'&&!!d.updateTime;
/** Internal preview-only lifecycle. actorUid must come from verified identity. */
export function createLiveDraftLifecycle({mode,projectId,databaseId,accessToken,conversationSecret,adminUids,request,clock=Date.now}){
 if(mode!=='simulation'||typeof projectId!=='string'||! /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||databaseId!==DB||typeof accessToken!=='string'||!accessToken||typeof conversationSecret!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(conversationSecret)||!Array.isArray(adminUids)||!adminUids.length||adminUids.some(v=>!validLiveActor(v))||typeof request!=='function'||typeof clock!=='function')return fail();
 const key=Buffer.from(conversationSecret,'base64');if(key.length!==32||key.toString('base64')!==conversationSecret||key.every(v=>v===key[0]))return fail();
 const memberKey=uid=>createHmac('sha256',key).update('live-team-member:').update(uid).digest('hex');
 const admins=new Set(adminUids),base='https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/'+DB+'/documents/',headers={Authorization:'Bearer '+accessToken,'Content-Type':'application/json'};
 async function read(path){let r;try{r=await request(base+path,{method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail();}if(r.status===404)return null;if(!r.ok)return fail();let d;try{d=await r.json();}catch{return fail();}if(!docOk(d))return fail();return d;}
 async function member(uid,sector){
  if(!validLiveActor(uid)||!sectors.has(sector))return null;
  const hash=memberKey(uid),d=await read('whatsapp-live-team/'+hash),f=d?.fields,allowed=f?.sectors?.arrayValue?.values;
  return f?.memberKey?.stringValue===hash&&f.enabled?.booleanValue===true&&Array.isArray(allowed)&&allowed.every(v=>sectors.has(v?.stringValue))&&allowed.some(v=>v.stringValue===sector)?hash:null;
 }
 return async function transition({actorUid,conversationKey,action,expectedUpdateTime,targetUid,targetSector}){
  if(!validLiveActor(actorUid)||!validLiveConversationKey(conversationKey)||!['assign','assume','transfer','close'].includes(action)||typeof expectedUpdateTime!=='string'||!expectedUpdateTime||expectedUpdateTime.length>128)return {status:'invalid'};
  const manager=admins.has(actorUid);
  const [control,d]=await Promise.all([read('whatsapp-live-control/module'),read('whatsapp-live-conversations/'+conversationKey)]);
  if(control?.fields.enabled?.booleanValue!==true||!d||d.fields.conversationKey?.stringValue!==conversationKey)return {status:'forbidden'};
  const f=d.fields,sector=f.sector?.stringValue,status=f.status?.stringValue,owner=f.assigneeKey?.stringValue??null;
  if(!['pendente','em_atendimento'].includes(status)||!sectors.has(sector))return {status:'forbidden'};
  if(!manager&&(!owner||await member(actorUid,sector)!==owner))return {status:'forbidden'};
  if(d.updateTime!==expectedUpdateTime)return {status:'conflict'};
  const time=new Date(clock()).toISOString();let fields;
  if(action==='assign'||action==='transfer'){
   if(action==='assign'&&!manager)return {status:'forbidden'};
   const destination=action==='assign'?sector:targetSector;
   const hash=await member(targetUid,destination);if(!hash)return {status:'invalid_target'};
   fields={sector:sv(destination),assigneeKey:sv(hash),status:sv('pendente'),updatedAt:ts(time)};
  }else if(action==='assume'){
   if(!owner)return {status:'forbidden'};
   fields={status:sv('em_atendimento'),updatedAt:ts(time)};
  }else fields={status:sv('resolvido'),closedAt:ts(time),updatedAt:ts(time)};
  const url=new URL(base+'whatsapp-live-conversations/'+conversationKey);
  url.searchParams.set('currentDocument.updateTime',d.updateTime);for(const k of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',k);
  let r;try{r=await request(url,{method:'PATCH',headers,body:JSON.stringify({fields}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail();}
  if([409,412].includes(r.status))return {status:'conflict'};
  if(!r.ok)return fail();return {status:'simulated_updated'};
 };
}
