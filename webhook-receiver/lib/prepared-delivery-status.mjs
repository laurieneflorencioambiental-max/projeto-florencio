import {deriveProviderMessageKey} from './prepared-meta-service-transport.mjs';
const statuses=new Set(['sent','delivered','read','failed']);
const rank={accepted:0,sent:1,delivered:2,read:3};
const opaque=/^[a-f0-9]{64}$/;
// Draft projection of provider status metadata only; no HTTP route or persistence.
export function normalizePreparedDelivery({correlationSecret,phoneNumberId,status}){
 if(!status||!statuses.has(status.status)||typeof status.timestamp!=='string'||! /^\d{10}$/.test(status.timestamp))return null;
 let messageKey;try{messageKey=deriveProviderMessageKey({correlationSecret,phoneNumberId,providerMessageId:status.id});}catch{return null;}
 const code=status.status==='failed'&&Number.isSafeInteger(status.errors?.[0]?.code)?status.errors[0].code:null;
 if(status.biz_opaque_callback_data!==undefined&&(typeof status.biz_opaque_callback_data!=='string'||!opaque.test(status.biz_opaque_callback_data)))return null;
 return {messageKey,status:status.status,at:new Date(Number(status.timestamp)*1000).toISOString(),code,...(status.biz_opaque_callback_data?{attemptKey:status.biz_opaque_callback_data}:{})};
}
export function mergePreparedDelivery(current,event){
 if(!current||!event||!opaque.test(current.messageKey??'')||current.messageKey!==event.messageKey||!['accepted','sent','delivered','read','failed'].includes(current.status)||!statuses.has(event.status)||!Number.isFinite(Date.parse(event.at)))throw Error('META_DELIVERY_INVALID');
 if(current.status==='read')return current;
 if(current.status==='delivered'&&event.status!=='read')return current;
 if(event.status==='failed'){
  if(current.status==='failed'&&Date.parse(current.at)>=Date.parse(event.at))return current;
  return {...current,status:'failed',at:event.at,code:event.code};
 }
 if(current.status==='failed'&&event.status==='sent')return current;
 if((rank[current.status]??-1)>=(rank[event.status]??-1))return current;
 return {...current,status:event.status,at:event.at,code:null};
}

