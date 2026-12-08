import {createHmac,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {validLivePhoneId} from './production-budget.mjs';
import {planLiveRoundRobin} from './live-draft-routing.mjs';
const DB='crm-whatsapp-live';
const sectors=new Set(['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento']);
const opaque=/^[a-f0-9]{64}$/;
const validSender=value=>typeof value==='string'&&/^\d{10,15}$/.test(value);
const validMessage=value=>typeof value==='string'&&/^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(value);
const fail=()=>{throw Error('LIVE_INBOUND_UNAVAILABLE');};
const invalid=()=>{throw Error('LIVE_INBOUND_INVALID');};
const sv=stringValue=>({stringValue}),iv=integerValue=>({integerValue:String(integerValue)}),ts=timestampValue=>({timestampValue}),nil={nullValue:null};
function key(value){
 if(typeof value!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(value))return invalid();
 const b=Buffer.from(value,'base64');if(b.length!==32||b.toString('base64')!==value||b.every(v=>v===b[0]))return invalid();return b;
}
function digest(secret,label,value){return createHmac('sha256',secret).update(label+':').update(value).digest('hex');}
function aad(phone,conversation){return Buffer.from('live-contact-v1:'+phone+':'+conversation);}
function seal(k,phone,conversation,sender){
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',k,nonce);cipher.setAAD(aad(phone,conversation));
 const data=Buffer.concat([cipher.update(sender,'utf8'),cipher.final()]);return [nonce,cipher.getAuthTag(),data].map(b=>b.toString('base64url')).join('.');
}
// Server-side primitive for eventual authorized transport, not exposed by a route.
export function openProtectedContact({secret,phoneNumberId,conversationKey,protectedContact}){
 if(!validLivePhoneId(phoneNumberId)||!opaque.test(conversationKey??'')||typeof protectedContact!=='string'||protectedContact.length>200)return invalid();
 try{
  const parts=protectedContact.split('.');if(parts.length!==3||parts.some(v=>! /^[A-Za-z0-9_-]+$/.test(v)))return invalid();
  const [nonce,tag,data]=parts.map(v=>Buffer.from(v,'base64url'));if(nonce.length!==12||tag.length!==16||data.length<10||data.length>15)return invalid();
  const decipher=createDecipheriv('aes-256-gcm',key(secret),nonce);decipher.setAAD(aad(phoneNumberId,conversationKey));decipher.setAuthTag(tag);
  const sender=Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8');if(!validSender(sender))return invalid();return sender;
 }catch{return invalid();}
}
function validDoc(doc,expected={}){
 const f=doc?.fields;return !!f&&typeof doc.updateTime==='string'&&!!doc.updateTime&&f.environment?.stringValue==='live'&&f.schemaVersion?.integerValue==='1'&&Object.entries(expected).every(([k,v])=>f[k]?.stringValue===v);
}
function conflict(response){return [409,412].includes(response.status);}
/** Future storage contract. Only injected requests, no activation or route. */
export function createLiveDraftInboundStore({projectId,databaseId,accessToken,conversationSecret,contactSecret,request,clock=Date.now}){
 if(typeof projectId!=='string'||! /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||databaseId!==DB||typeof accessToken!=='string'||!accessToken||typeof request!=='function'||typeof clock!=='function'||conversationSecret===contactSecret)return invalid();
 const ckey=key(conversationSecret),ekey=key(contactSecret),root='projects/'+projectId+'/databases/'+DB+'/documents',base='https://firestore.googleapis.com/v1/'+root,headers={Authorization:'Bearer '+accessToken,'Content-Type':'application/json'};
 async function read(path){
  let r;try{r=await request(base+'/'+path,{method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail();}
  if(r.status===404)return null;if(!r.ok)return fail();try{const d=await r.json();if(!d||typeof d!=='object'||Array.isArray(d))return fail();return d;}catch{return fail();}
 }
 return {async ingest({phoneNumberId,senderDigits,messageId,receivedAt,sector}){
  if(!validLivePhoneId(phoneNumberId)||!validSender(senderDigits)||!validMessage(messageId)||typeof receivedAt!=='string'||!sectors.has(sector))return invalid();
  const time=Date.parse(receivedAt),now=clock();if(!Number.isFinite(time)||!Number.isFinite(now)||time>now||now-time>=86400000)return {status:'ignored_stale'};
  const conversationKey=digest(ckey,'live-conversation',phoneNumberId+':'+senderDigits),eventKey=digest(ckey,'live-inbound',phoneNumberId+':'+messageId);
  const convPath='whatsapp-live-conversations/'+conversationKey,markerPath='whatsapp-live-inbound-events/'+eventKey;
  for(let retry=0;retry<5;retry++){
   const [ctrl,policy]=await Promise.all([read('whatsapp-live-control/module'),read('whatsapp-live-control/send-policy')]);
   if(!validDoc(ctrl)||ctrl.fields.enabled?.booleanValue!==true||!validDoc(policy,{phoneNumberId})||policy.fields.inboundEnabled?.booleanValue!==true||policy.fields.historyImport?.booleanValue!==false)return {status:'paused'};
   const marker=await read(markerPath);
   if(marker){if(!validDoc(marker,{kind:'inbound-event',conversationKey}))return fail();return {status:'duplicate'};}
   const current=await read(convPath);
   let fields,opened=true,assignment=null;
   if(current){
    if(!validDoc(current,{phoneNumberId,conversationKey}))return fail();
    const f=current.fields,prior=f.status?.stringValue,last=Date.parse(f.lastInboundAt?.timestampValue??'');
    if(!['pendente','em_atendimento','resolvido'].includes(prior)||!sectors.has(f.sector?.stringValue)||!Number.isFinite(last)||typeof f.protectedContact?.stringValue!=='string')return fail();
    if(prior==='resolvido'){
     const closed=Date.parse(f.closedAt?.timestampValue??'');if(!Number.isFinite(closed))return fail();
     if(time<=closed||time<=last)return {status:'ignored_stale'};
    }else{
     // Keep owner and sector of an already active cycle, including mixed or delayed messages.
     opened=false;fields={lastInboundAt:ts(new Date(Math.max(last,time)).toISOString()),updatedAt:ts(new Date(clock()).toISOString())};
    }
   }
   if(opened&&policy.fields.roundRobinEnabled?.booleanValue===true){try{assignment=await planLiveRoundRobin({sector,read,root,clock});}catch{assignment=null;}}
   if(opened)fields={environment:sv('live'),schemaVersion:iv(1),conversationKey:sv(conversationKey),phoneNumberId:sv(phoneNumberId),sector:sv(sector),status:sv('pendente'),assigneeKey:assignment?sv(assignment.memberKey):nil,protectedContact:sv(seal(ekey,phoneNumberId,conversationKey,senderDigits)),openedAt:ts(receivedAt),lastInboundAt:ts(receivedAt),updatedAt:ts(new Date(clock()).toISOString()),closedAt:nil};
   const markerFields={environment:sv('live'),schemaVersion:iv(1),kind:sv('inbound-event'),conversationKey:sv(conversationKey),receivedAt:ts(receivedAt)};
   const writes=[{update:{name:root+'/'+convPath,fields},...(current?{updateMask:{fieldPaths:Object.keys(fields)},currentDocument:{updateTime:current.updateTime}}:{currentDocument:{exists:false}})},{update:{name:root+'/'+markerPath,fields:markerFields},currentDocument:{exists:false}},...(assignment?.writes??[])];
   let r;try{r=await request(base+':commit',{method:'POST',headers,body:JSON.stringify({writes}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail();}
   if(r.ok)return {status:opened?'opened':'updated',conversationKey};
   if(conflict(r))continue;
   if(r.status===400){let body;try{body=await r.json();}catch{return fail();}if(['ABORTED','FAILED_PRECONDITION','ALREADY_EXISTS'].includes(body?.error?.status))continue;}
   return fail();
  }
  return fail();
 }};
}
