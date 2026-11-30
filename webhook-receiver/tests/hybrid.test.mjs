import assert from 'node:assert/strict';
import {defaultKnowledge,validateKnowledge} from '../lib/training.mjs';
import {simulateHybrid} from '../lib/hybrid.mjs';
const k=defaultKnowledge();
k.sectors.financeiro.entries.push({id:'boleto',title:'Segunda via de boleto',keywords:['segunda via de boleto'],response:'Texto aprovado financeiro.',enabled:true});
k.sectors.financeiro.entries.push({id:'disabled',title:'Desativada',keywords:['inativo'],response:'Não aprovada.',enabled:false});
const knowledge=validateKnowledge(k);
const exact=async(id,certainty='high')=>({id,certainty});
let calls=0;
const choose=async()=>{calls++;return exact('entry:boleto');};
assert.equal((await simulateHybrid('Preciso receber novamente o documento de cobrança',knowledge,'new',choose)).body,'Texto aprovado financeiro.');
assert.equal(calls,1);
assert.equal((await simulateHybrid('Quero agendar um ASO',knowledge,'new',choose)).body,knowledge.systemReplies.asoForm);
assert.equal(calls,1);
for(const answer of [{id:'invented',certainty:'high'},{id:'entry:disabled',certainty:'high'},{id:'entry:boleto',certainty:'uncertain'},{id:'entry:boleto',certainty:'high',text:'Inventado'},{text:'Inventado'}]){
 const r=await simulateHybrid('Pode ajudar?',knowledge,'new',async()=>answer);assert.equal(r.body,knowledge.systemReplies.handoffReply);assert.equal(r.nextState,'human_active');
}
assert.equal((await simulateHybrid('Pode ajudar?',knowledge,'new',async()=>{throw Error('offline')})).source,'hybrid_unavailable');
assert.equal((await simulateHybrid('Qual o horário?',knowledge,'human_active',choose)).body,null);
assert.equal((await simulateHybrid('Qual o endereço completo?',knowledge,'address_answered',choose)).body,knowledge.systemReplies.handoffReply);
assert.equal((await simulateHybrid('Meu CPF é 12345678900',knowledge,'new',choose)).body,knowledge.systemReplies.handoffReply);
assert.equal((await simulateHybrid('Estou com dor urgente',knowledge,'new',choose)).body,knowledge.systemReplies.handoffReply);
assert.equal(calls,1);
console.log('PASS: exact approved output, semantic selection, disabled/unknown refusal, altered JSON, privacy, offline and human pause');
