import {createHmac} from 'node:crypto';
import {createLiveDraftInboundStore,openProtectedContact} from './live-draft-inbound-store.mjs';
import {createStagedInboundHandler} from './staged-inbound-handler.mjs';
import {createLiveDraftLifecycle} from './live-draft-lifecycle.mjs';
import {createLiveDraftRoutingAdmin} from './live-draft-routing.mjs';
import {createLiveDraftReader} from './live-draft-reader.mjs';
import {createBudgetStore} from './production-budget.mjs';
import {createAuthenticatedStagedGateway} from './authenticated-staged-gateway.mjs';
import {createStagedManagementGateway} from './staged-management-gateway.mjs';

// In-memory/fixture composition only. No Meta endpoint, access token, deployment
// route or live-mode override. The injected provider is a simulation fixture.
export function createIntegratedStagedService({mode,projectId,databaseId,accessToken,conversationSecret,contactSecret,budgetSecret,adminUids,wabaId,phoneNumberId,appSecret,expectedOrigin,verifyIdentity,request,simulateProvider,receiptSink,clock=Date.now}){
 if(mode!=='simulation'||typeof simulateProvider!=='function'||new Set([conversationSecret,contactSecret,budgetSecret]).size!==3)throw Error('INTEGRATED_DRAFT_DISABLED');
 const shared={projectId,databaseId,accessToken,request,clock};
 const store=createLiveDraftInboundStore({...shared,conversationSecret,contactSecret});
 const receive=createStagedInboundHandler({mode,wabaId,phoneNumberId,appSecret,store,receiptSink});
 const transition=createLiveDraftLifecycle({...shared,mode,conversationSecret,adminUids});
 const routingAdmin=createLiveDraftRoutingAdmin({...shared,mode,conversationSecret,adminUids});
 const reader=createLiveDraftReader({...shared,conversationKeySecret:conversationSecret,adminUids,includeProtectedContact:true});
 const budgetStore=createBudgetStore({...shared,secret:budgetSecret});
 // Confirm that the protected contact is bound to the selected conversation.
 // Raw recipient digits exist only in memory, never in an API response.
 function resolve(state){
  if(state.phoneNumberId!==phoneNumberId)throw Error('DRAFT_CONTACT_MISMATCH');
  const recipient=openProtectedContact({secret:contactSecret,phoneNumberId:state.phoneNumberId,conversationKey:state.conversationKey,protectedContact:state.protectedContact});
  const expected=createHmac('sha256',Buffer.from(conversationSecret,'base64')).update('live-conversation:').update(state.phoneNumberId+':'+recipient).digest('hex');
  if(expected!==state.conversationKey)throw Error('DRAFT_CONTACT_MISMATCH');
  return recipient;
 }
 async function loadAuthorizedConversation(identity){
  const state=await reader(identity);if(!state)return null;
  try{resolve(state);}catch{return null;}
  return state;
 }
 const send=createAuthenticatedStagedGateway({expectedOrigin,verifyIdentity,budgetStore,loadAuthorizedConversation,clock,simulateTransport:async input=>{
  const recipient=resolve(input);
  // Shape of a text-only service message; delivered to mock provider only.
  return simulateProvider({phoneNumberId:input.phoneNumberId,message:{messaging_product:'whatsapp',recipient_type:'individual',to:recipient,type:'text',text:{preview_url:false,body:input.body}}},{conversationKey:input.conversationKey,requestId:input.requestId});
 }});
 const manage=createStagedManagementGateway({expectedOrigin,verifyIdentity,transition,routingAdmin});
 return {receive,send,manage,transition,routingAdmin};
}

