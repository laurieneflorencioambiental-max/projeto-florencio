const ASO_FORM = `🏥 Informações necessárias para o encaminhamento:

Nome da empresa:
CNPJ:
Nome completo do funcionário:
Tipo de exame (admissional, periódico, demissional, mudança de riscos ocupacionais):
RG:
CPF:
Setor:
Função + CBO:
Data de nascimento:
Local da Clínica:
Data do atendimento:
Número do celular do funcionário: (21)
E-mail da empresa:

Caso haja, preencha as informações abaixo:

Faz trabalho em altura?
Faz trabalho em Espaço Confinado?
(necessário fazer exame complementar)

Descreva os riscos:

Físico:
Químico:
Biológico:
Ergonômico:
Acidentes:

Nome do médico coordenador do PCMSO:
CRM:

Não nos responsabilizamos pelas informações não informadas; inclusões posteriores sujeitas a cobrança.

✅ Favor preencher as informações acima, para enviarmos o encaminhamento.

✅ Para agilizar o atendimento, favor #Não# enviar as informações separadas. Preencher tudo nesse formulário.

✅ O encaminhamento irá para o celular do funcionário via SMS, com cópia para o e-mail do Gestor.`;

const SERVICE_INFO = `🩺 Florêncio Ambiental:
Local de Atendimento - Medicina do Trabalho:

📍Centro do Rio de Janeiro
📍Nova Iguaçu
📍Duque de Caxias
📍Vila Kosmos / Vila da Penha
📍Niterói
📍Macaé
📍Guapimirim

🕚 Horário de atendimento da Medicina do Trabalho: de segunda a sexta, de 8h às 11h.`;

const ADDRESS_REPLY = 'O endereço completo da clínica será informado no encaminhamento, que será enviado ao celular do funcionário por SMS e com cópia para o e-mail do gestor.';
const HANDOFF_REPLY = 'Compreendo. Vou encaminhar seu atendimento a um atendente humano para que possa ajudá-lo. Por favor, aguarde.';

function serviceIntent(message) {
  if(message?.type!=='text' || typeof message.text?.body!=='string') return {aso:false,info:false,address:false,human:false,resistance:false};
  const t=normalize(message.text.body.trim());
  if(!t || t.length>4000 || t.startsWith('agendamento teste |') ||
    /\b(urgente|emergencia|acidente|dor|sintomas?|diagnostico|medicamento|inapto|resultado clinico|resultado de exame)\b/.test(t)) return {aso:false,info:false,address:false,human:false,resistance:false};
  // Completed forms may contain identifying information. Never echo their fields.
  if(/\bcpf\s*:/i.test(t) && /\brg\s*:/i.test(t)) return {aso:false,info:false,address:false,human:false,resistance:false};
  const existing=/\b(segunda via|2a via|2ª via|copia|reimprimir|baixar|resultado|pronto|laudo pronto|ja (?:fiz|realizei|agendei)|cancel\w*|remarc\w*|desmarc\w*|adiar)\b/.test(t);
  const other=/\b(boleto|pix|pagamento|fatura|nota fiscal|cobranca|orcamento|cotacao|preco|valor|proposta|contrato)\b/.test(t);
  const negated=/\bnao\s+(?:quero|preciso|gostaria|desejo|vou|pretendo|agend\w*|gerar|marcar|emitir|fazer)\b/.test(t);
  const asoSubject=/\b(?:asos?|atestado de saude ocupacional|exames? (?:ocupacionais?|admissiona(?:l|is)|demissiona(?:l|is)|periodic[oa]s?)|admissiona(?:l|is)|demissiona(?:l|is)|periodic[oa]s?|mudanca (?:de|do) riscos?(?: ocupacionais)?|retorno ao trabalho)\b/.test(t);
  const action=/\b(agend\w*|marcar|marca|gerar|emitir|solicit\w*|encaminh\w*|preciso|gostaria|quero|desejo|fazer|realizar|providenciar|tirar)\b/.test(t);
  const onboarding=/\b(?:contratei|acab[eo]i? de contratar|nova contratacao|novo funcionario|nova funcionaria|novo colaborador|nova colaboradora|funcionario novo|colaborador novo)\b/.test(t)&&/\b(?:exames?|encaminh\w*|medicina do trabalho|admissao)\b/.test(t);
  const aso=!existing && !other && !negated && ((asoSubject && action)||onboarding);
  const human=(/\b(?:atendente|atendimento humano|pessoa humana|falar com (?:uma pessoa|alguem|o responsavel)|transferir (?:para|o atendimento))\b/.test(t)||/\bfalar com (?:(?:o|a) )?(?:setor )?(?:financeiro|comercial|agendamento|documentacao|area tecnica|central de relacionamento)\b/.test(t)) && !/\bnao (?:quero|preciso) (?:de |falar com )?(?:um )?atendente\b/.test(t);
  const address=!other && !existing && /\b(?:enderecos?|rua|logradouro|numero da clinica|cep|localizacao exata|local exato|ponto de referencia|como chegar|link do maps)\b/.test(t);
  const resistance=/\b(?:insisto|ja pedi|ja perguntei|nao quero esperar|nao vou esperar|nao quero o encaminhamento|nao quero preencher|nao vou preencher|preciso agora|quero agora|me passa agora|me mande agora|mesmo assim|quero o endereco agora|preciso do endereco agora)\b/.test(t);
  const info=!existing && !other && !negated && (
    /\b(?:onde|qual|quais|como chegar|me informa|me informe|me passa|gostaria de saber)\b[\s\S]{0,70}\b(?:clinicas?|local|locais|enderecos?|unidades?|atendem|horarios?|horas?|funcionamento|fica|ficam)\b/.test(t) ||
    /\b(?:onde (?:e|sao|ocorre|ocorrem) (?:o |os )?atendimentos?|locais? de atendimento|horarios? de atendimento|horarios? da (?:clinica|medicina do trabalho)|horario de funcionamento|que horas (?:abre|fecha|funciona)|(?:abre|atende) (?:a |as )?que horas|(?:quais|que) (?:cidades|municipios|bairros)|em (?:quais|que) (?:cidades|municipios|bairros)|endereco da clinica|enderecos das clinicas|que horas (?:atende|atendem|abre|fecha))\b/.test(t) ||
    /^(?:local|locais|endereco|enderecos|horario|horarios)(?: de atendimento)?[?!.\s]*$/.test(t)
  );
  return {aso,info,address,human,resistance};
}
function serviceReply(message,replies=DEFAULT_SYSTEM_REPLIES) {
  const intent=serviceIntent(message);
  if(intent.human) return replies.handoffReply;
  if(intent.address) return (intent.aso?replies.asoForm+'\n\n':'')+replies.addressReply;
  if(intent.aso && intent.info) return replies.asoForm+'\n\n'+replies.serviceInfo;
  if(intent.aso) return replies.asoForm;
  if(intent.info) return replies.serviceInfo;
  return null;
}

// Preliminary, deterministic categories. Not a clinical assessment or an automatic reply.
// Unknown, ambiguous, non-text and health-related requests go to human review.
function classifyTestMessage(message) {
  if (message?.type !== 'text' || typeof message.text?.body !== 'string') return 'central_relacionamento';
  const t = message.text.body.slice(0,4000).normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if (/\b(urgente|emergencia|acidente|dor|sintomas?|diagnostico|medicamento|inapto|resultado clinico)\b/.test(t)) return 'central_relacionamento';
  const intent=serviceIntent(message);
  if(intent.aso || intent.info || intent.address || intent.human || intent.resistance) return 'agendamento';
  const rules = [
    ['agendamento', /\b(agend\w*|remarc\w*|marcar|horario|vaga|consulta|admissiona(?:l|is)|demissiona(?:l|is)|periodic[oa]s?|retorno ao trabalho|mudanca (?:de|do) risco)\b/],
    ['documentos', /\b(aso|documentos?|certificados?|laudos?|segunda via)\b/],
    ['area_tecnica', /\b(pgr|pcmso|ltcat|ppra|esocial|e-social|sst|treinamentos?|normas? regulamentadoras?|nr[- ]?\d{1,2})\b/],
    ['financeiro', /\b(boleto|pix|pagamento|fatura|nota fiscal|cobranca|vencimento|comprovante)\b/],
    ['comercial', /\b(orcamento|cotacao|proposta|contrato|plano|preco|valor|contratacao)\b/],
  ];
  const matches=rules.filter(([,pattern])=>pattern.test(t));
  if (matches.length===1) return matches[0][0];
  return 'central_relacionamento';
}

// Strict synthetic test format; never store arbitrary free text or a sender identifier.
function parseTestAppointment(message) {
  if (message?.type !== 'text' || typeof message.text?.body !== 'string' || typeof message.id !== 'string' || !/^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(message.id)) return null;
  const match = /^AGENDAMENTO TESTE \| Empresa Exemplo \| (ADMISSIONAL|DEMISSIONAL|PERIODICO|RETORNO_AO_TRABALHO|MUDANCA_DE_RISCO|OUTRO) \| ([1-9]\d{0,2}|1000) \| (\d{2})\/(\d{2})\/(\d{4})$/.exec(message.text.body.trim());
  if (!match) return null;
  const date = `${match[5]}-${match[4]}-${match[3]}`;
  const parsed = new Date(date+'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10)!==date) return null;
  return {messageId:message.id,company:'Empresa Exemplo',examType:match[1].toLowerCase(),employeeCount:Number(match[2]),preferredDate:date};
}

// Natural-language test intake. Only the fictitious company is accepted.
// Never persist the original message, sender, inferred names or medical details.
const missingLabels = {company:'empresa de teste (Empresa Exemplo)',examType:'tipo de exame',employeeCount:'quantidade de funcionários',preferredDate:'data desejada'};
const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const numberWords = {um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10};
function localDay(timestamp) {
  // Meta sends Unix seconds; use the message date, not the delivery/retry date.
  if (typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp)) return null;
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(Number(timestamp)*1000));
  const part = name => parts.find(p=>p.type===name)?.value;
  return new Date(part('year')+'-'+part('month')+'-'+part('day')+'T00:00:00Z');
}
function validDate(year,month,day) {
  const value = String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  const d=new Date(value+'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===value ? value : null;
}
function preferredDate(text,timestamp) {
  const base=localDay(timestamp);
  const candidates = [];
  // Require an explicit year on numeric dates to avoid guessing.
  for (const match of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) candidates.push(validDate(match[3],match[2],match[1]));
  for (const match of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) candidates.push(validDate(match[1],match[2],match[3]));
  const relative=[...text.matchAll(/\b(hoje|amanha|segunda(?:-feira| feira)?|terca(?:-feira| feira)?|quarta(?:-feira| feira)?|quinta(?:-feira| feira)?|sexta(?:-feira| feira)?|sabado|domingo)\b/g)];
  for (const match of relative) {
    if (!base) {candidates.push(null);continue;}
    const value=match[1].split(/[- ]/)[0];
    const days={domingo:0,segunda:1,terca:2,quarta:3,quinta:4,sexta:5,sabado:6};
    const offset=value==='hoje'?0:value==='amanha'?1:(days[value]-base.getUTCDay()+7)%7 || 7;
    const date=new Date(base);date.setUTCDate(date.getUTCDate()+offset);
    candidates.push(date.toISOString().slice(0,10));
  }
  const unique=[...new Set(candidates)];
  if (unique.length!==1 || !unique[0] || (base && unique[0]<base.toISOString().slice(0,10))) return null;
  return unique[0];
}
function analyzeNaturalAppointment(message,category) {
  if (category!=='agendamento' || message?.type!=='text' || typeof message.text?.body!=='string') return null;
  const t=normalize(message.text.body.trim());
  if (!t || t.length>4000 || t.startsWith('agendamento teste |') ||
      !/\b(agend\w*|marcar|solicit\w*|preciso|gostaria|quero)\b/.test(t) ||
      /\b(cancel\w*|remarc\w*|desmarc\w*|nao|sem|talvez|adiar|duvida|sobre|confirmar)\b/.test(t)) return null;
  const examPatterns=[
    ['admissional',/\badmissiona(?:l|is)\b/],['demissional',/\bdemissiona(?:l|is)\b/],
    ['periodico',/\bperiodic[oa]s?\b/],['retorno_ao_trabalho',/\bretorno ao trabalho\b/],
    ['mudanca_de_risco',/\bmudanca (?:de|do) risco\b/]
  ];
  const exams=examPatterns.filter(([,p])=>p.test(t));
  const quantities=[...t.matchAll(/\b(\d{1,4}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(?:exames?|funcionari[oa]s?|colaborador(?:es|as)?|pessoas?)\b/g)].map(m=>numberWords[m[1]]??Number(m[1]));
  const uniqueCounts=[...new Set(quantities)];
  const company=/\bempresa exemplo\b/.test(t)?'Empresa Exemplo':null;
  const examType=exams.length===1?exams[0][0]:null;
  const employeeCount=uniqueCounts.length===1 && uniqueCounts[0]>=1 && uniqueCounts[0]<=1000?uniqueCounts[0]:null;
  const date=preferredDate(t,message.timestamp);
  const input={company,examType,employeeCount,preferredDate:date};
  const missing=Object.keys(input).filter(k=>input[k]===null);
  const validId=typeof message.id==='string' && /^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(message.id);
  return {missing,appointment:missing.length===0 && validId?{messageId:message.id,...input}:null,
    draftReply:missing.length?'Para encaminhar seu agendamento de teste, informe: '+missing.map(k=>missingLabels[k]).join(', ')+'. Por favor, reenvie o pedido completo com esses dados.':'Recebemos sua solicitação de agendamento de teste. A equipe irá analisar a disponibilidade.'};
}


const SECTORS=['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento'];
const DEFAULT_SYSTEM_SECTORS=Object.freeze({asoForm:'agendamento',serviceInfo:'agendamento',addressReply:'agendamento',handoffReply:'central_relacionamento'});
function systemSector(knowledge,key){return knowledge.systemSectors?.[key]??DEFAULT_SYSTEM_SECTORS[key];}
// Explicit named sectors only; ambiguous, negated, or sensitive requests retain the configured handoff default.
function explicitHumanSector(message){
  if(!safeForKnowledge(message))return null;
  const t=normalize(message.text.body);
  if(/\b(?:nao|nunca|nem|sem|exceto)\b/.test(t))return null;
  const names=[
    ['agendamento',/\b(?:agendamento|agendamentos)\b/],
    ['documentos',/\b(?:documentacao|documentos)\b/],
    ['comercial',/\bcomercial\b/],
    ['financeiro',/\bfinanceiro\b/],
    ['area_tecnica',/\b(?:area tecnica|setor tecnico)\b/],
    ['central_relacionamento',/\b(?:central de relacionamento|relacionamento)\b/],
  ];
  const matches=names.filter(([,pattern])=>pattern.test(t));
  return matches.length===1?matches[0][0]:null;
}
function humanHandoffSector(message,knowledge){return explicitHumanSector(message)??systemSector(knowledge,'handoffReply');}
const DEFAULT_SYSTEM_REPLIES=Object.freeze({asoForm:ASO_FORM,serviceInfo:SERVICE_INFO,addressReply:ADDRESS_REPLY,handoffReply:HANDOFF_REPLY});
const DEFAULT_CONTEXT='Atendimento cordial, objetivo e profissional. Não inventar informações, não confirmar horários sem validação e encaminhar situações ambíguas para atendimento humano.';
const sectorDefaults={
  agendamento:'ASOs, exames ocupacionais, formulário de encaminhamento, locais e horários. Endereço completo apenas no encaminhamento.',
  documentos:'Solicitações de ASOs já emitidos, certificados, laudos e segunda via. Não divulgar documentos sem validação humana.',
  comercial:'Propostas, orçamento e contratação de serviços.',
  financeiro:'Boletos, pagamentos, cobranças e notas fiscais.',
  area_tecnica:'PGR, PCMSO, LTCAT, eSocial, SST e treinamentos.',
  central_relacionamento:'Triagem, dúvidas sem categoria definida e atendimento humano.'
};
const officeDayKeys=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export function defaultOfficeHours(){
 return {enabled:true,days:Object.fromEntries(officeDayKeys.map(day=>[day,day==='Sat'||day==='Sun'?null:{open:'08:00',close:day==='Fri'?'16:00':'17:00'}])),notice:'Olá! No momento estamos fora do horário de atendimento do Grupo Florêncio. Nosso expediente é de segunda a quinta-feira, das 8h às 17h, e às sextas-feiras, das 8h às 16h (horário de Brasília). Você pode entrar em contato novamente durante esse período.',handoff:'Recebemos sua solicitação de atendimento humano. Nosso expediente é de segunda a quinta-feira, das 8h às 17h, e às sextas-feiras, das 8h às 16h (horário de Brasília). Sua solicitação ficou na fila para a equipe.'};
}
export function isBusinessHours(office,now=Date.now()){
 if(!office.enabled)return true;
 const date=new Date(now);if(!Number.isFinite(date.getTime()))return false;
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
 const weekday=parts.find(p=>p.type==='weekday')?.value,time=parts.find(p=>p.type==='hour')?.value+':'+parts.find(p=>p.type==='minute')?.value,day=office.days[weekday];
 return !!day&&time>=day.open&&time<day.close;
}
function validateOfficeHours(value){
 if(value===undefined)return defaultOfficeHours();
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||typeof value.enabled!=='boolean'||!value.days||typeof value.days!=='object'||Array.isArray(value.days)||Object.keys(value.days).length!==7||!plain(value.notice,1900,true)||!plain(value.handoff,1900,true))throw Error('INVALID_KNOWLEDGE');
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 const days={};
 for(const day of officeDayKeys){const v=value.days[day];if(v===null){days[day]=null;continue;}if(!v||typeof v!=='object'||Object.keys(v).length!==2||typeof v.open!=='string'||typeof v.close!=='string'||!time.test(v.open)||!time.test(v.close)||v.open>=v.close)throw Error('INVALID_KNOWLEDGE');days[day]={open:v.open,close:v.close};}
 return {enabled:value.enabled,days,notice:value.notice.trim(),handoff:value.handoff.trim()};
}
function defaultKnowledge() {
  return {schemaVersion:1,context:DEFAULT_CONTEXT,officeHours:defaultOfficeHours(),systemReplies:{...DEFAULT_SYSTEM_REPLIES},
    sectors:Object.fromEntries(SECTORS.map(id=>[id,{context:sectorDefaults[id],entries:[]}]))};
}
const plain=(v,max,required=false)=>typeof v==='string' && v.length<=max && (!required||v.trim().length>0);
function validateKnowledge(value) {
  if(!value||typeof value!=='object'||Array.isArray(value)||value.schemaVersion!==1||
    !plain(value.context,8000)||!value.systemReplies||!value.sectors) throw Error('INVALID_KNOWLEDGE');
  if(Object.keys(value).some(k=>!['schemaVersion','context','systemReplies','sectors','systemKeywords','systemSectors','officeHours'].includes(k))) throw Error('INVALID_KNOWLEDGE');
  if(Object.keys(value.systemReplies).length!==4||Object.keys(value.sectors).length!==SECTORS.length)throw Error('INVALID_KNOWLEDGE');
  const systemReplies={};
  for(const key of Object.keys(DEFAULT_SYSTEM_REPLIES)){
    if(!plain(value.systemReplies[key],1900,true))throw Error('INVALID_KNOWLEDGE');
    systemReplies[key]=value.systemReplies[key].trim();
  }
  const validTerms=(terms,max=20)=>Array.isArray(terms)&&terms.length<=max&&terms.every(k=>plain(k,100,true)&&normalize(k).replace(/[^a-z0-9]/g,'').length>=3);
  const systemKeywords={};
  if(value.systemKeywords!==undefined){
    if(!value.systemKeywords||typeof value.systemKeywords!=='object'||Array.isArray(value.systemKeywords)||Object.keys(value.systemKeywords).some(k=>!Object.hasOwn(DEFAULT_SYSTEM_REPLIES,k)))throw Error('INVALID_KNOWLEDGE');
    for(const key of Object.keys(DEFAULT_SYSTEM_REPLIES)){
      const terms=value.systemKeywords[key]??[];
      if(!validTerms(terms))throw Error('INVALID_KNOWLEDGE');
      systemKeywords[key]=[...new Set(terms.map(k=>k.trim()))];
    }
  }
  const systemSectors={};
  if(value.systemSectors!==undefined){
    if(!value.systemSectors||typeof value.systemSectors!=='object'||Array.isArray(value.systemSectors)||Object.keys(value.systemSectors).some(k=>!Object.hasOwn(DEFAULT_SYSTEM_SECTORS,k)))throw Error('INVALID_KNOWLEDGE');
    for(const key of Object.keys(DEFAULT_SYSTEM_SECTORS)){
      const sector=Object.hasOwn(value.systemSectors,key)?value.systemSectors[key]:DEFAULT_SYSTEM_SECTORS[key];
      if(!SECTORS.includes(sector))throw Error('INVALID_KNOWLEDGE');
      systemSectors[key]=sector;
    }
  }
  const sectors={};const ids=new Set();
  for(const sector of SECTORS){
    const input=value.sectors[sector];
    if(!input||!plain(input.context,8000)||!Array.isArray(input.entries)||input.entries.length>30)throw Error('INVALID_KNOWLEDGE');
    const entries=input.entries.map(entry=>{
      if(!entry||!plain(entry.id,80,true)||!/^[a-zA-Z0-9_-]+$/.test(entry.id)||ids.has(entry.id)||
        !plain(entry.title,120,true)||!Array.isArray(entry.keywords)||entry.keywords.length<1||entry.keywords.length>20||
        !entry.keywords.every(k=>plain(k,100,true)&&normalize(k).replace(/[^a-z0-9]/g,'').length>=3)||
        (entry.synonyms!==undefined&&!validTerms(entry.synonyms))||!plain(entry.response,1900,true)||typeof entry.enabled!=='boolean')throw Error('INVALID_KNOWLEDGE');
      ids.add(entry.id);return {id:entry.id,title:entry.title.trim(),keywords:entry.keywords.map(k=>k.trim()),...(entry.synonyms!==undefined?{synonyms:[...new Set(entry.synonyms.map(k=>k.trim()))]}:{}),response:entry.response.trim(),enabled:entry.enabled};
    });
    sectors[sector]={context:input.context.trim(),entries};
  }
  const clean={schemaVersion:1,context:value.context.trim(),officeHours:validateOfficeHours(value.officeHours),systemReplies,sectors,...(value.systemKeywords!==undefined?{systemKeywords}:{}),...(value.systemSectors!==undefined?{systemSectors}:{})};
  if(JSON.stringify(clean).length>180000)throw Error('INVALID_KNOWLEDGE');
  return clean;
}
function safeForKnowledge(message) {
  if(message?.type!=='text'||typeof message.text?.body!=='string')return false;
  const t=normalize(message.text.body.trim());
  return !!t&&t.length<=4000&&!t.startsWith('agendamento teste |')&&
    !(/\bcpf\s*:/i.test(t)&&/\brg\s*:/i.test(t))&&
    !/\b(urgente|emergencia|acidente|dor|sintomas?|diagnostico|medicamento|inapto|resultado clinico|resultado de exame)\b/.test(t);
}
const words=t=>' '+normalize(t).replace(/[^a-z0-9]+/g,' ').trim()+' ';
function selectKnowledgeReply(message,knowledge,defaultBody=null) {
  const category=classifyTestMessage(message);
  const intent=serviceIntent(message);
  if(!safeForKnowledge(message))return {sector:category,body:null,source:'human_review',intent};
  const system=serviceReply(message,knowledge.systemReplies);
  if(system){const key=intent.human?'handoffReply':intent.address?'addressReply':intent.aso?'asoForm':'serviceInfo';return {sector:intent.human?humanHandoffSector(message,knowledge):systemSector(knowledge,key),body:system,source:intent.human?'handoff':intent.address?'address':intent.aso?'aso_form':'service_info',intent};}
  if(intent.resistance)return {sector:systemSector(knowledge,'addressReply'),body:null,source:'handoff_check',intent};
  const haystack=words(message.text.body);
  // Do not activate rules from a negated, quoted or existing-document request by guessing.
  const normalized=normalize(message.text.body);
  if(/\b(?:nao|nunca|nem|sem|cancel\w*|remarc\w*|desmarc\w*)\b/.test(normalized))return {sector:category,body:null,source:'human_review',intent};
  const matches=[];
  const termMatch=(term)=>haystack.includes(words(term));
  const scores=(terms)=>terms.filter(termMatch).map(k=>words(k).trim().split(' ').length);
  // Additional administrator-approved phrases for standard actions; guarded above.
  for(const [key,terms] of Object.entries(knowledge.systemKeywords??{})){
    const hits=scores(terms);
    // Protected actions retain their semantics. Address and human aliases must update state.
    if(hits.length)matches.push({sector:systemSector(knowledge,key),entry:{id:key,title:key,response:knowledge.systemReplies[key]},score:Math.max(...hits),system:key});
  }
  for(const sector of SECTORS)for(const entry of knowledge.sectors[sector].entries) {
    if(!entry.enabled)continue;
    const hits=scores([...entry.keywords,...(entry.synonyms??[])]);
    if(hits.length)matches.push({sector,entry,score:Math.max(...hits)});
  }
  matches.sort((a,b)=>b.score-a.score);
  if(matches.length) {
    const best=matches[0];
    // Any contradictory matched response is ambiguous, even if one phrase is longer.
    if(matches.some(m=>m.entry.response!==best.entry.response||m.system!==best.system||m.sector!==best.sector))return {sector:'central_relacionamento',body:null,source:'ambiguous',intent};
    const system=best.system;
    if(system){
      const aliasIntent={...intent,human:system==='handoffReply',address:system==='addressReply',aso:system==='asoForm',info:system==='serviceInfo'};
      return {sector:system==='handoffReply'?humanHandoffSector(message,knowledge):best.sector,body:best.entry.response,source:system==='handoffReply'?'handoff':system==='addressReply'?'address':system==='asoForm'?'aso_form':'service_info',intent:aliasIntent};
    }
    return {sector:best.sector,body:best.entry.response,source:'knowledge',entryId:best.entry.id,title:best.entry.title,intent};
  }
  return {sector:category,body:defaultBody,source:defaultBody?'appointment_fallback':'human_review',intent};
}
function simulateKnowledge(text,knowledge,state='new') {
  if(typeof text!=='string'||!text.trim()||text.length>4000||!['new','address_answered','human_active'].includes(state))throw Error('INVALID_SIMULATION');
  const message={id:'wamid.simulation',type:'text',timestamp:String(Math.floor(Date.now()/1000)),text:{body:text}};
  const intent=serviceIntent(message),category=classifyTestMessage(message);
  const strict=parseTestAppointment(message);
  const intake=safeForKnowledge(message)&&!intent.human&&!intent.address&&!intent.resistance&&!(intent.info&&!intent.aso)?analyzeNaturalAppointment(message,category):null;
  const fallback=strict?'Recebemos sua solicitação de agendamento de teste. A equipe irá analisar a disponibilidade.':(intake?.appointment||intake?.missing.length)?intake.draftReply:null;
  const selected=strict?{sector:category,body:fallback,source:'appointment_fallback',intent}:selectKnowledgeReply(message,knowledge,fallback);
  if(state==='human_active')return {...selected,body:null,source:'human_active',nextState:'human_active'};
  const effective=selected.intent;
  if(effective.human||(effective.address&&(state==='address_answered'||effective.resistance))||(effective.resistance&&state==='address_answered'))
    return {...selected,body:knowledge.systemReplies.handoffReply,source:'handoff',nextState:'human_active'};
  if(!selected.body&&safeForKnowledge(message))return {...selected,sector:systemSector(knowledge,'handoffReply'),body:knowledge.systemReplies.handoffReply,source:selected.source==='ambiguous'?'ambiguous':'human_review',nextState:'human_active'};
  return {...selected,nextState:effective.address?'address_answered':state};
}
export {ASO_FORM,SERVICE_INFO,ADDRESS_REPLY,HANDOFF_REPLY,SECTORS,DEFAULT_SYSTEM_REPLIES,DEFAULT_SYSTEM_SECTORS,systemSector,humanHandoffSector,normalize,serviceIntent,serviceReply,classifyTestMessage,parseTestAppointment,analyzeNaturalAppointment,defaultKnowledge,validateKnowledge,safeForKnowledge,selectKnowledgeReply,simulateKnowledge};

/** Test roster only. IDs are fictitious slots, not CRM users or permissions. */
export function defaultTestRoster(){
  return Object.fromEntries(SECTORS.map(sector=>[sector,['Teste 01','Teste 02']]));
}
export function validateTestRoster(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==SECTORS.length) throw Error('ROSTER_INVALID');
  const result={};
  for(const sector of SECTORS){
    const names=value[sector];
    if(!Array.isArray(names)||names.length>8||names.some(name=>typeof name!=='string'||!/^Teste [0-9]{2}$/.test(name))||new Set(names).size!==names.length)throw Error('ROSTER_INVALID');
    result[sector]=[...names];
  }
  return result;
}
export function chooseTestAttendant(roster,sector,previous){
  const names=validateTestRoster(roster)[sector]??[];
  if(!names.length)return null;
  return names[(names.indexOf(previous)+1)%names.length];
}
export async function readTestRoster(project,token,request=fetch){
  const url='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-team/roster';
  const response=await request(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(response.status===404)return {roster:defaultTestRoster(),revision:0,updateTime:null};
  if(!response.ok)throw Error('ROSTER_UNAVAILABLE');
  const doc=await response.json(),fields=doc.fields,revision=Number(fields?.revision?.integerValue);
  if(fields?.environment?.stringValue!=='test'||typeof doc.updateTime!=='string'||!Number.isSafeInteger(revision)||revision<1)throw Error('ROSTER_UNAVAILABLE');
  return {roster:validateTestRoster(JSON.parse(fields.rosterJson.stringValue)),revision,updateTime:doc.updateTime};
}

/** Membership only controls access to the isolated WhatsApp test queue. */
export const TEAM_AVAILABILITIES=['available','busy','unavailable'];
export function validateTestMembers(value){
  if(!Array.isArray(value)||value.length>48)throw Error('MEMBERS_INVALID');
  const ids=new Set(),slots=new Set();
  return value.map(row=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(k=>!['uid','label','sectors','availability'].includes(k))||typeof row.uid!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(row.uid)||ids.has(row.uid)||typeof row.label!=='string'||!/^Teste [0-9]{2}$/.test(row.label)||!Array.isArray(row.sectors)||row.sectors.length<1||row.sectors.length>SECTORS.length||row.sectors.some(s=>!SECTORS.includes(s))||new Set(row.sectors).size!==row.sectors.length||!TEAM_AVAILABILITIES.includes(row.availability))throw Error('MEMBERS_INVALID');
    ids.add(row.uid);
    // The same slot cannot represent two users within the same sector.
    for(const sector of row.sectors){const key=sector+':'+row.label;if(slots.has(key))throw Error('MEMBERS_INVALID');slots.add(key);}
    return {uid:row.uid,label:row.label,sectors:[...row.sectors],availability:row.availability};
  });
}
export function memberMayAccess(item,member){
  return !!item&&!!member&&item.assigneeUid===member.uid&&member.sectors.includes(item.sector);
}
export function chooseAvailableMember(members,sector,previous){
  const ordered=validateTestMembers(members).filter(m=>m.sectors.includes(sector));
  if(!ordered.length)return null;
  const start=(ordered.findIndex(m=>m.label===previous)+1)%ordered.length;
  for(let i=0;i<ordered.length;i++){const candidate=ordered[(start+i)%ordered.length];if(candidate.availability==='available')return candidate;}
  return null;
}
export async function readTestMembers(project,token,request=fetch){
  const url='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-team/members';
  const response=await request(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(response.status===404)return {members:[],revision:0,updateTime:null};
  if(!response.ok)throw Error('MEMBERS_UNAVAILABLE');
  const doc=await response.json(),fields=doc.fields,revision=Number(fields?.revision?.integerValue);
  if(fields?.environment?.stringValue!=='test'||typeof doc.updateTime!=='string'||!Number.isSafeInteger(revision)||revision<1)throw Error('MEMBERS_UNAVAILABLE');
  return {members:validateTestMembers(JSON.parse(fields.membersJson.stringValue)),revision,updateTime:doc.updateTime};
}

/** Derive notice from the server-authorized queue, not a global list. */
export function pendingTeamNotice(items,previousKeys){
  const keys=new Set(items.filter(item=>item.status==='pendente').map(item=>item.id+':'+item.createdAt));
  return {keys,count:keys.size,hasNew:[...keys].some(key=>!previousKeys.has(key))};
}

