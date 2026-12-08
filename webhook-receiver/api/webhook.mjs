// Standalone receiver for the CRM's TEST WhatsApp assets.
// Deploy only this directory as a separate public service, never the CRM.
// Configuration is server-only. No message bodies, contacts or secrets are retained.
import { createHmac, createSign, timingSafeEqual } from 'node:crypto';
import {ASO_FORM,SERVICE_INFO,ADDRESS_REPLY,HANDOFF_REPLY,serviceIntent,serviceReply,classifyTestMessage,parseTestAppointment,analyzeNaturalAppointment,defaultKnowledge,validateKnowledge,safeForKnowledge,selectKnowledgeReply,systemSector,humanHandoffSector,defaultOfficeHours,isBusinessHours as configuredBusinessHours,SECTORS,readTestRoster,chooseTestAttendant,readTestMembers,chooseAvailableMember} from '../lib/training.mjs';

import {inboundPreview,recordInbox,conversationId} from '../lib/inbox.mjs';
import {readModuleControl} from '../lib/module-control.mjs';

const project = 'studio-4254367347-1a796';
const account = 'crm-whatsapp@studio-4254367347-1a796.iam.gserviceaccount.com';
const testWaba = '1177893114843156';
const testPhone = '1432881259912328';
const headers = {'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-type':'text/plain; charset=utf-8'};
const reply = (status, body) => new Response(body,{status,headers});
const equal = (a,b) => a.length === b.length && timingSafeEqual(a,b);

async function boundedBody(request) {
  if (!request.body) throw new Error('empty');
  const reader = request.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > 256 * 1024) { await reader.cancel(); throw new Error('large'); }
      chunks.push(Buffer.from(item.value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks,size);
}

// Approved Florêncio Ambiental service information. No submitted form text is stored here.
// Outbound is opt-in, test account only, explicit verified recipient only.
// A marker is claimed before the API call; ambiguous transport errors are not retried.
// Accept display formatting but never accept additional digits or multiple destinations.
function normalizeTestRecipient(value) {
  if(typeof value!=='string') return null;
  const trimmed=value.trim();
  if(!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const digits=trimmed.replace(/\D/g,'');
  return /^\d{10,15}$/.test(digits)?digits:null;
}
function replyConfigs() {
  const token=process.env.WHATSAPP_TEST_ACCESS_TOKEN?.trim();
  const recipient=normalizeTestRecipient(process.env.WHATSAPP_TEST_RECIPIENT_DIGITS);
  const version=process.env.WHATSAPP_TEST_GRAPH_VERSION;
  if (process.env.WHATSAPP_TEST_REPLY_ENABLED!=='true' || !token ||
      !recipient || !/^v\d{1,2}\.\d+$/.test(version??'')) return [];
  // Additional recipients must be explicitly authorized in the test Meta account.
  const raw=process.env.WHATSAPP_TEST_ADDITIONAL_RECIPIENTS?.trim()??'';
  const extras=raw?raw.split(',').map(value=>value.trim()):[];
  if(extras.length>4||extras.some(value=>!/^\d{10,15}$/.test(value)))return [];
  return [...new Set([recipient,...extras])].map(recipient=>({token,recipient,version}));
}
function replyConfig(){return replyConfigs()[0]??null;}
function replyConfigForRecipient(recipient){
  return typeof recipient==='string'?replyConfigs().find(config=>config.recipient===recipient)??null:null;
}
function replyConfigForConversation(id,secret){
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)||!secret)return null;
  return replyConfigs().find(config=>conversationId(secret,config.recipient)===id)??null;
}
function logReplyEligibility(message,body,config) {
  if(message?.type!=='text') return;
  const rawRecipient=process.env.WHATSAPP_TEST_RECIPIENT_DIGITS??'';
  const recipient=config?.recipient??normalizeTestRecipient(rawRecipient)??'';
  const sender=typeof message.from==='string'?message.from:'';
  const epoch=typeof message.timestamp==='string' && /^\d{10}$/.test(message.timestamp)?Number(message.timestamp)*1000:NaN;
  const elapsed=Date.now()-epoch;
  const brazilCanonical=value=>/^55\d{2}9\d{8}$/.test(value)?value.slice(0,4)+value.slice(5):value;
  console.info('[WhatsApp test] reply eligibility '+JSON.stringify({
    enabled:process.env.WHATSAPP_TEST_REPLY_ENABLED==='true',configured:!!config,tokenPresent:!!process.env.WHATSAPP_TEST_ACCESS_TOKEN,
    recipientFormat:!!recipient,recipientRawDigits:/^\d{10,15}$/.test(rawRecipient),versionFormat:/^v\d{1,2}\.\d+$/.test(process.env.WHATSAPP_TEST_GRAPH_VERSION??''),
    senderExact:!!recipient && sender===recipient,
    senderBrazilEquivalent:!!recipient && !!sender && brazilCanonical(sender)===brazilCanonical(recipient),
    timestampWithinWindow:Number.isFinite(elapsed) && elapsed>=0 && elapsed<24*60*60*1000,
    idValid:typeof message.id==='string' && /^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(message.id),
    hasReply:typeof body==='string' && !!body
  }));
}
function replyCandidate(message,body,config,now=Date.now()) {
  logReplyEligibility(message,body,config);
  if (!config || typeof body!=='string' || !body || message?.type!=='text' ||
      typeof message.id!=='string' || !/^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(message.id) ||
      message.from!==config.recipient || typeof message.timestamp!=='string' ||
      !/^\d{10}$/.test(message.timestamp)) return null;
  const elapsed=now-Number(message.timestamp)*1000;
  if (elapsed<0 || elapsed>=24*60*60*1000) return null;
  return {id:message.id,body};
}
// Per-test-recipient coordination state, not conversation history.
// The document key is an HMAC; never persist a phone, text, or message identifier.
async function routeTestReply(candidate,config,accessToken,secret,systemReplies,office=defaultOfficeHours()) {
  const outside=candidate.outsideOffice===true;
  if(outside&&!candidate.confirmation)candidate={...candidate,body:office.notice,confirmable:false,intent:{human:!!candidate.intent?.human}};
  const intent=candidate.intent??{};
  const key=conversationId(secret,config.recipient);
  const event=createHmac('sha256',secret).update('human-handoff-event:').update(candidate.id).digest('hex');
  const collection='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-human-handoffs';
  const docUrl=collection+'/'+key;
  const auth={authorization:'Bearer '+accessToken,'content-type':'application/json'};
  for(let attempt=0;attempt<3;attempt++){
    const response=await fetch(docUrl,{headers:auth,redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok && response.status!==404) throw new Error('handoff_read_failed');
    const doc=response.ok?await response.json():null;
    const f=doc?.fields??{};
    const status=f.status?.stringValue;
    if(doc && (f.environment?.stringValue!=='test' || !['endereco_informado','bot_awaiting','bot_confirmed','pendente','em_atendimento','resolvido'].includes(status) || typeof doc.updateTime!=='string')) throw new Error('handoff_invalid');
    if(status==='pendente'||status==='em_atendimento'){
      return status==='pendente' && f.lastEventDigest?.stringValue===event?(outside?office.handoff:systemReplies.handoffReply):null;
    }
    if(candidate.confirmation){
      if(status!=='bot_awaiting'||!/^([a-f0-9]{64})$/.test(f.botReplyDigest?.stringValue??''))return null;
      const started=Date.parse(f.createdAt?.timestampValue??'');
      if(!Number.isFinite(started)||Date.now()-started>=86400000||candidate.receivedAt<started-1000)return null;
      const digest=f.botReplyDigest.stringValue;
      const base='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/';
      const accepted=await fetch(base+'whatsapp-test-reply-attempts/'+digest,{headers:auth,redirect:'error',signal:AbortSignal.timeout(8000)});
      if(!accepted.ok)return null;
      const replyFields=(await accepted.json()).fields??{};
      if(replyFields.environment?.stringValue!=='test'||replyFields.state?.stringValue!=='accepted')return null;
      const now=new Date().toISOString();
      const prefix='projects/'+project+'/databases/crm-whatsapp/documents/';
      const writes=[{update:{name:prefix+'whatsapp-test-human-handoffs/'+key,fields:{status:{stringValue:'bot_confirmed'},updatedAt:{timestampValue:now}}},updateMask:{fieldPaths:['status','updatedAt']},currentDocument:{updateTime:doc.updateTime}},{update:{name:prefix+'whatsapp-test-service-metrics/bot-'+digest,fields:{environment:{stringValue:'test'},version:{integerValue:'1'},resolutionMode:{stringValue:'bot'},finalSector:f.sector,createdAt:{timestampValue:f.createdAt.timestampValue},closedAt:{timestampValue:now}}},currentDocument:{exists:false}}];
      const saved=await fetch(base.slice(0,-1)+':commit',{method:'POST',headers:auth,body:JSON.stringify({writes}),redirect:'error',signal:AbortSignal.timeout(8000)});
      if([409,412].includes(saved.status))continue;
      if(!saved.ok)throw Error('bot_resolution_failed');
      console.info('[WhatsApp test] customer confirmed bot resolution');
      return outside?office.notice:'Obrigado pela confirmação!';
    }
    if(candidate.confirmable){const digest=createHmac('sha256',secret).update('reply:').update(candidate.id).digest('hex');const prior=await fetch(collection.replace('whatsapp-test-human-handoffs','whatsapp-test-reply-attempts')+'/'+digest,{headers:auth,redirect:'error',signal:AbortSignal.timeout(8000)});if(prior.ok)return null;if(prior.status!==404)throw Error('reply_marker_read_failed');}
    const last=Date.parse(f.lastAddressAt?.timestampValue??'');
    const withinAddressWindow=status==='endereco_informado' && Number.isFinite(last) && Date.now()-last<24*60*60*1000;
    const repeated=withinAddressWindow && f.lastEventDigest?.stringValue!==event;
    const escalate=intent.human || intent.review || (intent.address && (repeated || intent.resistance)) || (intent.resistance && withinAddressWindow);
    if(!escalate && !intent.address && !candidate.confirmable){if(status==='bot_awaiting'){const u=new URL(docUrl);u.searchParams.set('currentDocument.updateTime',doc.updateTime);u.searchParams.append('updateMask.fieldPaths','status');const r=await fetch(u,{method:'PATCH',headers:auth,body:JSON.stringify({fields:{status:{stringValue:'bot_confirmed'}}}),redirect:'error',signal:AbortSignal.timeout(8000)});if([409,412].includes(r.status))continue;if(!r.ok)throw Error('bot_pending_clear_failed');}return candidate.body;}
    if(!escalate && withinAddressWindow && f.lastEventDigest?.stringValue===event) return candidate.body;
    const now=new Date().toISOString();
    const sector=(intent.resistance&&!intent.address&&!intent.human&&!intent.review&&withinAddressWindow&&SECTORS.includes(f.sector?.stringValue))?f.sector.stringValue:candidate.sector;
    // Retain legacy per-conversation cursors for compatibility with old test rosters.
    let sharedRotation=null;
    const cursors={};
    for(const s of SECTORS){const v=f.rotation?.mapValue?.fields?.[s]?.stringValue;if(/^Teste [0-9]{2}$/.test(v??''))cursors[s]=v;}
    let assignee=null,assigneeUid=null;
    if(escalate){
      try{
        const {members,revision}=await readTestMembers(project,accessToken);
        if(revision>0){
          if(!SECTORS.includes(sector))throw Error('invalid_sector');
          const path='whatsapp-test-team-rotation/'+sector;
          const base='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/';
          const response=await fetch(base+path,{headers:auth,redirect:'error',signal:AbortSignal.timeout(8000)});
          if(!response.ok&&response.status!==404)throw Error('rotation_read_failed');
          const previous=response.ok?await response.json():null;
          if(previous&&(previous.fields?.environment?.stringValue!=='test'||typeof previous.updateTime!=='string'))throw Error('rotation_invalid');
          const member=chooseAvailableMember(members,sector,previous?.fields?.lastAssigned?.stringValue);
          if(member){assignee=member.label;assigneeUid=member.uid;sharedRotation={path,previous};}
        }
        else{const {roster}=await readTestRoster(project,accessToken);assignee=chooseTestAttendant(roster,sector,cursors[sector]);}
        if(assignee)cursors[sector]=assignee;
      }catch{console.warn('[WhatsApp test] roster unavailable; manual assignment required');}
    }
    const fields={
      environment:{stringValue:'test'},sector:{stringValue:sector},
      assignee:assignee?{stringValue:assignee}:{nullValue:null},
      assigneeUid:assigneeUid?{stringValue:assigneeUid}:{nullValue:null},
      rotation:{mapValue:{fields:Object.fromEntries(Object.entries(cursors).map(([s,v])=>[s,{stringValue:v}]))}},
      status:{stringValue:escalate?'pendente':candidate.confirmable?'bot_awaiting':'endereco_informado'},
      reason:{stringValue:escalate?(intent.human?'human_requested':intent.review?'unmatched_rule':'address_insistence'):'address_info'},
      botReplyDigest:candidate.confirmable&&!escalate?{stringValue:createHmac('sha256',secret).update('reply:').update(candidate.id).digest('hex')}:{nullValue:null},lastEventDigest:{stringValue:event},lastAddressAt:{timestampValue:now},
      createdAt:{timestampValue:now},updatedAt:{timestampValue:now},
      openingMessageKey:escalate?{stringValue:createHmac('sha256',secret).update('inbox:incoming:').update(candidate.id).digest('hex')}:{nullValue:null},
      metricsVersion:{integerValue:escalate?'1':'0'},initialSector:{stringValue:sector},firstAssumedAt:{nullValue:null},
      transferCount:{integerValue:'0'},transferRoutes:{mapValue:{fields:{}}},assumptions:{mapValue:{fields:{}}}
    };
    const url=new URL(doc?docUrl:collection);
    if(doc) {
      url.searchParams.set('currentDocument.updateTime',doc.updateTime);
      for(const field of Object.keys(fields)) url.searchParams.append('updateMask.fieldPaths',field);
    } else url.searchParams.set('documentId',key);
    let write;
    if(sharedRotation){
      const prefix='projects/'+project+'/databases/crm-whatsapp/documents/';
      const handoff={update:{name:prefix+'whatsapp-test-human-handoffs/'+key,fields},...(doc?{updateMask:{fieldPaths:Object.keys(fields)},currentDocument:{updateTime:doc.updateTime}}:{currentDocument:{exists:false}})};
      const rotationFields={environment:{stringValue:'test'},lastAssigned:{stringValue:assignee},updatedAt:{timestampValue:now}};
      const rotation={update:{name:prefix+sharedRotation.path,fields:rotationFields},...(sharedRotation.previous?{updateMask:{fieldPaths:Object.keys(rotationFields)},currentDocument:{updateTime:sharedRotation.previous.updateTime}}:{currentDocument:{exists:false}})};
      write=await fetch('https://firestore.googleapis.com/v1/'+prefix.slice(0,-1)+':commit',{method:'POST',headers:auth,body:JSON.stringify({writes:[handoff,rotation]}),redirect:'error',signal:AbortSignal.timeout(8000)});
    }else write=await fetch(url,{method:doc?'PATCH':'POST',headers:auth,body:JSON.stringify({fields}),redirect:'error',signal:AbortSignal.timeout(8000)});
    if([409,412].includes(write.status)) continue;
    if(!write.ok) throw new Error('handoff_write_failed');
    if(escalate) console.info('[WhatsApp test] human handoff queued');
    return escalate?(outside?office.handoff:systemReplies.handoffReply):candidate.confirmable?candidate.body+'\n\nConsegui esclarecer sua dúvida? Se sim, responda: Sim, resolveu minha dúvida.':candidate.body;
  }
  throw new Error('handoff_conflict');
}

// Coexistence echoes are outgoing app/linked-device messages, not Cloud API delivery statuses.
function manualEchoCandidate(echo,config,now=Date.now()){
  if(!config || echo?.from!=='15551532839' || echo.to!==config.recipient ||
     typeof echo.id!=='string' || !/^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(echo.id) ||
     typeof echo.timestamp!=='string' || !/^\d{10}$/.test(echo.timestamp) ||
     !['text','image','video','audio','document','sticker','location','contacts','reaction'].includes(echo.type))return null;
  const sentAt=Number(echo.timestamp)*1000;
  if(sentAt>now+60000 || now-sentAt>=24*60*60*1000)return null;
  return {id:echo.id,sentAt};
}
async function pauseFromManualEcho(candidate,config,accessToken,secret,expectedUid=null){
  const key=conversationId(secret,config.recipient);
  const event=createHmac('sha256',secret).update('manual-echo:').update(candidate.id).digest('hex');
  const collection='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-human-handoffs';
  const docUrl=collection+'/'+key;
  const auth={authorization:'Bearer '+accessToken,'content-type':'application/json'};
  for(let attempt=0;attempt<3;attempt++){
    const response=await fetch(docUrl,{headers:auth,redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok&&response.status!==404)throw Error('manual_echo_read_failed');
    const doc=response.ok?await response.json():null;
    const f=doc?.fields??{}, status=f.status?.stringValue;
    if(doc&&(f.environment?.stringValue!=='test'||!['endereco_informado','bot_awaiting','bot_confirmed','pendente','em_atendimento','resolvido'].includes(status)||typeof doc.updateTime!=='string'))throw Error('handoff_invalid');
    if(expectedUid!==null&&(!['pendente','em_atendimento'].includes(status)||f.assigneeUid?.stringValue!==expectedUid))throw Error('manual_echo_forbidden');
    const last=Date.parse(f.lastManualAt?.timestampValue??'');
    const resolvedAt=status==='resolvido'?Date.parse(f.updatedAt?.timestampValue??''):NaN;
    // A retried or delayed echo must not reopen a closed conversation.
    if(f.lastManualDigest?.stringValue===event||(Number.isFinite(last)&&candidate.sentAt<last)||
       (Number.isFinite(resolvedAt)&&candidate.sentAt<=resolvedAt))return false;
    const active=status==='pendente'||status==='em_atendimento';
    const now=new Date().toISOString();
    const sector=(active||status==='endereco_informado')&&SECTORS.includes(f.sector?.stringValue)?f.sector.stringValue:'central_relacionamento';
    const tracked=active&&f.metricsVersion?.integerValue==='1';
    const assumptions={...(f.assumptions?.mapValue?.fields??{})};
    const alias=f.assignee?.stringValue;
    if(tracked&&status==='pendente'&&/^Teste [0-9]{2}$/.test(alias??'')){const previous=Number(assumptions[alias]?.integerValue??0);assumptions[alias]={integerValue:String(Math.min(1000000,previous+1))};}
    const fields={
      environment:{stringValue:'test'},status:{stringValue:'em_atendimento'},
      reason:{stringValue:'manual_reply'},
      sector:{stringValue:sector},
      assignee:active?(f.assignee??{nullValue:null}):{nullValue:null},
      assigneeUid:active?(f.assigneeUid??{nullValue:null}):{nullValue:null},
      lastManualDigest:{stringValue:event},lastManualAt:{timestampValue:new Date(candidate.sentAt).toISOString()},
      createdAt:active?(f.createdAt??{timestampValue:now}):{timestampValue:now},
      updatedAt:{timestampValue:now},
      ...(!active?{openingMessageKey:{nullValue:null},metricsVersion:{integerValue:'1'},initialSector:{stringValue:sector},firstAssumedAt:{timestampValue:now},transferCount:{integerValue:'0'},transferRoutes:{mapValue:{fields:{}}},assumptions:{mapValue:{fields:{}}}}:tracked&&status==='pendente'?{firstAssumedAt:f.firstAssumedAt?.timestampValue?f.firstAssumedAt:{timestampValue:now},assumptions:{mapValue:{fields:assumptions}}}:{})
    };
    const url=new URL(doc?docUrl:collection);
    if(doc){url.searchParams.set('currentDocument.updateTime',doc.updateTime);for(const field of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',field);}
    else url.searchParams.set('documentId',key);
    const write=await fetch(url,{method:doc?'PATCH':'POST',headers:auth,body:JSON.stringify({fields}),redirect:'error',signal:AbortSignal.timeout(8000)});
    if([409,412].includes(write.status))continue;
    if(!write.ok)throw Error('manual_echo_write_failed');
    console.info('[WhatsApp test] manual app reply paused bot');return true;
  }
  throw Error('manual_echo_conflict');
}

// Only fixed diagnostic labels and bounded numeric metadata are logged. Never log Meta's raw error message, request, or credential.
function metaSendDiagnostic(result,status) {
  const e=result?.error??{};
  const message=[e.message,e.error_user_title,e.error_user_msg,e.error_data?.details].filter(v=>typeof v==='string').join(' ').slice(0,4000).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const hints=[];
  const checks=[
    ['app_permission',/application does not have permission|app does not have permission|app permission|application permission|aplicativo.*permissao|app.*permissao/],
    ['missing_scope',/whatsapp_business_messaging|whatsapp_business_management|missing permission|requires permission|permission is not granted|permissao.*necessaria|permissao.*concedida/],
    ['app_mode_or_access',/development mode|live mode|advanced access|standard access|app review|app not active|app is not active|app.*capability|application.*capability|modo de desenvolvimento|modo ativo|acesso avancado|acesso padrao|analise do app|aplicativo.*capacidade/],
    ['system_user_or_asset',/system user|business asset|business account|assigned|not authorized to access|not authorised to access|usuario do sistema|ativo empresarial|conta empresarial|conta comercial|atribuido|nao autorizado/],
    ['phone_or_recipient',/phone number|recipient|allow.?list|test number|test account|numero de telefone|destinatario|numero de teste|conta de teste/],
    ['token_or_auth',/access token|oauth|expired|invalid token|token de acesso|expirado|token invalido/],
    ['permission_denied',/permission|not authorized|not authorised|access denied|not allowed|permissao|permissoes|acesso negado|nao permitido|nao autorizado/],
    ['unsupported_action',/unsupported|not supported|cannot perform|not available|nao suportad|nao disponivel|nao pode executar/],
  ];
  for(const [name,pattern] of checks)if(pattern.test(message))hints.push(name);
  // Only fixed vocabulary can appear in the diagnostic description. Unknown strings,
  // numbers, IDs, URLs, phone numbers, credentials and customer content are discarded.
  const vocabulary=new Set(('application app does not have the capability to make this api call action permission permissions denied access token invalid expired user system business account asset assigned authorized authorised recipient phone number test mode development live advanced standard review messaging management whatsapp whatsapp_business_messaging whatsapp_business_management unsupported supported cannot perform available required requires missing revoked configured allowlist allowed error oauth exception request resource operation endpoint send message messages for of on in is are be has been with and or by from a an your you must can only may currently using aplicativo aplicacao app nao tem possui capacidade recurso chamada chamadas fazer realizar executar esta este acao permissao permissoes negado negada acesso token invalido expirado usuario sistema negocio empresarial comercial conta ativo atribuido autorizado autorizada destinatario telefone numero teste modo desenvolvimento ativo avancado padrao analise mensagem mensagens enviar envio whatsapp necessario necessaria exige requer ausente revogado configurado permitido erro solicitacao operacao endpoint para de do da dos das em com por e ou que o a os as um uma ao se foi ser pode apenas voce deve atualmente usando indisponivel suportado suportada disponivel').split(' '));
  const rawWords=message.match(/[a-z0-9_]+/g)??[];
  const safeWords=rawWords.slice(0,100).map(w=>vocabulary.has(w)?w:'[oculto]');
  const reasonTemplate=safeWords.filter((word,index)=>word!=='[oculto]'||index===0||safeWords[index-1]!==word).join(' ');
  const n=v=>Number.isSafeInteger(v)&&v>=0&&v<=999999999?v:null;
  const type=typeof e.type==='string'&&['OAuthException','GraphMethodException','FacebookApiException','APIException'].includes(e.type)?e.type:null;
  return {httpStatus:n(status),code:n(e.code),subcode:n(e.error_subcode),type,hints,hasDetails:message.length>0,reasonTemplate};
}
async function sendTestReply(candidate,config,accessToken,secret) {
  const digest=createHmac('sha256',secret).update('reply:').update(candidate.id).digest('hex');
  const collection='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-reply-attempts';
  const url=new URL(collection);url.searchParams.set('documentId',digest);
  const auth={authorization:'Bearer '+accessToken,'content-type':'application/json'};
  const marker=await fetch(url,{method:'POST',headers:auth,body:JSON.stringify({fields:{
    environment:{stringValue:'test'},state:{stringValue:'claimed'},createdAt:{timestampValue:new Date().toISOString()}
  }}),redirect:'error',signal:AbortSignal.timeout(8000)});
  if (marker.status===409) return;
  if (!marker.ok) throw new Error('reply_claim_failed');
  let state='uncertain';
  try {
    const response=await fetch('https://graph.facebook.com/'+config.version+'/'+testPhone+'/messages',{
      method:'POST',headers:{authorization:'Bearer '+config.token,'content-type':'application/json'},
      body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:config.recipient,type:'text',text:{preview_url:false,body:candidate.body}}),
      redirect:'error',signal:AbortSignal.timeout(8000)
    });
    const result=await response.json();
    const code=Number.isSafeInteger(result?.error?.code)?result.error.code:null;
    if (response.ok && typeof result?.messages?.[0]?.id==='string') state='accepted';
    else state='rejected';
    console.info('[WhatsApp test] automated reply '+state+(code===null?'':' code='+code));
    if(state==='accepted'){try{await recordInbox({id:candidate.id,recipient:config.recipient,direction:'automatic',body:candidate.historyBody??'[Resposta automática enviada]',status:'accepted',at:new Date().toISOString()},accessToken,secret);}catch{console.warn('[WhatsApp test] inbox automatic metadata unavailable');}}
    if(state==='rejected')console.warn('[WhatsApp test] Meta send diagnostic '+JSON.stringify(metaSendDiagnostic(result,response.status)));
  } catch { console.warn('[WhatsApp test] automated reply outcome uncertain; no automatic retry'); }
  // Only technical outcome. No body, phone, message ID or API response is stored.
  const outcome=new URL(collection+'/'+digest);
  outcome.searchParams.append('updateMask.fieldPaths','state');
  outcome.searchParams.append('updateMask.fieldPaths','updatedAt');
  const saved=await fetch(outcome,{method:'PATCH',headers:auth,body:JSON.stringify({fields:{
    state:{stringValue:state},updatedAt:{timestampValue:new Date().toISOString()}
  }}),redirect:'error',signal:AbortSignal.timeout(8000)});
  if (!saved.ok) console.warn('[WhatsApp test] reply outcome not persisted; no automatic retry');
}
function logTestDelivery(status,config) {
  if (!config || status?.recipient_id!==config.recipient || !['sent','delivered','read','failed'].includes(status.status)) return;
  const code=Number.isSafeInteger(status.errors?.[0]?.code)?status.errors[0].code:null;
  console.info('[WhatsApp test] outbound status '+status.status+(code===null?'':' code='+code));
}

function appointmentId(messageId,secret) {
  const hex = createHmac('sha256',secret).update('appointment:').update(messageId).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

async function saveTestAppointment(input,accessToken,secret) {
  const url=new URL('https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-appointment-requests');
  url.searchParams.set('documentId',appointmentId(input.messageId,secret));
  const now=new Date().toISOString();
  const result=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+accessToken,'content-type':'application/json'},body:JSON.stringify({fields:{
    company:{stringValue:input.company},examType:{stringValue:input.examType},employeeCount:{integerValue:String(input.employeeCount)},preferredDate:{stringValue:input.preferredDate},status:{stringValue:'pendente'},sector:{stringValue:'agendamento'},environment:{stringValue:'test'},source:{stringValue:'whatsapp_test'},createdAt:{timestampValue:now},lastInteractionAt:{timestampValue:now},updatedAt:{timestampValue:now}
  }}),redirect:'error',signal:AbortSignal.timeout(8000)});
  if (!result.ok && result.status!==409) throw new Error('appointment_storage');
}

async function getFirestoreToken() {
  const key = process.env.WHATSAPP_FIRESTORE_PRIVATE_KEY;
  if (!key) throw new Error('configuration');
  const now = Math.floor(Date.now()/1000);
  const enc = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  const claim = enc({alg:'RS256',typ:'JWT'})+'.'+enc({
    iss:account,scope:'https://www.googleapis.com/auth/datastore',
    aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+300
  });
  const signature = createSign('RSA-SHA256').update(claim).sign(key.replace(/\\n/g,'\n')).toString('base64url');
  const oauth = await fetch('https://oauth2.googleapis.com/token',{
    method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:claim+'.'+signature}),
    redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if (!oauth.ok) throw new Error('oauth');
  const {access_token} = await oauth.json();
  if (typeof access_token !== 'string' || !access_token) throw new Error('oauth');
  return access_token;
}

async function loadTestKnowledge(accessToken) {
  const url='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-agent-knowledge/published';
  try {
    const response=await fetch(url,{headers:{authorization:'Bearer '+accessToken},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(response.status===404)return defaultKnowledge();
    if(!response.ok)throw Error('knowledge_unavailable');
    const doc=await response.json();
    if(doc?.fields?.environment?.stringValue!=='test')throw Error('knowledge_invalid');
    return validateKnowledge(JSON.parse(doc.fields.knowledgeJson.stringValue));
  } catch {console.warn('[WhatsApp test] active knowledge unavailable; no automatic reply until it is readable');throw Error('knowledge_unavailable');}
}

async function saveReceipt(raw,messages,statuses,secret,triageCounts,appointments,intakeCounts,access_token) {
  const digest = createHmac('sha256',secret).update('receipt:').update(raw).digest('hex');
  const url = new URL('https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-webhook-receipts');
  url.searchParams.set('documentId',digest);
  const result = await fetch(url,{
    method:'POST',headers:{authorization:'Bearer '+access_token,'content-type':'application/json'},
    body:JSON.stringify({fields:{
      messages:{integerValue:String(messages)},statuses:{integerValue:String(statuses)},
      receivedAt:{timestampValue:new Date().toISOString()},environment:{stringValue:'test'},
      triageCounts:{mapValue:{fields:Object.fromEntries(Object.entries(triageCounts).map(([name,count])=>[name,{integerValue:String(count)}]))}},
      appointmentIntakeCounts:{mapValue:{fields:Object.fromEntries(Object.entries(intakeCounts).map(([name,count])=>[name,{integerValue:String(count)}]))}}
    }}),redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if (!result.ok && result.status !== 409) throw new Error('storage');
  for (const appointment of appointments) await saveTestAppointment(appointment,access_token,secret);
  if (appointments.length) console.info('[WhatsApp test] structured appointments confirmed',appointments.length);
  return access_token;
}

// Optional metadata-only forwarding to the approved local test workflow.
// No customer identifier, message body, attachment, or token is written to logs.
async function forwardTestMetadata(messages,statuses) {
  const target = process.env.WHATSAPP_N8N_WEBHOOK_URL;
  if (!target) return;
  const key = process.env.WHATSAPP_N8N_WEBHOOK_TOKEN;
  if (!key || !/^[0-9a-f]{64}$/i.test(key)) throw new Error('invalid_bridge_configuration');
  const url = new URL(target);
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname) ||
      url.pathname !== '/webhook/crm-florencio-whatsapp-teste' ||
      url.port || url.search || url.hash || url.username || url.password)
    throw new Error('invalid_bridge_destination');
  const response = await fetch(url,{
    method:'POST',headers:{'content-type':'application/json','x-florencio-webhook-token':key},
    body:JSON.stringify({environment:'test',messages,statuses}),
    redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) {console.warn('[WhatsApp test] N8N bridge HTTP '+response.status);throw new Error('workflow_not_confirmed');}
  if ((await response.json())?.status !== 'received_test_only') throw new Error('workflow_not_confirmed');
  console.info('[WhatsApp test] N8N metadata acknowledged');
}

async function handler(request) {
  if (process.env.WHATSAPP_WEBHOOK_TEST_ENABLED !== 'true') return reply(503,'disabled');
  const verify = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  const secret = process.env.META_APP_SECRET;
  if (!verify || !secret || !process.env.WHATSAPP_FIRESTORE_PRIVATE_KEY) return reply(503,'unconfigured');
  if (request.method === 'GET') {
    const p = new URL(request.url).searchParams;
    const challenge = p.get('hub.challenge') ?? '';
    if (p.get('hub.mode') !== 'subscribe' ||
        !equal(Buffer.from(p.get('hub.verify_token') ?? ''),Buffer.from(verify)) ||
        !/^\d{1,128}$/.test(challenge)) return reply(403,'forbidden');
    console.info('[WhatsApp test] verification accepted');
    return reply(200,challenge);
  }
  if (request.method !== 'POST') return reply(405,'method_not_allowed');
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  if (!/^sha256=[0-9a-f]{64}$/i.test(signature)) { console.info('[WhatsApp test] rejected signature format'); return reply(403,'forbidden'); }
  let raw;
  try { raw = await boundedBody(request); } catch { return reply(413,'invalid_request'); }
  const expected = createHmac('sha256',secret).update(raw).digest();
  if (!equal(expected,Buffer.from(signature.slice(7),'hex'))) { console.info('[WhatsApp test] rejected signature'); return reply(403,'forbidden'); }
  console.info('[WhatsApp test] signed notification received');
  let payload;
  try { payload = JSON.parse(raw.toString('utf8')); } catch { return reply(400,'invalid_request'); }
  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) return reply(400,'invalid_request');
  let messages=0,statuses=0;
  const testChanges=[],manualEchoes=[];
  for(const entry of payload.entry){
    if(entry?.id!==testWaba||!Array.isArray(entry.changes))continue;
    for(const change of entry.changes){
      if(change?.value?.metadata?.phone_number_id!==testPhone)continue;
      if(change.field==='messages')testChanges.push(change);
      if(change.field==='smb_message_echoes'&&Array.isArray(change.value.message_echoes))manualEchoes.push(...change.value.message_echoes);
    }
  }
  if(!manualEchoes.length&&!testChanges.some(change=>(Array.isArray(change.value.messages)&&change.value.messages.length)||(Array.isArray(change.value.statuses)&&change.value.statuses.length)))return reply(200,'ignored');
  let accessToken,knowledge;
  try{accessToken=await getFirestoreToken();if(!(await readModuleControl(project,accessToken)).enabled)return reply(200,'paused');knowledge=testChanges.some(c=>Array.isArray(c.value.messages)&&c.value.messages.length)?await loadTestKnowledge(accessToken):defaultKnowledge();}
  catch{console.error('[WhatsApp test] receipt storage failed');return reply(503,'retry');}
  const triageCounts = Object.create(null);
  const appointments=[];
  const replies=[];
  const office=knowledge.officeHours??defaultOfficeHours();
  // Process manual app replies before inbound replies in a mixed batch.
  try{for(const echo of manualEchoes){const outbound=replyConfigForRecipient(echo?.to);const candidate=manualEchoCandidate(echo,outbound);if(candidate){await pauseFromManualEcho(candidate,outbound,accessToken,secret);try{await recordInbox({id:candidate.id,recipient:outbound.recipient,direction:'device',body:inboundPreview(echo),status:'received',at:new Date(candidate.sentAt).toISOString()},accessToken,secret);}catch{console.warn('[WhatsApp test] inbox echo metadata unavailable');}}}}
  catch{console.warn('[WhatsApp test] manual echo persistence failed');return reply(503,'retry');}
  if(manualEchoes.length&&!testChanges.length)return reply(200,'ok');
  const intakeCounts=Object.create(null);
  const countIntake = key => {intakeCounts[key]=(intakeCounts[key]??0)+1;};
  for (const change of testChanges) {
      if (Array.isArray(change.value.messages)) {
        for (const message of change.value.messages) {
          messages++;
          const outbound=replyConfigForRecipient(message?.from);
          if(outbound&&message?.from===outbound.recipient&&typeof message.id==='string'&&/^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(message.id)&&typeof message.timestamp==='string'&&/^\d{10}$/.test(message.timestamp)){
            try{await recordInbox({id:message.id,recipient:outbound.recipient,direction:'incoming',body:inboundPreview(message),status:'received',at:new Date(Number(message.timestamp)*1000).toISOString()},accessToken,secret);}catch{console.warn('[WhatsApp test] inbox incoming metadata unavailable');}
          }
          const normalized=message?.type==='text'&&typeof message.text?.body==='string'?message.text.body.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/^teste\s*:\s*/,'').replace(/[.!?]+$/,'').trim():'';
          if(/^(?:sim,? resolveu minha duvida|sim,? esclareceu minha duvida)$/.test(normalized)){
            const candidate=replyCandidate(message,'Obrigado pela confirmação!',outbound);
            if(candidate)replies.push({...candidate,outbound,confirmation:true,outsideOffice:!configuredBusinessHours(office),receivedAt:Number(message.timestamp)*1000});
            continue;
          }
          if(!configuredBusinessHours(office)){
            const intent=serviceIntent(message);
            const category=classifyTestMessage(message);
            triageCounts[category]=(triageCounts[category]??0)+1;
            const candidate=replyCandidate(message,office.notice,outbound);
            if(candidate)replies.push({...candidate,outbound,outsideOffice:true,sector:intent.human?humanHandoffSector(message,knowledge):category,intent:{human:intent.human}});
            continue;
          }
          const category = classifyTestMessage(message);
          const appointment=parseTestAppointment(message);
          if (appointment) {
            triageCounts[category]=(triageCounts[category]??0)+1;
            appointments.push(appointment);
            const candidate=replyCandidate(message,'Recebemos sua solicitação de agendamento de teste. A equipe irá analisar a disponibilidade.',outbound);
            if (candidate) replies.push({...candidate,outbound});
          } else {
            const intent=serviceIntent(message);
            const formSubmission=message?.type==='text' && typeof message.text?.body==='string' &&
              /\bcpf\s*:/i.test(message.text.body) && /\brg\s*:/i.test(message.text.body);
            const intake=formSubmission || intent.human || intent.address || intent.resistance || (intent.info && !intent.aso) ? null : analyzeNaturalAppointment(message,category);
            if (intake?.appointment) {
              appointments.push(intake.appointment);
              countIntake('complete');
            } else if (intake?.missing.length) {
              countIntake('incomplete');
              for (const field of intake.missing) countIntake('missing_'+field);
            }
            const selected=selectKnowledgeReply(message,knowledge,(intake?.appointment || intake?.missing.length ? intake.draftReply : null));
            const effective=selected.intent;
            const review=!selected.body&&safeForKnowledge(message)&&!effective.resistance;
            const sector=review?systemSector(knowledge,'handoffReply'):selected.sector;
            triageCounts[selected.sector]=(triageCounts[selected.sector]??0)+1;
            const body=review?knowledge.systemReplies.handoffReply:selected.body;
            const candidate=replyCandidate(message,body ?? (effective.resistance?'__handoff_check__':null),outbound);
            if (candidate) replies.push({...candidate,outbound,body,sector,confirmable:selected.source==='service_info'&&!effective.aso&&!effective.address&&!effective.human&&!effective.resistance&&!review,intent:{...effective,review}});
          }
        }
      }
      if (Array.isArray(change.value.statuses)) {
        statuses+=change.value.statuses.length;
        for (const status of change.value.statuses) logTestDelivery(status,replyConfigForRecipient(status?.recipient_id));
      }
  }
  if (!messages && !statuses) { console.info('[WhatsApp test] signed notification outside test assets or empty, ignored'); return reply(200,'ignored'); }
  try { await saveReceipt(raw,messages,statuses,secret,triageCounts,appointments,intakeCounts,accessToken); console.info('[WhatsApp test] receipt stored');
    if (messages) console.info('[WhatsApp test] preliminary categories '+JSON.stringify(triageCounts)); }
  catch { console.error('[WhatsApp test] receipt storage failed'); return reply(503,'retry'); }
  // At most one API attempt per incoming message. Keep receipt/appointment independent.
  for (const {outbound,...candidate} of replies) {
    try {const body=await routeTestReply(candidate,outbound,accessToken,secret,knowledge.systemReplies,office);if(body)await sendTestReply({...candidate,body,historyBody:[office.notice,office.handoff,...Object.values(knowledge.systemReplies)].includes(body)?body:undefined},outbound,accessToken,secret);}
    catch {console.warn('[WhatsApp test] reply attempt not confirmed; no automatic retry');}
  }
  // Test workflow only acknowledges metadata. Do not cause Meta retries when
  // the temporary local tunnel is offline; receipts remain available.
  try { await forwardTestMetadata(messages,statuses); }
  catch { console.warn('[WhatsApp test] N8N metadata delivery not confirmed'); }
  return reply(200,'ok');
}
export {getFirestoreToken,replyConfig,replyConfigs,replyConfigForRecipient,replyConfigForConversation,manualEchoCandidate,pauseFromManualEcho,routeTestReply,analyzeNaturalAppointment,replyCandidate,serviceIntent,serviceReply,ASO_FORM,SERVICE_INFO,ADDRESS_REPLY,HANDOFF_REPLY,normalizeTestRecipient};
export default {fetch:handler};

