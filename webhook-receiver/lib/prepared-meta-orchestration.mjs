import {createIntegratedStagedService} from './integrated-staged-service.mjs';
import {createPreparedMetaServiceTransport} from './prepared-meta-service-transport.mjs';
import {normalizePreparedDelivery} from './prepared-delivery-status.mjs';
import {createPreparedDeliveryLedger} from './prepared-delivery-ledger.mjs';

// Internal end-to-end fixture composition: simulated Meta requests only.
// No default fetch or live token; never attach this to a public route yet.
export function createPreparedMetaOrchestration({mode,graphVersion,fixtureToken,correlationSecret,providerRequest,...options}){
 if(mode!=='simulation'||typeof providerRequest!=='function'||new Set([correlationSecret,options.conversationSecret,options.contactSecret,options.budgetSecret]).size!==4)throw Error('META_ORCHESTRATION_DISABLED');
 const transport=createPreparedMetaServiceTransport({mode,phoneNumberId:options.phoneNumberId,graphVersion,fixtureToken,correlationSecret,request:providerRequest});
 const ledger=createPreparedDeliveryLedger({mode,projectId:options.projectId,databaseId:options.databaseId,accessToken:options.accessToken,request:options.request,clock:options.clock});
 const service=createIntegratedStagedService({...options,mode,simulateProvider:async (input,context)=>{
  const outcome=await transport(input);
  if(outcome.status!=='accepted')return outcome;
  // Acceptance is not delivery. Persist only the opaque key and conversation
  // association. The existing atomic quota reservation stays consumed on error.
  try{await ledger.recordAccepted({messageKey:outcome.messageKey,conversationKey:context.conversationKey});return {status:'accepted'};}catch{return {status:'uncertain'};}
 },receiptSink:async raw=>{
  const event=normalizePreparedDelivery({correlationSecret,phoneNumberId:options.phoneNumberId,status:raw});
  if(event)await ledger.recordReceipt(event);
 }});
 return Object.freeze({...service,activationAllowed:false});
}
