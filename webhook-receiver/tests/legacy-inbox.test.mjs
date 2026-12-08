import test from 'node:test';
import assert from 'node:assert/strict';
import legacy from '../api/inbox.mjs';
test('retired manual bridge cannot process messages or write data',async()=>{
 const original=global.fetch;
 global.fetch=async()=>{throw Error('legacy bridge must never make an external request');};
 try{
  for(const method of ['GET','POST','PATCH']){
   const r=await legacy.fetch(new Request('https://fixture.invalid/api/inbox',{method}));
   assert.equal(r.status,410);
   assert.equal((await r.json()).status,'disabled');
   assert.equal(r.headers.get('cache-control'),'no-store');
  }
 }finally{global.fetch=original;}
});
