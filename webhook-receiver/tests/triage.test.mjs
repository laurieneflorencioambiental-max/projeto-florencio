// Offline test of the actual receiver; all network calls are mocked.
import assert from 'node:assert/strict';
import {defaultKnowledge,validateKnowledge,simulateKnowledge} from '../lib/training.mjs';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import receiver, {analyzeNaturalAppointment,replyCandidate,serviceIntent,serviceReply,ASO_FORM,SERVICE_INFO,ADDRESS_REPLY,HANDOFF_REPLY,normalizeTestRecipient} from '../api/webhook.mjs';
// Freeze the synthetic clock at noon in Brasilia, independent of CI execution time.
const RealDate=Date,fixedTime=Date.parse('2026-12-08T15:00:00Z');
globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[fixedTime]));}static now(){return fixedTime;}};
const confirmationPrompt='\n\nConsegui esclarecer sua d�vida? Se sim, responda: Sim, resolveu minha d�vida.';
const key = generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
Object.assign(process.env,{
 WHATSAPP_WEBHOOK_TEST_ENABLED:'true',WHATSAPP_WEBHOOK_VERIFY_TOKEN:'fixture',
 META_APP_SECRET:'fixture-secret',WHATSAPP_FIRESTORE_PRIVATE_KEY:key,
 WHATSAPP_N8N_WEBHOOK_URL:'https://fixture.trycloudflare.com/webhook/crm-florencio-whatsapp-teste',
 WHATSAPP_N8N_WEBHOOK_TOKEN:'a'.repeat(64)
});
let saved, forwarded; const appointments=new Map(); const attempts=new Map(); const handoffs=new Map(); const inboxRows=new Map(); let publishedKnowledge=null; const sends=[]; let graphOutcome='accepted';
globalThis.fetch=async(url,opts={})=>{
  const u=String(url);
  if(u.startsWith('https://oauth2.googleapis.com/')) return Response.json({access_token:'fixture'});
  if(u.startsWith('https://graph.facebook.com/')) {
    assert.equal(u,'https://graph.facebook.com/v27.0/1432881259912328/messages');
    sends.push(JSON.parse(opts.body));
    if(graphOutcome==='uncertain') throw new Error('mock timeout');
    if(graphOutcome==='rejected') return Response.json({error:{code:130497}},{status:400});
    return Response.json({messages:[{id:'wamid.outbound.mock'}]});
  }
  if(u.startsWith('https://firestore.googleapis.com/')) {
    if(new URL(u).pathname.endsWith('/whatsapp-test-control/module'))return new Response(null,{status:404});
    if(u.includes('/whatsapp-test-team/'))return new Response(null,{status:404});
    if(u.includes('/whatsapp-test-agent-knowledge/published'))return publishedKnowledge?Response.json({fields:{environment:{stringValue:'test'},knowledgeJson:{stringValue:JSON.stringify(publishedKnowledge)}}}):new Response('',{status:404});
    if(u.includes('/whatsapp-test-human-handoffs')) {
      const target=new URL(u); const id=opts.method==='POST'?target.searchParams.get('documentId'):target.pathname.split('/').pop();
      if(opts.method==='POST') {if(handoffs.has(id))return new Response('',{status:409});handoffs.set(id,{fields:JSON.parse(opts.body).fields,updateTime:'2026-11-27T10:00:00Z'});return Response.json({});}
      if(opts.method==='PATCH') {handoffs.set(id,{fields:{...handoffs.get(id).fields,...JSON.parse(opts.body).fields},updateTime:'2026-11-27T10:01:00Z'});return Response.json({});}
      return handoffs.has(id)?Response.json(handoffs.get(id)):new Response('',{status:404});
    }
    if(u.includes('/whatsapp-test-reply-attempts')) {
      const target=new URL(u); const id=opts.method==='POST'?target.searchParams.get('documentId'):target.pathname.split('/').pop();
      if(!opts.method||opts.method==='GET')return attempts.has(id)?Response.json(attempts.get(id)):new Response(null,{status:404});
      if(opts.method==='POST') {if(attempts.has(id))return new Response('',{status:409});attempts.set(id,JSON.parse(opts.body));return Response.json({});}
      attempts.set(id,{fields:{...attempts.get(id).fields,...JSON.parse(opts.body).fields}});return Response.json({});
    }
    if(u.includes('/whatsapp-test-appointment-requests?')) {const id=new URL(u).searchParams.get('documentId'); if(appointments.has(id)) return new Response('',{status:409});appointments.set(id,JSON.parse(opts.body));return Response.json({});}
    if(u.includes('/whatsapp-test-inbox?')){
      const id=new URL(u).searchParams.get('documentId');
      assert.equal(opts.method,'POST');
      if(inboxRows.has(id))return new Response(null,{status:409});
      inboxRows.set(id,JSON.parse(opts.body));return Response.json({});
    }
    if(u.includes('/whatsapp-test-webhook-receipts?')){assert.equal(opts.method,'POST');saved=JSON.parse(opts.body);return Response.json({});}
    throw Error('unexpected synthetic Firestore request');
  }
  if(u.startsWith('https://fixture.trycloudflare.com/')) {forwarded=JSON.parse(opts.body);return Response.json({status:'received_test_only'});}
  throw new Error('unexpected destination');
};
const examples=['Quero agendar um exame admissional','Preciso da segunda via do ASO','Preciso de boleto','Preciso de or�amento','Ol�!','Preciso de orienta��o sobre PGR e LTCAT','D�vida sobre eSocial','Quero agendar e pagar o boleto','Estou com dor urgente','Texto sem categoria'];
const messages=examples.map(body=>({type:'text',text:{body}}));
messages.push({type:'image',image:{id:'mock'}});
const payload={object:'whatsapp_business_account',entry:[{id:'1177893114843156',changes:[{field:'messages',value:{metadata:{phone_number_id:'1432881259912328'},messages}}]}]};
const raw=JSON.stringify(payload);
const signature='sha256='+createHmac('sha256','fixture-secret').update(raw).digest('hex');
const response=await receiver.fetch(new Request('https://example.test/api/webhook',{method:'POST',headers:{'x-hub-signature-256':signature},body:raw}));
assert.equal(response.status,200);
assert.deepEqual(saved.fields.triageCounts.mapValue.fields,{
 agendamento:{integerValue:'1'},documentos:{integerValue:'1'},financeiro:{integerValue:'1'},comercial:{integerValue:'1'},central_relacionamento:{integerValue:'5'},area_tecnica:{integerValue:'2'}
});
assert.deepEqual(forwarded,{environment:'test',messages:11,statuses:0});
for (const sample of examples) assert(!JSON.stringify(saved).includes(sample));
console.log('PASS: categories, ambiguity, non-text, no body persistence, unchanged N8N forwarding');

const sample='AGENDAMENTO TESTE | Empresa Exemplo | ADMISSIONAL | 2 | 30/11/2026';
const sampleMessages=[{id:'wamid.fixture-1',from:'TEST-SENDER',type:'text',text:{body:sample}},{id:'wamid.fixture-2',type:'text',text:{body:sample.replace('30/11','31/11')}},{id:'wamid.fixture-3',type:'text',text:{body:sample.replace('Empresa Exemplo','Dado pessoal qualquer')}}];
const signed=(phone)=>{const p={object:'whatsapp_business_account',entry:[{id:'1177893114843156',changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:sampleMessages}}]}]};const b=JSON.stringify(p);return new Request('https://example.test/api/webhook',{method:'POST',headers:{'x-hub-signature-256':'sha256='+createHmac('sha256','fixture-secret').update(b).digest('hex')},body:b});};
assert.equal((await receiver.fetch(signed('wrong-phone'))).status,200);assert.equal(appointments.size,0);
assert.equal((await receiver.fetch(signed('1432881259912328'))).status,200);assert.equal(appointments.size,1);
assert.equal((await receiver.fetch(signed('1432881259912328'))).status,200);assert.equal(appointments.size,1);
const [id,doc]=[...appointments.entries()][0];assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);assert.equal(doc.fields.company.stringValue,'Empresa Exemplo');assert.equal(doc.fields.employeeCount.integerValue,'2');assert.equal(doc.fields.preferredDate.stringValue,'2026-11-30');assert.equal(doc.fields.status.stringValue,'pendente');assert.equal(doc.fields.source.stringValue,'whatsapp_test');
for(const value of [sample,'wamid.fixture-1','TEST-SENDER','Dado pessoal qualquer'])assert(!JSON.stringify(doc).includes(value));
console.log('PASS: isolated test asset, strict structured appointment, duplicates, invalid dates and no sender or raw message storage');


const timestamp=String(Date.parse('2026-11-27T15:00:00Z')/1000);
const natural=(body,id='wamid.natural-1')=>({id,from:'SYNTHETIC-SENDER',timestamp,type:'text',text:{body}});
const full='Ol�! Gostaria de agendar dois exames admissionais para segunda-feira para a Empresa Exemplo.';
assert.deepEqual(analyzeNaturalAppointment(natural(full),'agendamento').appointment,{
 messageId:'wamid.natural-1',company:'Empresa Exemplo',examType:'admissional',employeeCount:2,preferredDate:'2026-11-30'
});
assert.deepEqual(analyzeNaturalAppointment(natural('Quero agendar dois exames admissionais para segunda-feira.'),'agendamento').missing,['company']);
assert.deepEqual(analyzeNaturalAppointment(natural('Quero agendar para Empresa Exemplo.'),'agendamento').missing,['examType','employeeCount','preferredDate']);
assert.equal(analyzeNaturalAppointment(natural('Quero remarcar dois exames admissionais da Empresa Exemplo para amanh�.'),'agendamento'),null);
assert.equal(analyzeNaturalAppointment(natural('Quero agendar dois exames admissionais para amanh� da Empresa Exemplo.'),'central_relacionamento'),null);
assert.equal(analyzeNaturalAppointment(natural('Quero agendar dois exames admissionais para 31/11/2026 da Empresa Exemplo.'),'agendamento').appointment,null);
assert.equal(analyzeNaturalAppointment(natural('Quero agendar dois exames admissionais e demissionais para 30/11/2026 da Empresa Exemplo.'),'agendamento').appointment,null);
assert.equal(analyzeNaturalAppointment(natural('Quero agendar dois exames admissionais para 30/11/2026 ou 01/12/2026 da Empresa Exemplo.'),'agendamento').appointment,null);
assert.equal(analyzeNaturalAppointment(natural('Quero agendar dois exames admissionais para amanh� da Empresa Outra.'),'agendamento').appointment,null);
assert.match(analyzeNaturalAppointment(natural('Quero agendar dois exames admissionais para segunda-feira.'),'agendamento').draftReply,/empresa de teste/);
const naturalMessages=[natural(full),natural('Quero agendar dois exames admissionais para segunda-feira.','wamid.natural-2'),natural('Quero agendar para Empresa Exemplo.','wamid.natural-3')];
const naturalSigned=()=>{const p={object:'whatsapp_business_account',entry:[{id:'1177893114843156',changes:[{field:'messages',value:{metadata:{phone_number_id:'1432881259912328'},messages:naturalMessages}}]}]};const b=JSON.stringify(p);return new Request('https://example.test/api/webhook',{method:'POST',headers:{'x-hub-signature-256':'sha256='+createHmac('sha256','fixture-secret').update(b).digest('hex')},body:b});};
assert.equal((await receiver.fetch(naturalSigned())).status,200);
assert.equal(appointments.size,2);
assert.deepEqual(saved.fields.appointmentIntakeCounts.mapValue.fields,{complete:{integerValue:'1'},incomplete:{integerValue:'2'},missing_company:{integerValue:'1'},missing_examType:{integerValue:'1'},missing_employeeCount:{integerValue:'1'},missing_preferredDate:{integerValue:'1'}});
assert.deepEqual(forwarded,{environment:'test',messages:3,statuses:0});
assert.equal((await receiver.fetch(naturalSigned())).status,200);
assert.equal(appointments.size,2);
for(const value of [full,'SYNTHETIC-SENDER','wamid.natural-1','Para encaminhar seu agendamento de teste']) {
 assert(!JSON.stringify(saved).includes(value));assert(!JSON.stringify([...appointments.values()]).includes(value));
}
console.log('PASS: natural-language intake, missing fields, date/intent ambiguity, privacy, duplicate delivery and no outbound replies');


const allowed='5511999990000';
const now=String(Math.floor(Date.now()/1000));
const draftBody='Recebemos sua solicita��o';
const fixtureConfig={recipient:allowed};
const current=body=>({type:'text',id:'wamid.reply-1',from:allowed,timestamp:now,text:{body}});
assert.equal(replyCandidate(current('test'),draftBody,null),null);
assert.equal(replyCandidate({...current('test'),from:'5511999990001'},draftBody,fixtureConfig),null);
assert.equal(replyCandidate({...current('test'),timestamp:String(Number(now)-86400)},draftBody,fixtureConfig),null);
assert.equal(replyCandidate({...current('test'),timestamp:String(Number(now)+60)},draftBody,fixtureConfig),null);
assert.equal(replyCandidate({...current('test'),type:'image'},draftBody,fixtureConfig),null);
assert.equal(replyCandidate({...current('test'),id:'invalid'},draftBody,fixtureConfig),null);
assert.deepEqual(replyCandidate(current('test'),draftBody,fixtureConfig),{id:'wamid.reply-1',body:draftBody});
const replySigned=(msg,phone='1432881259912328')=>{const p={object:'whatsapp_business_account',entry:[{id:'1177893114843156',changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[msg]}}]}]};const b=JSON.stringify(p);return new Request('https://example.test/api/webhook',{method:'POST',headers:{'x-hub-signature-256':'sha256='+createHmac('sha256','fixture-secret').update(b).digest('hex')},body:b});};
const request= current('Gostaria de agendar dois exames admissionais para amanh� para a Empresa Exemplo.');
assert.equal((await receiver.fetch(replySigned(request))).status,200);assert.equal(sends.length,0);
Object.assign(process.env,{WHATSAPP_TEST_REPLY_ENABLED:'true',WHATSAPP_TEST_ACCESS_TOKEN:'fixture-graph-token',WHATSAPP_TEST_RECIPIENT_DIGITS:allowed,WHATSAPP_TEST_GRAPH_VERSION:'v27.0'});
assert.equal((await receiver.fetch(replySigned(request,'other-phone'))).status,200);assert.equal(sends.length,0);
assert.equal((await receiver.fetch(replySigned({...request,from:'5511999990001'}))).status,200);assert.equal(sends.length,0);
assert.equal((await receiver.fetch(replySigned({...request,timestamp:String(Number(now)-86400)}))).status,200);assert.equal(sends.length,0);
assert.equal((await receiver.fetch(replySigned(request))).status,200);assert.equal(sends.length,1);
assert.equal(sends[0].to,allowed);assert.equal(sends[0].type,'text');assert.equal(sends[0].text.body,ASO_FORM);
assert.equal((await receiver.fetch(replySigned(request))).status,200);assert.equal(sends.length,1);
const incomplete={...current('Gostaria de agendar dois exames admissionais para amanh�.'),id:'wamid.reply-2'};
assert.equal((await receiver.fetch(replySigned(incomplete))).status,200);assert.equal(sends.length,2);
assert.equal(sends[1].text.body,ASO_FORM);
const unsafe={...current('Quero agendar e estou com dor urgente.'),id:'wamid.reply-urgent'};
assert.equal((await receiver.fetch(replySigned(unsafe))).status,200);assert.equal(sends.length,2);
graphOutcome='rejected';const rejected={...incomplete,id:'wamid.reply-3'};
assert.equal((await receiver.fetch(replySigned(rejected))).status,200);assert.equal(sends.length,3);
assert.equal((await receiver.fetch(replySigned(rejected))).status,200);assert.equal(sends.length,3);
graphOutcome='uncertain';const uncertain={...incomplete,id:'wamid.reply-4'};
assert.equal((await receiver.fetch(replySigned(uncertain))).status,200);assert.equal(sends.length,4);
assert.equal((await receiver.fetch(replySigned(uncertain))).status,200);assert.equal(sends.length,4);
assert.deepEqual([...attempts.values()].map(x=>x.fields.state.stringValue),['accepted','accepted','rejected','uncertain']);
const serialized=JSON.stringify([...attempts.entries()]);
for(const value of [allowed,'wamid.reply-1','fixture-graph-token',sends[0].text.body])assert(!serialized.includes(value));
console.log('PASS: opt-in outbound, authorized test number, 24h gate, duplicate prevention, missing data response, failures and privacy');


const serviceMessage=body=>({type:'text',text:{body}});
for (const body of ['Quero agendar um ASO','Preciso gerar um ASO','Gostaria de emitir um atestado de sa�de ocupacional','Quero fazer exame admissional','Preciso agendar dois exames peri�dicos','Gostaria de marcar exames demissionais','Preciso fazer ASO de mudan�a de riscos ocupacionais','Quero tirar um ASO']) {
 assert.equal(serviceReply(serviceMessage(body)),ASO_FORM,body);
}
for (const body of ['Qual o local de atendimento?','Quais os hor�rios de atendimento?','Onde fica a cl�nica?','Hor�rio','Que horas atende?']) {
 assert.equal(serviceReply(serviceMessage(body)),SERVICE_INFO,body);
}
for (const body of ['Preciso da segunda via do ASO','Quero cancelar um ASO','J� fiz o ASO e quero o resultado','N�o quero agendar um ASO','Preciso de or�amento para um ASO','Estou com dor urgente e quero agendar ASO','CPF: fict�cio RG: fict�cio ASO admissional']) {
 assert.equal(serviceReply(serviceMessage(body)),null,body);
}
assert.equal(serviceReply(serviceMessage('Quero gerar um ASO e quais os locais de atendimento?')),ASO_FORM+'\n\n'+SERVICE_INFO);
for(const field of ['Nome da empresa:','CNPJ:','Nome completo do funcion�rio:','Tipo de exame','RG:','CPF:','Setor:','Fun��o + CBO:','Data de nascimento:','Local da Cl�nica:','Data do atendimento:','N�mero do celular do funcion�rio: (21)','E-mail da empresa:','Faz trabalho em altura?','Faz trabalho em Espa�o Confinado?','F�sico:','Qu�mico:','Biol�gico:','Ergon�mico:','Acidentes:','Nome do m�dico coordenador do PCMSO:','CRM:','N�o nos responsabilizamos','SMS']) assert(ASO_FORM.includes(field),field);
for(const city of ['Centro do Rio de Janeiro','Nova Igua�u','Duque de Caxias','Vila Kosmos / Vila da Penha','Niter�i','Maca�','Guapimirim','8h �s 11h']) assert(SERVICE_INFO.includes(city),city);
graphOutcome='accepted';
const previousSends=sends.length;
for(const [index,body,expected] of [
 [1,'Quero agendar um ASO',ASO_FORM],
 [2,'Onde fica a cl�nica e qual o hor�rio?',SERVICE_INFO+confirmationPrompt],
 [3,'Quero gerar um ASO e quais os locais de atendimento?',ASO_FORM+'\n\n'+SERVICE_INFO],
 [4,'Preciso da segunda via do ASO',HANDOFF_REPLY],
 [5,'CPF: FILLED-FIXTURE RG: FILLED-FIXTURE Quero agendar ASO',null],
]) {
 const before=sends.length;
 assert.equal((await receiver.fetch(replySigned({...current(body),id:'wamid.service-'+index}))).status,200);
 assert.equal(sends.length,before+(expected?1:0),body);
 if(expected)assert.equal(sends.at(-1).text.body,expected);
}
assert.equal(sends.length,previousSends+4);
for(const record of handoffs.values())record.fields.status.stringValue='resolvido';
assert(!JSON.stringify(saved).includes('FILLED-FIXTURE'));
assert(!JSON.stringify([...attempts.values()]).includes('FILLED-FIXTURE'));
console.log('PASS: ASO generation form, locations and hours, combined questions, existing documents human review, no filled-form persistence');


for(const body of ['Qual o endere�o completo?','Me informa os endere�os das cl�nicas','Qual a rua da cl�nica?','Me passa o CEP','Como chegar na cl�nica?']) assert.equal(serviceReply(serviceMessage(body)),ADDRESS_REPLY,body);
assert.equal(serviceReply(serviceMessage('Quero falar com um atendente humano')),HANDOFF_REPLY);
const beforeHandoff=sends.length;
const address1={...current('Qual o endere�o completo da cl�nica?'),id:'wamid.handoff-1'};
assert.equal((await receiver.fetch(replySigned(address1))).status,200);assert.equal(sends.length,beforeHandoff+1);assert.equal(sends.at(-1).text.body,ADDRESS_REPLY);
assert.equal((await receiver.fetch(replySigned(address1))).status,200);assert.equal(sends.length,beforeHandoff+1);
const [handoffId, record]=[...handoffs.entries()][0];
assert.equal(record.fields.status.stringValue,'endereco_informado');
const address2={...current('Preciso do endere�o agora, j� pedi.'),id:'wamid.handoff-2'};
assert.equal((await receiver.fetch(replySigned(address2))).status,200);assert.equal(sends.length,beforeHandoff+2);assert.equal(sends.at(-1).text.body,HANDOFF_REPLY);
assert.equal(handoffs.get(handoffId).fields.status.stringValue,'pendente');
assert.equal(handoffs.get(handoffId).fields.reason.stringValue,'address_insistence');
assert.equal((await receiver.fetch(replySigned(address2))).status,200);assert.equal(sends.length,beforeHandoff+2);
assert.equal((await receiver.fetch(replySigned({...current('Qual o hor�rio de atendimento?'),id:'wamid.handoff-3'}))).status,200);assert.equal(sends.length,beforeHandoff+2);
handoffs.get(handoffId).fields.status.stringValue='em_atendimento';
assert.equal((await receiver.fetch(replySigned({...current('Quero agendar ASO'),id:'wamid.handoff-4'}))).status,200);assert.equal(sends.length,beforeHandoff+2);
handoffs.get(handoffId).fields.status.stringValue='resolvido';
assert.equal((await receiver.fetch(replySigned({...current('Qual o hor�rio de atendimento?'),id:'wamid.handoff-5'}))).status,200);assert.equal(sends.length,beforeHandoff+3);
assert.equal((await receiver.fetch(replySigned({...current('Quero falar com um atendente'),id:'wamid.handoff-6'}))).status,200);assert.equal(sends.length,beforeHandoff+4);
assert.equal(handoffs.get(handoffId).fields.reason.stringValue,'human_requested');
const handoffData=JSON.stringify([...handoffs.entries()]);
for(const value of [allowed,'wamid.handoff-1','Preciso do endere�o agora','Qual o endere�o completo']) assert(!handoffData.includes(value));
console.log('PASS: address policy, repeat escalation, human queue, suppression, resumption and privacy');


assert.equal(normalizeTestRecipient(' +55 (11) 99999-0000 '),allowed);
assert.equal(normalizeTestRecipient(allowed),allowed);
for(const invalid of ['not-a-phone','+55 (11) 99999-0000; +55 11 99999-0001','55','1234567890123456','phone: 5511999990000'])assert.equal(normalizeTestRecipient(invalid),null);
handoffs.get(handoffId).fields.status.stringValue='resolvido';
process.env.WHATSAPP_TEST_RECIPIENT_DIGITS=' +55 (11) 99999-0000 ';
const beforeFormatted=sends.length;
assert.equal((await receiver.fetch(replySigned({...current('Quero agendar ASO'),id:'wamid.formatted-recipient'}))).status,200);
assert.equal(sends.length,beforeFormatted+1);assert.equal(sends.at(-1).to,allowed);
assert.equal((await receiver.fetch(replySigned({...current('Quero agendar ASO'),from:'5511999990001',id:'wamid.formatted-other'}))).status,200);assert.equal(sends.length,beforeFormatted+1);
console.log('PASS: formatted test recipient normalized; other recipient still rejected');


let knowledge=defaultKnowledge();
knowledge.sectors.financeiro.entries.push({id:'test-1',title:'Boleto',keywords:['segunda via de boleto'],response:'Resposta aprovada do financeiro.',enabled:true});
knowledge.sectors.comercial.entries.push({id:'test-2',title:'Or�amento',keywords:['or�amento personalizado'],response:'Resposta comercial.',enabled:true});
knowledge.systemReplies.serviceInfo='Locais e hor�rios atualizados no teste.';
knowledge.context='Contexto interno fict�cio.';
knowledge=validateKnowledge(knowledge);
assert.equal(simulateKnowledge('Quero segunda via de boleto',knowledge).body,'Resposta aprovada do financeiro.');
assert.equal(simulateKnowledge('Quero segunda via de boleto',knowledge).sector,'financeiro');
assert.equal(simulateKnowledge('Quais os locais de atendimento?',knowledge).body,'Locais e hor�rios atualizados no teste.');
assert.equal(simulateKnowledge('Qual o endere�o completo?',knowledge,'address_answered').source,'handoff');
assert.equal(simulateKnowledge('Qual o hor�rio de atendimento?',knowledge,'human_active').body,null);
assert.equal(simulateKnowledge('Estou com dor urgente e quero segunda via de boleto',knowledge).body,null);
assert.throws(()=>validateKnowledge({...knowledge,context:'x'.repeat(8001)}));
handoffs.get(handoffId).fields.status.stringValue='resolvido';
process.env.WHATSAPP_TEST_RECIPIENT_DIGITS=allowed;
publishedKnowledge=knowledge;
const trainingBefore=sends.length;
assert.equal((await receiver.fetch(replySigned({...current('Quero segunda via de boleto'),id:'wamid.knowledge-1'}))).status,200);
assert.equal(sends.length,trainingBefore+1);assert.equal(sends.at(-1).text.body,'Resposta aprovada do financeiro.');
assert.equal(saved.fields.triageCounts.mapValue.fields.financeiro.integerValue,'1');
assert.equal((await receiver.fetch(replySigned({...current('Quais os locais de atendimento?'),id:'wamid.knowledge-2'}))).status,200);
assert.equal(sends.at(-1).text.body,'Locais e hor�rios atualizados no teste.'+confirmationPrompt);
assert(!JSON.stringify(saved).includes('Resposta aprovada do financeiro.'));
console.log('PASS: published training knowledge affects actual receiver and simulation; protected flows remain');

// Published sector assignments must reach the actual test handoff record.
publishedKnowledge=validateKnowledge({...knowledge,systemSectors:{handoffReply:'financeiro',addressReply:'area_tecnica'}});
handoffs.get(handoffId).fields.status.stringValue='resolvido';
assert.equal((await receiver.fetch(replySigned({...current('Quero falar com um atendente'),id:'wamid.sector-finance'}))).status,200);
assert.equal(handoffs.get(handoffId).fields.sector.stringValue,'financeiro');
handoffs.get(handoffId).fields.status.stringValue='resolvido';
assert.equal((await receiver.fetch(replySigned({...current('Qual o endere�o completo?'),id:'wamid.sector-tech-1'}))).status,200);
assert.equal(handoffs.get(handoffId).fields.sector.stringValue,'area_tecnica');
assert.equal((await receiver.fetch(replySigned({...current('Preciso do endere�o agora, j� pedi.'),id:'wamid.sector-tech-2'}))).status,200);
assert.equal(handoffs.get(handoffId).fields.sector.stringValue,'area_tecnica');
console.log('PASS: test webhook queues the assigned sector');

