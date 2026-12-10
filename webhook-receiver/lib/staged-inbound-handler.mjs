import {createHmac,timingSafeEqual} from 'node:crypto';
import {validLivePhoneId} from './production-budget.mjs';
import {classifyTestMessage,serviceIntent,humanHandoffSector,defaultKnowledge} from './training.mjs';
// Internal simulation handler. No HTTP route, no actual Meta account or network transport.
const respond=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const maxBytes=256*1024;
async function rawBody(req){
 if(!req.body)throw Error('INVALID');
 const reader=req.body.getReader(),parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw Error('INVALID');}parts.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 return Buffer.concat(parts,size);
}
export function createStagedInboundHandler({mode,wabaId,phoneNumberId,appSecret,store,receiptSink}){
 if(mode!=='simulation'||typeof wabaId!=='string'||! /^\d{6,30}$/.test(wabaId)||wabaId==='1177893114843156'||!validLivePhoneId(phoneNumberId)||typeof appSecret!=='string'||appSecret.length<16||typeof store?.ingest!=='function'||(receiptSink!==undefined&&typeof receiptSink!=='function'))throw Error('INBOUND_DRAFT_DISABLED');
 return async function handle(req){
  if(req.method!=='POST')return respond(405,{status:'method_not_allowed'});
  const sig=req.headers.get('x-hub-signature-256');if(!sig||! /^sha256=[a-f0-9]{64}$/i.test(sig))return respond(403,{status:'forbidden'});
  let raw;try{raw=await rawBody(req);}catch{return respond(413,{status:'invalid'});}
  const expected=createHmac('sha256',appSecret).update(raw).digest();
  if(!timingSafeEqual(expected,Buffer.from(sig.slice(7),'hex')))return respond(403,{status:'forbidden'});
  let p;try{p=JSON.parse(raw.toString('utf8'));}catch{return respond(400,{status:'invalid'});}
  if(p?.object!=='whatsapp_business_account'||!Array.isArray(p.entry))return respond(400,{status:'invalid'});
  const messages=[],receipts=[];
  for(const entry of p.entry){
   if(entry?.id!==wabaId||!Array.isArray(entry.changes))continue;
   for(const change of entry.changes){
    if(change?.field!=='messages'||change.value?.metadata?.phone_number_id!==phoneNumberId)continue;
    for(const message of Array.isArray(change.value?.messages)?change.value.messages:[]){
     if(typeof message?.from!=='string'||! /^\d{10,15}$/.test(message.from)||typeof message.id!=='string'||! /^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(message.id)||typeof message.timestamp!=='string'||! /^\d{10}$/.test(message.timestamp))continue;
     if(messages.length+receipts.length>=50)return respond(413,{status:'invalid'});
     messages.push(message);
    }
    if(receiptSink&&Array.isArray(change.value?.statuses))for(const status of change.value.statuses){if(messages.length+receipts.length>=50)return respond(413,{status:'invalid'});receipts.push(status);}
   }
  }
  const counts={opened:0,updated:0,duplicate:0,paused:0,ignored_stale:0};
  try{for(const message of messages){
   // Only classification happens in memory. Text, media, contacts and raw
   // provider payload are never sent to storage or returned in the response.
   const intent=serviceIntent(message),sector=intent.human?humanHandoffSector(message,defaultKnowledge()):classifyTestMessage(message);
   const result=await store.ingest({phoneNumberId,senderDigits:message.from,messageId:message.id,receivedAt:new Date(Number(message.timestamp)*1000).toISOString(),sector});
   if(!Object.hasOwn(counts,result?.status))throw Error('INVALID_RESULT');counts[result.status]++;
  }if(receiptSink)for(const receipt of receipts)await receiptSink(receipt);}catch{return respond(503,{status:'retry'});}
  return respond(200,{status:'simulated',counts});
 };
}

