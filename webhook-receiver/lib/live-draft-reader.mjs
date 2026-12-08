import {createHmac} from 'node:crypto';
import {validBudgetLimit,validLivePhoneId} from './production-budget.mjs';

const DATABASE='crm-whatsapp-live';
const UID=/^[A-Za-z0-9_-]{1,128}$/;
const OPAQUE=/^[a-f0-9]{64}$/;
const SECTORS=new Set(['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento']);
const ACTIVE=new Set(['pendente','em_atendimento']);
const fail=()=>{throw Error('LIVE_DRAFT_STORAGE_UNAVAILABLE');};
const str=(f,k)=>f[k]?.stringValue;
const bool=(f,k)=>f[k]?.booleanValue;
const int=(f,k)=>f[k]?.integerValue;
export function validLiveActor(uid){return typeof uid==='string'&&UID.test(uid)&&!uid.startsWith('testauth_');}
export function validLiveConversationKey(key){return typeof key==='string'&&OPAQUE.test(key);}
function keyOf(secret,label,value){return createHmac('sha256',secret).update(label+':').update(value).digest('hex');}
function decodeSecret(value){
 if(typeof value!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(value))return fail();
 const bytes=Buffer.from(value,'base64');if(bytes.length!==32||bytes.toString('base64')!==value||bytes.every(v=>v===bytes[0]))return fail();
 return bytes;
}
function documentFields(doc){
 const f=doc?.fields;if(!f||typeof f!=='object'||Array.isArray(f)||str(f,'environment')!=='live'||int(f,'schemaVersion')!=='1')return null;
 return f;
}
/**
 * Read-only contract for future production authorization. No writes, no
 * recipient phone number, no message body, no customer history. Request
 * is injected; current integration tests use only an in-memory mock.
 */
export function createLiveDraftReader({projectId,databaseId,accessToken,conversationKeySecret,adminUids,request,includeProtectedContact=false}){
 if(typeof projectId!=='string'||! /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||databaseId!==DATABASE||typeof accessToken!=='string'||!accessToken||!Array.isArray(adminUids)||!adminUids.length||adminUids.some(v=>!validLiveActor(v))||typeof request!=='function')return fail();
 const admins=new Set(adminUids),secret=decodeSecret(conversationKeySecret);
 const base='https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/'+DATABASE+'/documents/';
 async function read(path){
  let res;try{res=await request(base+path,{method:'GET',headers:{Authorization:'Bearer '+accessToken},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail();}
  if(res.status===404)return null;if(!res.ok)return fail();
  let doc;try{doc=await res.json();}catch{return fail();}
  if(!doc||typeof doc!=='object'||Array.isArray(doc))return fail();return documentFields(doc);
 }
 return async function loadAuthorizedConversation({actorUid,conversationKey}){
  if(!validLiveActor(actorUid)||!validLiveConversationKey(conversationKey))return null;
  const actorKey=keyOf(secret,'live-team-member',actorUid),manager=admins.has(actorUid);
  const [control,policy,conversation,member]=await Promise.all([
   read('whatsapp-live-control/module'),
   read('whatsapp-live-control/send-policy'),
   read('whatsapp-live-conversations/'+conversationKey),
   manager?Promise.resolve(null):read('whatsapp-live-team/'+actorKey)
  ]);
  if(!control||bool(control,'enabled')!==true||!policy||bool(policy,'manualServiceEnabled')!==true||bool(policy,'templatesEnabled')!==false||bool(policy,'autoreplyEnabled')!==false||bool(policy,'historyImport')!==false||!conversation)return null;
  const phoneNumberId=str(policy,'phoneNumberId'),rawLimit=int(policy,'monthlyLimit'),monthlyLimit=Number(rawLimit);
  if(!validLivePhoneId(phoneNumberId)||typeof rawLimit!=='string'||! /^([1-9]\d{0,2})$/.test(rawLimit)||!validBudgetLimit(monthlyLimit)||str(conversation,'phoneNumberId')!==phoneNumberId||str(conversation,'conversationKey')!==conversationKey)return null;
  const sector=str(conversation,'sector'),status=str(conversation,'status'),lastInboundAt=conversation.lastInboundAt?.timestampValue;
  if(!SECTORS.has(sector)||!ACTIVE.has(status)||typeof lastInboundAt!=='string'||!Number.isFinite(Date.parse(lastInboundAt)))return null;
  if(!manager){
   const sectors=member?.sectors?.arrayValue?.values;
   if(!member||str(member,'memberKey')!==actorKey||bool(member,'enabled')!==true||bool(member,'manualSend')!==true||!Array.isArray(sectors)||sectors.some(v=>!SECTORS.has(v?.stringValue))||!sectors.some(v=>v.stringValue===sector)||str(conversation,'assigneeKey')!==actorKey)return null;
  }
  // Consume only this reduced state in the simulation adapter.
  const state={environment:'live-draft',actorUid,conversationKey,moduleEnabled:true,canSend:true,status,phoneNumberId,monthlyLimit,lastInboundAt};
  if(includeProtectedContact){
   const protectedContact=str(conversation,'protectedContact'),openedAt=conversation.openedAt?.timestampValue;
   if(typeof protectedContact!=='string'||!protectedContact||protectedContact.length>200||typeof openedAt!=='string'||!Number.isFinite(Date.parse(openedAt)))return null;
   return {...state,protectedContact,openedAt};
  }
  return state;
 };
}
