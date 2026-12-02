import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTestMembers,memberMayAccess,chooseAvailableMember,readTestMembers} from '../lib/training.mjs';
const a={uid:'fakeA',label:'Teste 01',sectors:['financeiro'],availability:'available'};
const b={uid:'fakeB',label:'Teste 02',sectors:['financeiro','documentos'],availability:'available'};
test('sector round robin skips busy and unavailable',()=>{
 assert.equal(chooseAvailableMember([a,b],'financeiro').uid,a.uid);
 assert.equal(chooseAvailableMember([a,b],'financeiro','Teste 01').uid,b.uid);
 assert.equal(chooseAvailableMember([a,b],'financeiro','Teste 02').uid,a.uid);
 assert.equal(chooseAvailableMember([{...a,availability:'busy'},b],'financeiro').uid,b.uid);
 assert.equal(chooseAvailableMember([{...a,availability:'unavailable'}],'financeiro'),null);
 assert.equal(chooseAvailableMember([a,b],'comercial'),null);
});
test('member may see only assigned own conversation in allowed sector',()=>{
 assert.equal(memberMayAccess({assigneeUid:a.uid,sector:'financeiro'},a),true);
 assert.equal(memberMayAccess({assigneeUid:b.uid,sector:'financeiro'},a),false);
 assert.equal(memberMayAccess({assigneeUid:a.uid,sector:'documentos'},a),false);
 assert.equal(memberMayAccess({assigneeUid:null,sector:'financeiro'},a),false);
 assert.equal(memberMayAccess({assigneeUid:a.uid,sector:'financeiro'},null),false);
});
test('membership validation rejects duplicate slots and invalid sector',()=>{
 assert.deepEqual(validateTestMembers([a,b]),[a,b]);
 assert.throws(()=>validateTestMembers([a,{...a,uid:'fakeC'}]));
 assert.throws(()=>validateTestMembers([{...a,sectors:['unknown']}]));
 assert.throws(()=>validateTestMembers([{...a,availability:'unknown'}]));
});
test('missing team document preserves isolated fictitious roster mode',async()=>{
 assert.deepEqual(await readTestMembers('demo-project','fake',async()=>new Response(null,{status:404})),{members:[],revision:0,updateTime:null});
});
