// Optional, explicitly launched acceptance test against a disposable local
// Firestore emulator. Never uses GCP project IDs, credentials or public URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPreparedDeliveryLedger} from '../lib/prepared-delivery-ledger.mjs';

const projectId='demo-crm-receipt',databaseId='crm-whatsapp-live';
const root=`/v1/projects/${projectId}/databases/${databaseId}/documents`;
const host='http://127.0.0.1:18787';
const local=async(input,options)=>{
 const url=new URL(input);assert.equal(url.origin,'https://firestore.googleapis.com');assert(url.pathname===root+':commit'||url.pathname.startsWith(root+'/'));assert.equal(url.search,'');
 // The emulator alone recognizes the synthetic owner token. It never leaves localhost.
 return fetch(host+url.pathname,{...options,headers:{Authorization:'Bearer owner','Content-Type':'application/json'},redirect:'error'});
};
const hash=value=>createHash('sha256').update(value).digest('hex');
const stamp=Date.now(),attemptKey=hash('fixture-attempt-'+stamp),messageKey=hash('fixture-message-'+stamp),conversationKey=hash('fixture-conversation-'+stamp);
const event=(status,extra={})=>({attemptKey,messageKey,status,at:new Date(stamp+1000).toISOString(),code:status==='failed'?130497:null,...extra});
const ledger=createPreparedDeliveryLedger({mode:'simulation',projectId,databaseId,accessToken:'emulator-only',request:local,clock:()=>stamp});
async function get(collection,id){const r=await fetch(`${host}${root}/${collection}/${id}`,{headers:{Authorization:'Bearer owner'},redirect:'error'});assert.equal(r.status,200);return (await r.json()).fields;}

test('real local emulator stores early and concurrent delivery receipts atomically',async()=>{
 assert.equal((await ledger.stage({attemptKey,conversationKey})).status,'recorded');
 assert.equal((await get('whatsapp-live-delivery',attemptKey)).status.stringValue,'reserved');
 // Simulate callbacks arriving in parallel BEFORE the provider send response.
 const receipts=await Promise.all(['sent','delivered','read','read'].map(status=>ledger.recordReceipt(event(status))));
 assert(receipts.every(v=>['updated','duplicate_or_older'].includes(v.status)));
 assert.equal((await ledger.recordAccepted({attemptKey,messageKey,conversationKey})).status,'duplicate_or_older');
 assert.equal((await ledger.recordReceipt(event('failed'))).status,'duplicate_or_older');
 const main=await get('whatsapp-live-delivery',attemptKey),idx=await get('whatsapp-live-delivery-index',messageKey);
 assert.equal(main.status.stringValue,'read');assert.equal(main.messageKey.stringValue,messageKey);assert.equal(main.conversationKey.stringValue,conversationKey);assert.equal(idx.attemptKey.stringValue,attemptKey);
 assert.deepEqual(Object.keys(main).sort(),['environment','schemaVersion','kind','attemptKey','messageKey','conversationKey','status','at','code'].sort());
 assert.equal((await ledger.recordReceipt(event('read',{attemptKey:hash('unknown')}))).status,'ignored_unknown');
 assert.equal((await ledger.recordReceipt(event('read',{messageKey:hash('mismatch')}))).status,'ignored_mismatch');
 assert.equal((await ledger.recordReceipt(event('read',{attemptKey:undefined}))).status,'duplicate_or_older');
 assert.equal((await get('whatsapp-live-delivery',attemptKey)).status.stringValue,'read');
});
