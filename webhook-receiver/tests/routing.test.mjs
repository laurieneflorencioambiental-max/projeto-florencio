import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultKnowledge,simulateKnowledge,humanHandoffSector,serviceIntent} from '../lib/training.mjs';
const knowledge=defaultKnowledge();
const message=body=>({type:'text',text:{body}});
test('explicit human requests route to the named sector in training simulation and after-hours selection',()=>{
 for(const [text,sector] of [
 ['TESTE: Quero falar com um atendente do Financeiro.','financeiro'],
 ['Quero falar com um atendente de Agendamento.','agendamento'],
 ['Preciso de um atendente da Documentação.','documentos'],
 ['Quero falar com um atendente do Comercial.','comercial'],
 ['Quero falar com um atendente da Área Técnica.','area_tecnica'],
 ['Quero falar com um atendente da Central de Relacionamento.','central_relacionamento'],
 ['Quero falar com o financeiro.','financeiro']]){
  assert.equal(serviceIntent(message(text)).human,true,text);
  const result=simulateKnowledge(text,knowledge);
  assert.equal(result.sector,sector,text);assert.equal(result.source,'handoff');assert.equal(result.nextState,'human_active');
  assert.equal(humanHandoffSector(message(text),knowledge),sector);
 }
});
test('generic, ambiguous and negated human requests retain default triage; protected requests do not route by name',()=>{
 for(const text of ['Quero falar com um atendente.','Quero um atendente do financeiro e comercial.','Quero um atendente, não do financeiro.']){
  assert.equal(simulateKnowledge(text,knowledge).sector,'central_relacionamento',text);
 }
 assert.equal(humanHandoffSector(message('Acidente, quero um atendente do financeiro'),knowledge),'central_relacionamento');
 const custom={...knowledge,systemSectors:{handoffReply:'agendamento'}};
 assert.equal(simulateKnowledge('Quero falar com um atendente.',custom).sector,'agendamento');
 assert.equal(simulateKnowledge('Quero falar com um atendente do Financeiro.',custom).sector,'financeiro');
});
