import {billingMonth,validBudgetLimit,validLivePhoneId,validServiceRequestId} from './production-budget.mjs';

// Staged outbound orchestration, simulation only. No provider URL, live route,
// credential lookup or automatic replies. Actual activation remains blocked.
const WINDOW=24*60*60*1000;
const opaque=/^[a-f0-9]{64}$/;
const actor=/^[A-Za-z0-9_-]{1,128}$/;
function canSend(state,input,now){
 if(!state||state.environment!=='live-draft'||state.moduleEnabled!==true||state.canSend!==true||state.actorUid!==input.actorUid||state.conversationKey!==input.conversationKey||!['pendente','em_atendimento'].includes(state.status)||!validLivePhoneId(state.phoneNumberId)||!validBudgetLimit(state.monthlyLimit))return false;
 if(typeof state.lastInboundAt!=='string')return false;
 const at=Date.parse(state.lastInboundAt),elapsed=now-at;return Number.isFinite(elapsed)&&elapsed>=0&&elapsed<WINDOW;
}
export function createStagedServiceAdapter({budgetStore,loadAuthorizedConversation,simulateTransport,clock=Date.now}){
 if(typeof budgetStore?.reserve!=='function'||typeof loadAuthorizedConversation!=='function'||typeof simulateTransport!=='function'||typeof clock!=='function')throw Error('ADAPTER_INVALID');
 return async function attempt(input){
  // Nothing in this file enables actual production dispatch.
  if(input?.mode!=='simulation'||input?.kind!=='manual-service-text')return {status:'blocked'};
  if(typeof input.actorUid!=='string'||!actor.test(input.actorUid)||input.actorUid.startsWith('testauth_')||typeof input.conversationKey!=='string'||!opaque.test(input.conversationKey)||!validServiceRequestId(input.requestId)||typeof input.body!=='string'||!input.body.trim()||input.body.length>4096)return {status:'invalid'};
  const identity={actorUid:input.actorUid,conversationKey:input.conversationKey};
  let state;
  try{state=await loadAuthorizedConversation(identity);}catch{return {status:'unavailable'};}
  if(!canSend(state,input,clock()))return {status:'blocked'};
  let reservation;
  try{reservation=await budgetStore.reserve({phoneNumberId:state.phoneNumberId,requestId:input.requestId,limit:state.monthlyLimit});}catch{return {status:'unavailable'};}
  if(!reservation?.reserved)return {status:reservation?.reason??'unavailable'};
  // Recheck current permission, active state, time window and period before dispatch.
  let current;
  try{current=await loadAuthorizedConversation(identity);}catch{return {status:'reserved_not_sent'};}
  if(!canSend(current,input,clock())||current.phoneNumberId!==state.phoneNumberId||current.monthlyLimit!==state.monthlyLimit||current.openedAt!==state.openedAt||current.protectedContact!==state.protectedContact||billingMonth(clock())!==reservation.period)return {status:'reserved_not_sent'};
  try{
   const result=await simulateTransport({actorUid:input.actorUid,conversationKey:input.conversationKey,requestId:input.requestId,phoneNumberId:current.phoneNumberId,protectedContact:current.protectedContact,body:input.body.trim()});
   return {status:result?.status==='accepted'?'simulated_accepted':result?.status==='rejected'?'simulated_rejected':'simulated_uncertain',remaining:reservation.remaining};
  }catch{return {status:'simulated_uncertain',remaining:reservation.remaining};}
 };
}

