import {mergePreparedDelivery} from './prepared-delivery-status.mjs';
const DB='crm-whatsapp-live',collection='whatsapp-live-delivery',opaque=/^[a-f0-9]{64}$/;
const valid=v=>typeof v==='string'&&opaque.test(v);
const validDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const fail=()=>{throw Error('DELIVERY_LEDGER_UNAVAILABLE');};
const sv=stringValue=>({stringValue}),iv=integerValue=>({integerValue:String(integerValue)}),ts=timestampValue=>({timestampValue});
const statuses=new Set(['accepted','sent','delivered','read','failed']);
// Prepared internal ledger; no actual provider account or registered route.
export function createPreparedDeliveryLedger({mode,projectId,databaseId,accessToken,request,clock=Date.now}){
 if(mode!=='simulation'||typeof projectId!=='string'||! /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||databaseId!==DB||typeof accessToken!=='string'||!accessToken||typeof request!=='function'||typeof clock!=='function')return fail();
 const root='projects/'+projectId+'/databases/'+DB+'/documents',base='https://firestore.googleapis.com/v1/'+root,headers={Authorization:'Bearer '+accessToken,'Content-Type':'application/json'};
 async function read(key){
  const r=await request(base+'/'+collection+'/'+key,{method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});if(r.status===404)return null;if(!r.ok)return fail();
  const d=await r.json(),f=d?.fields;if(!f||typeof d.updateTime!=='string'||f.environment?.stringValue!=='live'||f.schemaVersion?.integerValue!=='1'||f.kind?.stringValue!=='delivery'||f.messageKey?.stringValue!==key||!valid(f.conversationKey?.stringValue)||!statuses.has(f.status?.stringValue)||!validDate(f.at?.timestampValue))return fail();
  const code=f.code?.integerValue===undefined?null:Number(f.code.integerValue);if(code!==null&&(!Number.isSafeInteger(code)||code<0))return fail();
  return {messageKey:key,conversationKey:f.conversationKey.stringValue,status:f.status.stringValue,at:f.at.timestampValue,code,updateTime:d.updateTime};
 }
 async function commit(value,old){
  const fields={environment:sv('live'),schemaVersion:iv(1),kind:sv('delivery'),messageKey:sv(value.messageKey),conversationKey:sv(value.conversationKey),status:sv(value.status),at:ts(value.at),code:value.code===null?{nullValue:null}:iv(value.code)};
  const r=await request(base+':commit',{method:'POST',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000),body:JSON.stringify({writes:[{update:{name:root+'/'+collection+'/'+value.messageKey,fields},currentDocument:old?{updateTime:old.updateTime}:{exists:false}}]})});
  if(r.ok)return true;if([409,412].includes(r.status))return false;
  if(r.status===400){const b=await r.json();if(['ABORTED','FAILED_PRECONDITION','ALREADY_EXISTS'].includes(b?.error?.status))return false;}return fail();
 }
 return Object.freeze({
  async recordAccepted({messageKey,conversationKey}){
   if(!valid(messageKey)||!valid(conversationKey))return fail();
   for(let i=0;i<5;i++){const current=await read(messageKey);if(current){if(current.conversationKey!==conversationKey)return fail();return {status:'duplicate'};}
    if(await commit({messageKey,conversationKey,status:'accepted',at:new Date(clock()).toISOString(),code:null},null))return {status:'recorded'};
   }return fail();
  },
  async recordReceipt(event){
   if(!valid(event?.messageKey)||!statuses.has(event.status)||event.status==='accepted'||!validDate(event.at)||!(event.code===null||Number.isSafeInteger(event.code)&&event.code>=0))return fail();
   for(let i=0;i<5;i++){
    const current=await read(event.messageKey);if(!current)return {status:'ignored_unknown'};
    const next=mergePreparedDelivery(current,event);if(next===current)return {status:'duplicate_or_older'};
    if(await commit(next,current))return {status:'updated'};
   }return fail();
  }
 });
}
