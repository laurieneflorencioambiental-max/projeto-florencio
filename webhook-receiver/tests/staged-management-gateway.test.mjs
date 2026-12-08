import test from 'node:test';
import assert from 'node:assert/strict';
import {createStagedManagementGateway} from '../lib/staged-management-gateway.mjs';
import {runStagedHomologation} from '../lib/staged-homologation.mjs';
const origin='https://preview.example.test',conversationKey='a'.repeat(64),calls=[];
const handler=createStagedManagementGateway({expectedOrigin:origin,verifyIdentity:async auth=>{if(auth==='Bearer valid')return 'server_verified';throw Error('invalid');},transition:async input=>{calls.push(input);return {status:'simulated_updated'};},routingAdmin:{setAvailability:async input=>{calls.push(input);return {status:'simulated_updated'};},saveRoster:async input=>{calls.push(input);return {status:'simulated_updated'};}}});
const request=(body,auth='Bearer valid',requestOrigin=origin)=>new Request(origin+'/fixture',{method:'POST',headers:{authorization:auth,origin:requestOrigin,'content-type':'application/json'},body:JSON.stringify(body)});
test('management uses verified identity and rejects extra actor, role and origin fields',async()=>{
 calls.length=0;const input={action:'assume',conversationKey,expectedUpdateTime:'v1'};
 assert.equal((await handler(request(input,'Bearer invalid'))).status,403);
 assert.equal((await handler(request(input,'Bearer valid','https://other.example.test'))).status,403);
 assert.equal((await handler(request({...input,actorUid:'forged'}))).status,400);
 assert.equal((await handler(request({...input,role:'manager'}))).status,400);
 assert.equal(calls.length,0);
 assert.equal((await handler(request(input))).status,200);assert.equal(calls[0].actorUid,'server_verified');
});
test('management validates action and bounded roster without exposing result internals',async()=>{
 calls.length=0;
 assert.equal((await handler(request({action:'transfer',conversationKey,expectedUpdateTime:'v1',targetUid:'fake',targetSector:'invalid'}))).status,400);
 assert.equal((await handler(request({action:'roster',sector:'financeiro',memberUids:['fake','fake'],expectedUpdateTime:null,enabled:true}))).status,400);
 assert.equal((await handler(request({action:'availability',availability:'busy',expectedUpdateTime:'v1'}))).status,200);
 const r=await handler(request({action:'roster',sector:'financeiro',memberUids:['fake'],expectedUpdateTime:null,enabled:true}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'simulated_updated',simulation:true});
 assert.equal(calls.length,2);
});
test('homologation integrates ten scenarios and starts fresh on every invocation',async()=>{
 const a=await runStagedHomologation(),b=await runStagedHomologation();
 assert.equal(a.simulation,true);assert.equal(a.total,10);assert.equal(a.passed,10);assert.deepEqual(a,b);assert(a.checks.every(check=>check.passed));
 assert(!JSON.stringify(a).includes('1202555'));assert(!JSON.stringify(a).includes('fixture-token'));
});
