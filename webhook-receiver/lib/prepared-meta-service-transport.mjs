import {createHmac} from 'node:crypto';
import {validLivePhoneId,validServiceRequestId} from './production-budget.mjs';
// This is a protocol adapter for fixture use only. There is deliberately no
// default network function, live token, activation flag or registered route.
const invalid=()=>{throw Error('META_DRAFT_INVALID');};
function key(secret){
 if(typeof secret!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(secret))return invalid();
 const b=Buffer.from(secret,'base64');if(b.length!==32||b.toString('base64')!==secret||b.every(v=>v===b[0]))return invalid();return b;
}
function shape(message){
 if(!message||typeof message!=='object'||Array.isArray(message)||Object.keys(message).length!==5||!['messaging_product','recipient_type','to','type','text'].every(k=>Object.hasOwn(message,k))||message.messaging_product!=='whatsapp'||message.recipient_type!=='individual'||message.type!=='text'||typeof message.to!=='string'||! /^\d{10,15}$/.test(message.to)||!message.text||typeof message.text!=='object'||Array.isArray(message.text)||Object.keys(message.text).length!==2||message.text.preview_url!==false||typeof message.text.body!=='string'||! /^TESTE:\s*/i.test(message.text.body)||!message.text.body.replace(/^TESTE:\s*/i,'').trim()||message.text.body.length>4096)return invalid();
 return {messaging_product:'whatsapp',recipient_type:'individual',to:message.to,type:'text',text:{preview_url:false,body:message.text.body}};
}
function providerMessageKey(secret,phoneNumberId,id){return createHmac('sha256',secret).update('live-provider-message:').update(phoneNumberId+':'+id).digest('hex');}
export function deriveProviderMessageKey({correlationSecret,phoneNumberId,providerMessageId}){
 if(!validLivePhoneId(phoneNumberId)||typeof providerMessageId!=='string'||! /^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(providerMessageId))return invalid();
 return providerMessageKey(key(correlationSecret),phoneNumberId,providerMessageId);
}
export function derivePreparedAttemptKey({correlationSecret,phoneNumberId,conversationKey,requestId}){
 if(!validLivePhoneId(phoneNumberId)||typeof conversationKey!=='string'||! /^[a-f0-9]{64}$/.test(conversationKey)||!validServiceRequestId(requestId))return invalid();
 return createHmac('sha256',key(correlationSecret)).update('live-delivery-attempt:'+phoneNumberId+':'+conversationKey+':'+requestId.toLowerCase()).digest('hex');
}
async function boundedResponse(response){
 if(!response.body)return null;const reader=response.body.getReader(),parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return null;}parts.push(Buffer.from(value));}
  return JSON.parse(Buffer.concat(parts,size).toString('utf8'));
 }catch{return null;}finally{reader.releaseLock();}
}
export function createPreparedMetaServiceTransport({mode,phoneNumberId,graphVersion,fixtureToken,correlationSecret,request}){
 if(mode!=='simulation'||!validLivePhoneId(phoneNumberId)||typeof graphVersion!=='string'||! /^v\d{1,2}\.\d+$/.test(graphVersion)||typeof fixtureToken!=='string'||! /^fixture-[A-Za-z0-9_-]{8,80}$/.test(fixtureToken)||typeof request!=='function')throw Error('META_DRAFT_DISABLED');
 const secret=key(correlationSecret),url='https://graph.facebook.com/'+graphVersion+'/'+phoneNumberId+'/messages';
 return async function send(input){
  if(input?.phoneNumberId!==phoneNumberId)return invalid();
  const message=shape(input.message);
  if(input.callbackKey!==undefined){if(typeof input.callbackKey!=='string'||! /^[a-f0-9]{64}$/.test(input.callbackKey))return invalid();message.biz_opaque_callback_data=input.callbackKey;}
  let res;
  // No redirect following, no automatic retries; ambiguous outcomes remain counted.
  try{res=await request(url,{method:'POST',headers:{Authorization:'Bearer '+fixtureToken,'Content-Type':'application/json'},body:JSON.stringify(message),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});}catch{return {status:'uncertain'};}
  let body;try{body=await boundedResponse(res);}catch{return {status:'uncertain'};}
  if(res.ok){
   const id=body?.messages?.length===1?body.messages[0]?.id:null;
   if(typeof id!=='string'||! /^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(id))return {status:'uncertain'};
   // Acceptance is not delivery. Correlation key only, never raw provider ID.
   const messageKey=providerMessageKey(secret,phoneNumberId,id);
   return {status:'accepted',messageKey};
  }
  if(res.status>=400&&res.status<500&&res.status!==408&&Number.isSafeInteger(body?.error?.code))return {status:'rejected',code:body.error.code};
  return {status:'uncertain'};
 };
}

