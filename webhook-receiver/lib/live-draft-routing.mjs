import {createHmac} from 'node:crypto';
import {validLiveActor} from './live-draft-reader.mjs';
// Internal deterministic round robin for the future live draft.
// Caller commits its proposed writes with the conversation and event marker.
const sectors=new Set(['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento']);
const opaque=/^[a-f0-9]{64}$/;
const value=d=>d?.fields;
const valid=d=>d?.fields?.environment?.stringValue==='live'&&d.fields.schemaVersion?.integerValue==='1'&&typeof d.updateTime==='string'&&!!d.updateTime;
const sv=stringValue=>({stringValue}),ts=timestampValue=>({timestampValue});
function readKeys(f){
 const list=f.memberKeys?.arrayValue?.values;
 if(!Array.isArray(list)||list.length>30||list.some(v=>typeof v?.stringValue!=='string'||!opaque.test(v.stringValue)))return null;
 const keys=list.map(v=>v.stringValue);return new Set(keys).size===keys.length?keys:null;
}
/** No network calls on its own; read is the caller's scoped storage function. */
export async function planLiveRoundRobin({sector,read,root,clock}){
 if(!sectors.has(sector)||typeof read!=='function'||typeof root!=='string'||typeof clock!=='function')throw Error('ROUTING_INVALID');
 const path='whatsapp-live-routing/'+sector;
 const roster=await read(path);if(!valid(roster)||value(roster).sector?.stringValue!==sector||value(roster).enabled?.booleanValue!==true)return null;
 const f=value(roster),keys=readKeys(f);if(!keys?.length)return null;
 const last=f.lastAssignedKey?.stringValue??null;if(last!==null&&!opaque.test(last))return null;
 const start=last===null?0:(keys.indexOf(last)+1)%keys.length;
 for(let i=0;i<keys.length;i++){
  const memberKey=keys[(start+i)%keys.length],memberPath='whatsapp-live-team/'+memberKey,member=await read(memberPath);
  if(!valid(member))continue;
  const m=value(member),allowed=m.sectors?.arrayValue?.values;
  if(m.memberKey?.stringValue!==memberKey||m.enabled?.booleanValue!==true||m.manualSend?.booleanValue!==true||m.availability?.stringValue!=='available'||!Array.isArray(allowed)||allowed.some(v=>!sectors.has(v?.stringValue))||!allowed.some(v=>v.stringValue===sector))continue;
  const time=new Date(clock()).toISOString(),cursorFields={lastAssignedKey:sv(memberKey),updatedAt:ts(time)},memberFields={lastAutoAssignedAt:ts(time)};
  // Both roster and chosen member must still have the exact version read.
  // Keeping the assignment timestamp also makes availability changes
  // conflict with a stale assignment, rather than assigning a busy owner.
  const writes=[
   {update:{name:root+'/'+path,fields:cursorFields},updateMask:{fieldPaths:Object.keys(cursorFields)},currentDocument:{updateTime:roster.updateTime}},
   {update:{name:root+'/'+memberPath,fields:memberFields},updateMask:{fieldPaths:Object.keys(memberFields)},currentDocument:{updateTime:member.updateTime}}
  ];return {memberKey,writes};
 }
 return null;
}

/** Future manager roster and self-availability updates, simulation only.
 * Actor UID must be supplied by the verified identity layer, not a client.
 */
export function createLiveDraftRoutingAdmin({mode,projectId,databaseId,accessToken,conversationSecret,adminUids,request,clock=Date.now}){
 if(mode!=='simulation'||typeof projectId!=='string'||! /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||databaseId!=='crm-whatsapp-live'||typeof accessToken!=='string'||!accessToken||typeof conversationSecret!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(conversationSecret)||!Array.isArray(adminUids)||!adminUids.length||adminUids.some(v=>!validLiveActor(v))||typeof request!=='function'||typeof clock!=='function')throw Error('ROUTING_ADMIN_INVALID');
 const key=Buffer.from(conversationSecret,'base64');if(key.length!==32||key.toString('base64')!==conversationSecret||key.every(v=>v===key[0]))throw Error('ROUTING_ADMIN_INVALID');
 const root='https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/crm-whatsapp-live/documents/',headers={Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},admins=new Set(adminUids);
 const hash=uid=>createHmac('sha256',key).update('live-team-member:').update(uid).digest('hex');
 async function read(path){
  const res=await request(root+path,{method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(res.status===404)return null;if(!res.ok)throw Error('ROUTING_ADMIN_UNAVAILABLE');const d=await res.json();if(!valid(d))throw Error('ROUTING_ADMIN_UNAVAILABLE');return d;
 }
 async function write(path,fields,existing){
  const url=new URL(root+path);if(existing){url.searchParams.set('currentDocument.updateTime',existing.updateTime);for(const k of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',k);}
  else{const pieces=path.split('/');const id=pieces.pop();url.pathname=url.pathname.slice(0,-id.length-1);url.searchParams.set('documentId',id);}
  const response=await request(url,{method:existing?'PATCH':'POST',headers,body:JSON.stringify({fields}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if([409,412].includes(response.status))return {status:'conflict'};
  if(!response.ok)throw Error('ROUTING_ADMIN_UNAVAILABLE');return {status:'simulated_updated'};
 }
 async function enabled(){const d=await read('whatsapp-live-control/module');return d?.fields.enabled?.booleanValue===true;}
 async function setAvailability({actorUid,availability,expectedUpdateTime}){
  if(!validLiveActor(actorUid)||!['available','busy','unavailable'].includes(availability)||typeof expectedUpdateTime!=='string'||!expectedUpdateTime)return {status:'invalid'};
  if(!await enabled())return {status:'forbidden'};
  const memberKey=hash(actorUid),path='whatsapp-live-team/'+memberKey,d=await read(path);
  if(!d||d.fields.memberKey?.stringValue!==memberKey||d.fields.enabled?.booleanValue!==true)return {status:'forbidden'};
  if(d.updateTime!==expectedUpdateTime)return {status:'conflict'};
  return write(path,{availability:sv(availability),availabilityUpdatedAt:ts(new Date(clock()).toISOString())},d);
 }
 async function saveRoster({actorUid,sector,memberUids,expectedUpdateTime,enabled:active}){
  if(!validLiveActor(actorUid)||!admins.has(actorUid))return {status:'forbidden'};
  if(!sectors.has(sector)||typeof active!=='boolean'||!Array.isArray(memberUids)||memberUids.length>30||memberUids.some(v=>!validLiveActor(v))||new Set(memberUids).size!==memberUids.length||!(expectedUpdateTime===null||typeof expectedUpdateTime==='string'&&expectedUpdateTime))return {status:'invalid'};
  if(!await enabled())return {status:'forbidden'};
  const keys=memberUids.map(hash);
  for(const memberKey of keys){
   const d=await read('whatsapp-live-team/'+memberKey),f=d?.fields,allowed=f?.sectors?.arrayValue?.values;
   if(f?.memberKey?.stringValue!==memberKey||f.enabled?.booleanValue!==true||f.manualSend?.booleanValue!==true||!Array.isArray(allowed)||allowed.some(v=>!sectors.has(v?.stringValue))||!allowed.some(v=>v.stringValue===sector))return {status:'invalid_target'};
  }
  const path='whatsapp-live-routing/'+sector,d=await read(path);
  if((d?.updateTime??null)!==expectedUpdateTime)return {status:'conflict'};
  const previous=d?.fields.lastAssignedKey?.stringValue,fields={environment:sv('live'),schemaVersion:{integerValue:'1'},sector:sv(sector),enabled:{booleanValue:active},memberKeys:{arrayValue:{values:keys.map(sv)}},lastAssignedKey:keys.includes(previous)?sv(previous):{nullValue:null},updatedAt:ts(new Date(clock()).toISOString())};
  return write(path,fields,d);
 }
 return {setAvailability,saveRoster};
}
