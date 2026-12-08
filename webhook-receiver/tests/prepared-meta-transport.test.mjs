import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createPreparedMetaServiceTransport,deriveProviderMessageKey} from '../lib/prepared-meta-service-transport.mjs';
import {normalizePreparedDelivery,mergePreparedDelivery} from '../lib/prepared-delivery-status.mjs';
const phoneNumberId='123456789012345',correlationSecret=randomBytes(32).toString('base64'),fixtureToken='fixture-transport-test',graphVersion='v27.0';
const input={phoneNumberId,message:{messaging_product:'whatsapp',recipient_type:'individual',to:'12025550101',type:'text',text:{preview_url:false,body:'TESTE: Texto fictício'}}};
const config={mode:'simulation',phoneNumberId,graphVersion,fixtureToken,correlationSecret};
test('official API-shaped request is text only, bounded and never exposes token or provider id in result',async()=>{
 let calls=0;const transport=createPreparedMetaServiceTransport({...config,request:async(url,opts)=>{
  calls++;assert.equal(url,'https://graph.facebook.com/v27.0/123456789012345/messages');assert.equal(opts.method,'POST');assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer '+fixtureToken);assert.deepEqual(JSON.parse(opts.body),input.message);assert(opts.signal instanceof AbortSignal);
  return Response.json({messaging_product:'whatsapp',messages:[{id:'wamid.mock-accepted'}]});
 }});
 const result=await transport(input);assert.equal(result.status,'accepted');assert.equal(result.messageKey,deriveProviderMessageKey({correlationSecret,phoneNumberId,providerMessageId:'wamid.mock-accepted'}));assert.equal(calls,1);assert(!JSON.stringify(result).includes('wamid.mock-accepted'));assert(!JSON.stringify(result).includes(fixtureToken));
});
test('mode live, real token, malformed version, test asset and missing request cannot initialize',()=>{
 const request=async()=>{throw Error('must not be invoked');};
 for(const override of [{mode:'live'},{fixtureToken:'actual-like-token'},{graphVersion:'v27.0/other'},{phoneNumberId:'1432881259912328'},{request:undefined}])assert.throws(()=>createPreparedMetaServiceTransport({...config,request,...override}),/META_DRAFT_DISABLED/);
});
test('invalid destination, account, templates and real content fail without transport invocation',async()=>{
 let calls=0;const transport=createPreparedMetaServiceTransport({...config,request:async()=>{calls++;return Response.json({});}});
 for(const request of [{...input,phoneNumberId:'223456789012345'},{...input,message:{...input.message,type:'template'}},{...input,message:{...input.message,to:'invalid'}},{...input,message:{...input.message,text:{preview_url:true,body:'TESTE: Texto'}}},{...input,message:{...input.message,text:{preview_url:false,body:'Texto sem marcador'}}},{...input,message:{...input.message,text:{preview_url:false,body:'TESTE: '}}}])await assert.rejects(transport(request),/META_DRAFT_INVALID/);
 assert.equal(calls,0);
});
test('known provider rejection preserves code only; no error detail or retry',async()=>{
 let calls=0;const transport=createPreparedMetaServiceTransport({...config,request:async()=>{calls++;return Response.json({error:{code:130497,message:'synthetic private detail'}},{status:400});}});
 assert.deepEqual(await transport(input),{status:'rejected',code:130497});assert.equal(calls,1);
});
test('timeout, malformed response, oversized body and server error are uncertain, never retried',async()=>{
 for(const response of [()=>{throw Error('mock timeout');},()=>Response.json({messages:[]}),()=>new Response('x'.repeat(70000)),()=>Response.json({error:{code:2}},{status:503}),()=>Response.json({error:{code:2}},{status:408})]){
  let calls=0;const transport=createPreparedMetaServiceTransport({...config,request:async()=>{calls++;return response();}});
  assert.deepEqual(await transport(input),{status:'uncertain'});assert.equal(calls,1);
 }
});
test('delivery receipt derives same opaque key, strips raw customer and provider metadata',()=>{
 const id='wamid.mock-delivered',status={id,status:'delivered',recipient_id:'12025550101',timestamp:'1796742000',pricing:{category:'service'},errors:[{code:1,message:'private detail'}]};
 const event=normalizePreparedDelivery({correlationSecret,phoneNumberId,status});assert.equal(event.status,'delivered');assert.equal(event.messageKey,deriveProviderMessageKey({correlationSecret,phoneNumberId,providerMessageId:id}));assert.equal(event.code,null);
 for(const value of [id,'12025550101','private detail','pricing'])assert(!JSON.stringify(event).includes(value));
 assert.equal(normalizePreparedDelivery({correlationSecret,phoneNumberId,status:{...status,status:'unknown'}}),null);
});
test('acceptance is not delivery; late sent or failure cannot downgrade delivered/read',()=>{
 const id='wamid.mock-delivered',messageKey=deriveProviderMessageKey({correlationSecret,phoneNumberId,providerMessageId:id});
 const event=(status,timestamp='1796742000')=>normalizePreparedDelivery({correlationSecret,phoneNumberId,status:{id,status,timestamp,errors:[{code:131000}]}});
 const accepted={messageKey,status:'accepted',at:new Date(1796741999000).toISOString(),code:null};
 let current=mergePreparedDelivery(accepted,event('sent'));assert.equal(current.status,'sent');
 current=mergePreparedDelivery(current,event('delivered'));assert.equal(current.status,'delivered');
 assert.equal(mergePreparedDelivery(current,event('sent')).status,'delivered');assert.equal(mergePreparedDelivery(current,event('failed')).status,'delivered');
 current=mergePreparedDelivery(current,event('read'));assert.equal(current.status,'read');
 assert.equal(mergePreparedDelivery(current,event('delivered')).status,'read');
 assert.throws(()=>mergePreparedDelivery(accepted,{...event('delivered'),messageKey:'a'.repeat(64)}),/META_DELIVERY_INVALID/);
});
