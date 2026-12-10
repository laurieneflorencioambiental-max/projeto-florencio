import {mergePreparedDelivery} from './prepared-delivery-status.mjs';
const DB='crm-whatsapp-live',collection='whatsapp-live-delivery',index='whatsapp-live-delivery-index',opaque=/^[a-f0-9]{64}$/;
const valid=v=>typeof v==='string'&&opaque.test(v);
const validDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const fail=()=>{throw Error('DELIVERY_LEDGER_UNAVAILABLE');};
const sv=stringValue=>({stringValue}),iv=integerValue=>({integerValue:String(integerValue)}),ts=timestampValue=>({timestampValue}),nil={nullValue:null};
const statuses=new Set(['reserved','accepted','sent','delivered','read','failed']);
// Fixture-only ledger: one primary per reserved send and at most one opaque
// lookup per confirmed provider ID. No receipt creates an unknown attempt.
export function createPreparedDeliveryLedger({mode,projectId,databaseId,accessToken,request,clock=Date.now}){
 if(mode!=='simulation'||typeof projectId!=='string'||! /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||databaseId!==DB||typeof accessToken!=='string'||!accessToken||typeof request!=='function'||typeof clock!=='function')return fail();
 const root='projects/'+projectId+'/databases/'+DB+'/documents',base='https://firestore.googleapis.com/v1/'+root,headers={Authorization:'Bearer '+accessToken,'Content-Type':'application/json'};
 async function read(path){const r=await request(base+'/'+path,{method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});if(r.status===404)return null;if(!r.ok)return fail();const d=await r.json();if(!d?.fields||typeof d.updateTime!=='string'||d.fields.environment?.stringValue!=='live'||d.fields.schemaVersion?.integerValue!=='2')return fail();return d;}
 async function primary(attemptKey){const d=await read(collection+'/'+attemptKey);if(!d)return null;const f=d.fields,messageKey=f.messageKey?.stringValue??null,status=f.status?.stringValue;
  if(f.kind?.stringValue!=='delivery'||f.attemptKey?.stringValue!==attemptKey||!valid(f.conversationKey?.stringValue)||!statuses.has(status)||!validDate(f.at?.timestampValue)||(status==='reserved'?messageKey!==null:!valid(messageKey)))return fail();
  const code=f.code?.integerValue===undefined?null:Number(f.code.integerValue);if(code!==null&&(!Number.isSafeInteger(code)||code<0))return fail();
  return {attemptKey,messageKey,conversationKey:f.conversationKey.stringValue,status,at:f.at.timestampValue,code,updateTime:d.updateTime};
 }
 async function lookup(messageKey){const d=await read(index+'/'+messageKey);if(!d)return null;const f=d.fields;if(f.kind?.stringValue!=='delivery-index'||f.messageKey?.stringValue!==messageKey||!valid(f.attemptKey?.stringValue))return fail();return f.attemptKey.stringValue;}
 async function commit(value,old,bindIndex=false){
  const common={environment:sv('live'),schemaVersion:iv(2)};
  const fields={...common,kind:sv('delivery'),attemptKey:sv(value.attemptKey),messageKey:value.messageKey===null?nil:sv(value.messageKey),conversationKey:sv(value.conversationKey),status:sv(value.status),at:ts(value.at),code:value.code===null?nil:iv(value.code)};
  const writes=[{update:{name:root+'/'+collection+'/'+value.attemptKey,fields},currentDocument:old?{updateTime:old.updateTime}:{exists:false}}];
  if(bindIndex)writes.push({update:{name:root+'/'+index+'/'+value.messageKey,fields:{...common,kind:sv('delivery-index'),messageKey:sv(value.messageKey),attemptKey:sv(value.attemptKey)}},currentDocument:{exists:false}});
  const r=await request(base+':commit',{method:'POST',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000),body:JSON.stringify({writes})});
  if(r.ok)return true;if([409,412].includes(r.status))return false;if(r.status===400){const b=await r.json();if(['ABORTED','FAILED_PRECONDITION','ALREADY_EXISTS'].includes(b?.error?.status))return false;}return fail();
 }
 async function apply({attemptKey,messageKey,event,conversationKey}){
  for(let i=0;i<5;i++){
   const current=await primary(attemptKey);if(!current)return {status:'ignored_unknown'};
   if(conversationKey!==undefined&&current.conversationKey!==conversationKey)return fail();
   if(current.messageKey!==null&&current.messageKey!==messageKey)return {status:'ignored_mismatch'};
   const known=await lookup(messageKey);if(known!==null&&known!==attemptKey)return {status:'ignored_mismatch'};
   if(current.messageKey!==null&&known===null)return fail();
   let next;
   if(current.status==='reserved'){
    const accepted={...current,messageKey,status:'accepted',at:new Date(clock()).toISOString(),code:null};
    next=event?mergePreparedDelivery(accepted,event):accepted;
   }else if(!event){return {status:'duplicate_or_older'};}
   else{next=mergePreparedDelivery(current,event);if(next===current)return {status:'duplicate_or_older'};}
   if(await commit(next,current,known===null))return {status:'updated'};
  }return fail();
 }
 return Object.freeze({
  async stage({attemptKey,conversationKey}){
   if(!valid(attemptKey)||!valid(conversationKey))return fail();
   for(let i=0;i<5;i++){const current=await primary(attemptKey);if(current){if(current.conversationKey!==conversationKey)return fail();return {status:'duplicate'};}
    if(await commit({attemptKey,messageKey:null,conversationKey,status:'reserved',at:new Date(clock()).toISOString(),code:null},null))return {status:'recorded'};
   }return fail();
  },
  async recordAccepted({attemptKey,messageKey,conversationKey}){
   if(!valid(attemptKey)||!valid(messageKey)||!valid(conversationKey))return fail();
   const result=await apply({attemptKey,messageKey,conversationKey});if(!['updated','duplicate_or_older'].includes(result.status))return fail();return result;
  },
  async recordReceipt(event){
   if(!valid(event?.messageKey)||!['sent','delivered','read','failed'].includes(event.status)||!validDate(event.at)||!(event.code===null||Number.isSafeInteger(event.code)&&event.code>=0)||(event.attemptKey!==undefined&&!valid(event.attemptKey)))return fail();
   // A receipt lacking callback can be recognized after provider ID binding.
   // Before binding it is ignored rather than storing unowned/orphaned data.
   const attemptKey=event.attemptKey??await lookup(event.messageKey);if(!attemptKey)return {status:'ignored_unknown'};
   return apply({attemptKey,messageKey:event.messageKey,event});
  }
 });
}

