import 'server-only';
import { createSign,createHash } from 'node:crypto';
import {readTestRoster,readTestMembers,validateTestRoster,memberMayAccess,type TestMember,type TestRoster} from '../../../webhook-receiver/lib/training.mjs';
import { sealBusinessToken } from './token-vault.server';
import { parseAppointmentInput, parseAppointmentStatus, type Appointment, type AppointmentInput, type AppointmentStatus } from './appointment-intake';

function config() {
  const project = process.env.WHATSAPP_FIRESTORE_PROJECT_ID;
  const email = process.env.WHATSAPP_FIRESTORE_CLIENT_EMAIL;
  const key = process.env.WHATSAPP_FIRESTORE_PRIVATE_KEY;
  if (!project || !/^[a-z][a-z0-9-]{4,62}$/.test(project) || !email || !key)
    throw new Error('WHATSAPP_STORAGE_CONFIGURATION_MISSING');
  return { project, email, key: key.replace(/\\n/g, '\n') };
}

async function accessToken(request: typeof fetch, cfg: ReturnType<typeof config>) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claim = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
    iss: cfg.email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 300,
  });
  const signature = createSign('RSA-SHA256').update(claim).sign(cfg.key).toString('base64url');
  const response = await request('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: claim + '.' + signature }),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('WHATSAPP_STORAGE_AUTH_FAILED');
  const json = await response.json();
  if (typeof json.access_token !== 'string' || !json.access_token) throw new Error('WHATSAPP_STORAGE_AUTH_FAILED');
  return json.access_token as string;
}

export async function persistPendingWhatsAppConnection(input: {
  accountId: string; phoneNumberId: string; administratorUid: string; businessToken: string;
}, request: typeof fetch = fetch): Promise<void> {
  if (!/^\d+$/.test(input.accountId) || !/^\d+$/.test(input.phoneNumberId) || !input.administratorUid)
    throw new Error('WHATSAPP_STORAGE_INPUT_INVALID');
  const cfg = config();
  const sealed = sealBusinessToken(input.businessToken, input.accountId);
  try {
    const token = await accessToken(request, cfg);
    const url = new URL('https://firestore.googleapis.com/v1/projects/' + cfg.project + '/databases/crm-whatsapp/documents/whatsapp-private-connections');
    url.searchParams.set('documentId', input.accountId);
    const response = await request(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        accountId: { stringValue: input.accountId },
        phoneNumberId: { stringValue: input.phoneNumberId },
        administratorUid: { stringValue: input.administratorUid },
        tokenCiphertext: { stringValue: sealed },
        status: { stringValue: 'pending_activation' },
        createdAt: { timestampValue: new Date().toISOString() },
      }}),
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('WHATSAPP_STORAGE_WRITE_FAILED');
  } catch { throw new Error('WHATSAPP_STORAGE_UNAVAILABLE'); }
}

/** Create a one-time marker atomically. Existing markers are rejected. */
export async function consumeSignupSession(nonce: string, uid: string, request: typeof fetch = fetch): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(nonce) || !uid) throw new Error('SIGNUP_SESSION_INVALID');
  const cfg = config();
  const token = await accessToken(request, cfg);
  const url = new URL('https://firestore.googleapis.com/v1/projects/' + cfg.project + '/databases/crm-whatsapp/documents/whatsapp-private-sessions');
  url.searchParams.set('documentId', nonce);
  const response = await request(url, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { uid: { stringValue: uid }, consumedAt: { timestampValue: new Date().toISOString() } } }),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('SIGNUP_SESSION_UNAVAILABLE_OR_USED');
}

/** Store only aggregate test metadata, never message content or sender details. */
export async function persistTestWebhookReceipt(input: {
  digest: string; messages: number; statuses: number;
}, request: typeof fetch = fetch): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(input.digest) ||
      !Number.isSafeInteger(input.messages) || input.messages < 0 ||
      !Number.isSafeInteger(input.statuses) || input.statuses < 0)
    throw new Error('WHATSAPP_RECEIPT_INVALID');
  const cfg = config();
  const token = await accessToken(request, cfg);
  const url = new URL('https://firestore.googleapis.com/v1/projects/' + cfg.project + '/databases/crm-whatsapp/documents/whatsapp-test-webhook-receipts');
  url.searchParams.set('documentId', input.digest);
  const response = await request(url, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: {
      messages: { integerValue: String(input.messages) },
      statuses: { integerValue: String(input.statuses) },
      receivedAt: { timestampValue: new Date().toISOString() },
      environment: { stringValue: 'test' },
    }}),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  // A retried delivery is already recorded; no duplicate receipt is created.
  if (!response.ok && response.status !== 409) throw new Error('WHATSAPP_RECEIPT_WRITE_FAILED');
}

const appointmentCollection = 'whatsapp-test-appointment-requests';
function appointmentUrl(project:string): URL {
  return new URL('https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/'+appointmentCollection);
}
const appointmentIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function mapAppointment(doc:unknown): Appointment {
  if (!doc || typeof doc!=='object') throw new Error('INVALID_APPOINTMENT_RECORD');
  const d=doc as {name?:string;fields?:Record<string,{stringValue?:string;integerValue?:string;timestampValue?:string}>};
  const f=d.fields;
  const id=d.name?.split('/').pop() ?? '';
  if (!f || !appointmentIdPattern.test(id) || f.environment?.stringValue!=='test') throw new Error('INVALID_APPOINTMENT_RECORD');
  return {
    id,...parseAppointmentInput({company:f.company?.stringValue,examType:f.examType?.stringValue,
      employeeCount:Number(f.employeeCount?.integerValue),preferredDate:f.preferredDate?.stringValue}),
    status:parseAppointmentStatus(f.status?.stringValue),
    createdAt:f.createdAt?.timestampValue ?? '',lastInteractionAt:f.lastInteractionAt?.timestampValue ?? '',
    updatedAt:f.updatedAt?.timestampValue ?? '',
  };
}
export async function createTestAppointment(id:string, input:AppointmentInput, request:typeof fetch=fetch):Promise<Appointment> {
  if (!appointmentIdPattern.test(id)) throw new Error('INVALID_APPOINTMENT');
  const valid=parseAppointmentInput(input);
  const cfg=config(), token=await accessToken(request,cfg);
  const url=appointmentUrl(cfg.project);
  url.searchParams.set('documentId',id);
  const now=new Date().toISOString();
  const response=await request(url,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({fields:{
      company:{stringValue:valid.company},examType:{stringValue:valid.examType},employeeCount:{integerValue:String(valid.employeeCount)},
      preferredDate:{stringValue:valid.preferredDate},status:{stringValue:'pendente'},sector:{stringValue:'agendamento'},
      environment:{stringValue:'test'},source:{stringValue:'admin_test'},createdAt:{timestampValue:now},
      lastInteractionAt:{timestampValue:now},updatedAt:{timestampValue:now}
    }}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)
  });
  if (response.status===409) throw new Error('APPOINTMENT_ALREADY_EXISTS');
  if (!response.ok) throw new Error('APPOINTMENT_STORAGE_FAILED');
  return mapAppointment(await response.json());
}
export async function listTestAppointments(request:typeof fetch=fetch):Promise<{items:Appointment[];hasMore:boolean}> {
  const cfg=config(),token=await accessToken(request,cfg);const url=appointmentUrl(cfg.project);
  url.searchParams.set('pageSize','50');url.searchParams.set('orderBy','createdAt desc');
  const response=await request(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('APPOINTMENT_STORAGE_FAILED');
  const data=await response.json();
  if (data.documents!==undefined && !Array.isArray(data.documents)) throw new Error('APPOINTMENT_STORAGE_FAILED');
  return {items:(data.documents??[]).map(mapAppointment),hasMore:typeof data.nextPageToken==='string' && !!data.nextPageToken};
}
export async function updateTestAppointmentStatus(id:string,status:AppointmentStatus,request:typeof fetch=fetch):Promise<Appointment> {
  if (!appointmentIdPattern.test(id)) throw new Error('INVALID_APPOINTMENT');
  const valid=parseAppointmentStatus(status);
  const cfg=config(),token=await accessToken(request,cfg);
  const url=new URL(appointmentUrl(cfg.project).href+'/'+id);
  // First verify it is a test record; conditional version prevents concurrent overwrite.
  const existing=await request(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if (existing.status===404) throw new Error('APPOINTMENT_NOT_FOUND');
  if (!existing.ok) throw new Error('APPOINTMENT_STORAGE_FAILED');
  const doc=await existing.json();mapAppointment(doc);
  if (typeof doc.updateTime!=='string') throw new Error('APPOINTMENT_STORAGE_FAILED');
  url.searchParams.append('updateMask.fieldPaths','status');
  url.searchParams.append('updateMask.fieldPaths','updatedAt');
  url.searchParams.set('currentDocument.updateTime',doc.updateTime);
  const response=await request(url,{
    method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({fields:{status:{stringValue:valid},updatedAt:{timestampValue:new Date().toISOString()}}}),
    cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('APPOINTMENT_STORAGE_FAILED');
  return mapAppointment(await response.json());
}

export type TestHandoffStatus = 'pendente'|'em_atendimento'|'resolvido';
export type TestHandoff = {
  id:string;status:TestHandoffStatus;reason:'address_insistence'|'human_requested'|'unmatched_rule'|'manual_reply';sector:'agendamento'|'documentos'|'comercial'|'financeiro'|'area_tecnica'|'central_relacionamento';createdAt:string;updatedAt:string;assignee:string|null;assigneeUid:string|null;openingMessageKey?:string;
};
const handoffIdPattern=/^[a-f0-9]{64}$/;
function handoffUrl(project:string) {
  return new URL('https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-human-handoffs');
}
function mapHandoff(doc:unknown):TestHandoff|null {
  if (!doc || typeof doc!=='object') throw new Error('HANDOFF_INVALID');
  const d=doc as {name?:string;fields?:Record<string,{stringValue?:string;timestampValue?:string}>};
  const f=d.fields,id=d.name?.split('/').pop()??'';
  if(!f || !handoffIdPattern.test(id) || f.environment?.stringValue!=='test' || !['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento'].includes(f.sector?.stringValue??'')) throw new Error('HANDOFF_INVALID');
  const status=f.status?.stringValue;
  if(['endereco_informado','bot_awaiting','bot_confirmed'].includes(status??'')) return null;
  const reason=f.reason?.stringValue;
  if(!['pendente','em_atendimento','resolvido'].includes(status??'') || !['address_insistence','human_requested','unmatched_rule','manual_reply'].includes(reason??'')) throw new Error('HANDOFF_INVALID');
  return {id,status:status as TestHandoffStatus,reason:reason as TestHandoff['reason'],sector:f.sector?.stringValue as TestHandoff['sector'],
    createdAt:f.createdAt?.timestampValue??'',updatedAt:f.updatedAt?.timestampValue??'',...(/^[a-f0-9]{64}$/.test(f.openingMessageKey?.stringValue??'')?{openingMessageKey:f.openingMessageKey!.stringValue!}:{}),assignee:/^Teste [0-9]{2}$/.test(f.assignee?.stringValue??'')?f.assignee!.stringValue!:null,assigneeUid:/^[A-Za-z0-9_-]{1,128}$/.test(f.assigneeUid?.stringValue??'')?f.assigneeUid!.stringValue!:null};
}
export async function listTestHandoffs(request:typeof fetch=fetch):Promise<TestHandoff[]> {
  const cfg=config(),token=await accessToken(request,cfg);const url=handoffUrl(cfg.project);
  url.searchParams.set('pageSize','50');url.searchParams.set('orderBy','updatedAt desc');
  const response=await request(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw new Error('HANDOFF_STORAGE_FAILED');
  const data=await response.json();
  if(data.documents!==undefined && !Array.isArray(data.documents)) throw new Error('HANDOFF_STORAGE_FAILED');
  return (data.documents??[]).map(mapHandoff).filter((item:TestHandoff|null):item is TestHandoff=>item!==null);
}
export async function updateTestHandoffStatus(id:string,status:'em_atendimento'|'resolvido',request:typeof fetch=fetch,member?:TestMember):Promise<TestHandoff> {
  if(!handoffIdPattern.test(id) || !['em_atendimento','resolvido'].includes(status)) throw new Error('HANDOFF_INVALID');
  const cfg=config(),token=await accessToken(request,cfg);const url=new URL(handoffUrl(cfg.project).href+'/'+id);
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const response=await request(url,{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(response.status===404) throw new Error('HANDOFF_NOT_FOUND');
  if(!response.ok) throw new Error('HANDOFF_STORAGE_FAILED');
  const doc=await response.json(),item=mapHandoff(doc);
  if(member&&(!item||!memberMayAccess(item,member)))throw new Error('HANDOFF_FORBIDDEN');
  if(!item || typeof doc.updateTime!=='string' || (item.status==='resolvido') || (status==='em_atendimento' && item.status!=='pendente') || (status==='resolvido' && item.status!=='em_atendimento')) throw new Error('HANDOFF_CONFLICT');
  const now=new Date(Math.max(Date.now(),Date.parse(item.updatedAt)+1)).toISOString();
  const fields:Record<string,MetricField>={status:{stringValue:status},updatedAt:{timestampValue:now}};
  const current=doc.fields as Record<string,MetricField>;
  if(current.metricsVersion?.integerValue==='1'&&status==='em_atendimento'){
    if(!current.firstAssumedAt?.timestampValue)fields.firstAssumedAt={timestampValue:now};
    const counts=metricMap(current.assumptions,/^Teste [0-9]{2}$/);
    if(item.assignee)counts[item.assignee]=Math.min(1000000,(counts[item.assignee]??0)+1);
    fields.assumptions=metricMapField(counts);
  }
  if(current.metricsVersion?.integerValue==='1'&&status==='resolvido'){
    const metric=metricRecord({...current,...fields},item,now);
    const base='projects/'+cfg.project+'/databases/crm-whatsapp/documents/';
    const metricId=createHash('sha256').update(id+'|'+item.createdAt).digest('hex');
    const commit=await request('https://firestore.googleapis.com/v1/'+base.slice(0,-1)+':commit',{method:'POST',headers,body:JSON.stringify({writes:[
      {update:{name:base+'whatsapp-test-human-handoffs/'+id,fields},updateMask:{fieldPaths:Object.keys(fields)},currentDocument:{updateTime:doc.updateTime}},
      {update:{name:base+'whatsapp-test-service-metrics/'+metricId,fields:metric},currentDocument:{exists:false}}
    ]}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
    if([409,412].includes(commit.status))throw Error('HANDOFF_CONFLICT');
    if(!commit.ok)throw Error('HANDOFF_STORAGE_FAILED');
    return {...item,status,updatedAt:now};
  }
  url.searchParams.set('currentDocument.updateTime',doc.updateTime);
  for(const name of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',name);
  const update=await request(url,{method:'PATCH',headers,body:JSON.stringify({fields}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if([409,412].includes(update.status)) throw new Error('HANDOFF_CONFLICT');
  if(!update.ok) throw new Error('HANDOFF_STORAGE_FAILED');
  const updated=mapHandoff(await update.json());if(!updated)throw new Error('HANDOFF_STORAGE_FAILED');return updated;
}

// Shared server-only connection for isolated WhatsApp test collections.
export async function getTestStorageContext(request:typeof fetch=fetch):Promise<{project:string;token:string}>{
  const cfg=config();return {project:cfg.project,token:await accessToken(request,cfg)};
}

export async function getTestRoster(request:typeof fetch=fetch):Promise<{roster:TestRoster;revision:number}>{
  const {project,token}=await getTestStorageContext(request);
  const {roster,revision}=await readTestRoster(project,token,request);
  return {roster,revision};
}
export async function saveTestRoster(input:unknown,expectedRevision:number,request:typeof fetch=fetch){
  const roster=validateTestRoster(input),{project,token}=await getTestStorageContext(request);
  const current=await readTestRoster(project,token,request);
  if(current.revision!==expectedRevision)throw Error('ROSTER_CONFLICT');
  const url=new URL('https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-team'+(current.updateTime?'/roster':''));
  const revision=current.revision+1,fields={environment:{stringValue:'test'},revision:{integerValue:String(revision)},rosterJson:{stringValue:JSON.stringify(roster)}};
  if(current.updateTime){url.searchParams.set('currentDocument.updateTime',current.updateTime);for(const name of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',name);}
  else url.searchParams.set('documentId','roster');
  const response=await request(url,{method:current.updateTime?'PATCH':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({fields}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if([409,412].includes(response.status))throw Error('ROSTER_CONFLICT');
  if(!response.ok)throw Error('ROSTER_UNAVAILABLE');
  return {roster,revision};
}

/** Transfer the single test handoff without releasing the bot or changing its history boundary. */
export async function transferTestHandoff(input:{id:string;sector:TestHandoff['sector'];targetUid:string|null;expectedUpdatedAt:string;actorUid:string;manager:boolean},request:typeof fetch=fetch):Promise<TestHandoff>{
  const sectors=['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento'];
  if(!handoffIdPattern.test(input.id)||!sectors.includes(input.sector)||!Number.isFinite(Date.parse(input.expectedUpdatedAt))||(input.targetUid!==null&&!/^[A-Za-z0-9_-]{1,128}$/.test(input.targetUid)))throw Error('TRANSFER_INVALID');
  const {project,token}=await getTestStorageContext(request);
  const {members}=await readTestMembers(project,token,request);
  const actor=members.find(m=>m.uid===input.actorUid);
  const dest=input.targetUid===null?null:members.find(m=>m.uid===input.targetUid);
  if(input.targetUid!==null&&(!dest||dest.availability!=='available'||!dest.sectors.includes(input.sector)))throw Error('TRANSFER_TARGET_UNAVAILABLE');
  const url=new URL(handoffUrl(project).href+'/'+input.id),headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const response=await request(url,{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(response.status===404)throw Error('TRANSFER_CONFLICT');
  if(!response.ok)throw Error('TRANSFER_UNAVAILABLE');
  const doc=await response.json(),item=mapHandoff(doc);
  if(!item||item.status==='resolvido'||typeof doc.updateTime!=='string')throw Error('TRANSFER_CONFLICT');
  if(!input.manager&&(!actor||!memberMayAccess(item,actor)))throw Error('FORBIDDEN');
  if(item.updatedAt!==input.expectedUpdatedAt)throw Error('TRANSFER_CONFLICT');
  if(item.sector===input.sector&&item.assigneeUid===input.targetUid)throw Error('TRANSFER_INVALID');
  const sv=(stringValue:string)=>({stringValue});
  const now=new Date(Math.max(Date.now(),Date.parse(item.updatedAt)+1)).toISOString();
  const fields:Record<string,MetricField>={sector:sv(input.sector),assignee:dest?sv(dest.label):{nullValue:null},assigneeUid:dest?sv(dest.uid):{nullValue:null},status:sv('pendente'),updatedAt:{timestampValue:now},lastTransferAt:{timestampValue:now},previousSector:sv(item.sector),previousAssignee:item.assignee?sv(item.assignee):{nullValue:null}};
  if(doc.fields?.metricsVersion?.integerValue==='1'){
    const routes=metricMap(doc.fields.transferRoutes,metricRoutePattern),route=item.sector+'__'+input.sector;
    routes[route]=Math.min(1000000,(routes[route]??0)+1);
    fields.transferCount={integerValue:String(Math.min(1000000,metricCount(doc.fields.transferCount)+1))};
    fields.transferRoutes=metricMapField(routes);
  }
  url.searchParams.set('currentDocument.updateTime',doc.updateTime);for(const name of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',name);
  const update=await request(url,{method:'PATCH',headers,body:JSON.stringify({fields}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if([409,412].includes(update.status))throw Error('TRANSFER_CONFLICT');
  if(!update.ok)throw Error('TRANSFER_UNAVAILABLE');
  const result=mapHandoff(await update.json());if(!result)throw Error('TRANSFER_UNAVAILABLE');return result;
}

type MetricField={stringValue?:string;integerValue?:string;timestampValue?:string;nullValue?:null;mapValue?:{fields:Record<string,MetricField>}};
const metricSectors=['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento'];
const metricRoutePattern=new RegExp('^(?:'+metricSectors.join('|')+')__(?:'+metricSectors.join('|')+')$');
function metricCount(field:MetricField|undefined){const n=Number(field?.integerValue??0);return Number.isSafeInteger(n)&&n>=0&&n<=1000000?n:0;}
function metricMap(field:MetricField|undefined,pattern:RegExp):Record<string,number>{return Object.fromEntries(Object.entries(field?.mapValue?.fields??{}).filter(([key])=>pattern.test(key)).map(([key,value])=>[key,metricCount(value)]));}
function metricMapField(values:Record<string,number>):MetricField{return {mapValue:{fields:Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{integerValue:String(value)}]))}};}
function metricDuration(start:string|undefined,end:string|undefined):number|null{const a=Date.parse(start??''),b=Date.parse(end??'');return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?Math.floor((b-a)/1000):null;}
function metricRecord(fields:Record<string,MetricField>,item:TestHandoff,closedAt:string):Record<string,MetricField>{
 const wait=metricDuration(item.createdAt,fields.firstAssumedAt?.timestampValue),resolution=metricDuration(item.createdAt,closedAt);
 const v=(stringValue:string):MetricField=>({stringValue});
 return {environment:v('test'),version:{integerValue:'1'},initialSector:v(metricSectors.includes(fields.initialSector?.stringValue??'')?fields.initialSector!.stringValue!:item.sector),finalSector:v(item.sector),
 finalAssignee:item.assignee?v(item.assignee):{nullValue:null},createdAt:{timestampValue:item.createdAt},closedAt:{timestampValue:closedAt},
 waitSeconds:wait===null?{nullValue:null}:{integerValue:String(wait)},resolutionSeconds:resolution===null?{nullValue:null}:{integerValue:String(resolution)},transferCount:{integerValue:String(metricCount(fields.transferCount))},transferRoutes:metricMapField(metricMap(fields.transferRoutes,metricRoutePattern)),assumptions:metricMapField(metricMap(fields.assumptions,/^Teste [0-9]{2}$/))};
}
type MetricDoc={fields?:Record<string,MetricField>};
function metricSeconds(field:MetricField|undefined):number|null{if(field?.integerValue===undefined)return null;const n=Number(field.integerValue);return Number.isSafeInteger(n)&&n>=0?n:null;}
export function summarizeTestMetrics(closed:MetricDoc[],open:MetricDoc[],hasMore=false,now=Date.now()){
 const valid=closed.map(d=>d.fields??{}).filter(f=>f.environment?.stringValue==='test'&&f.version?.integerValue==='1'&&metricSectors.includes(f.finalSector?.stringValue??'')&&Number.isFinite(Date.parse(f.closedAt?.timestampValue??'')));
 const active=open.map(d=>d.fields??{}).filter(f=>f.environment?.stringValue==='test'&&['pendente','em_atendimento'].includes(f.status?.stringValue??''));
 const tracked=active.filter(f=>f.metricsVersion?.integerValue==='1');
 const waits=valid.map(f=>metricSeconds(f.waitSeconds)).filter((n):n is number=>n!==null),resolutions=valid.map(f=>metricSeconds(f.resolutionSeconds)).filter((n):n is number=>n!==null);
 const average=(n:number[])=>n.length?Math.round(n.reduce((a,b)=>a+b,0)/n.length):null;
 const productivity:Record<string,{assumed:number;resolved:number}>={},sectors:Record<string,{resolved:number;pending:number;active:number}>={},routes:Record<string,number>={};
 let transfers=0;
 for(const sector of metricSectors)sectors[sector]={resolved:0,pending:0,active:0};
 function collect(f:Record<string,MetricField>){transfers+=metricCount(f.transferCount);for(const [k,n] of Object.entries(metricMap(f.transferRoutes,metricRoutePattern)))routes[k]=(routes[k]??0)+n;for(const [k,n] of Object.entries(metricMap(f.assumptions,/^Teste [0-9]{2}$/))){const p=productivity[k]??={assumed:0,resolved:0};p.assumed+=n;}}
 for(const f of valid){collect(f);sectors[f.finalSector!.stringValue!].resolved++;const alias=f.finalAssignee?.stringValue??'';if(/^Teste [0-9]{2}$/.test(alias)){const p=productivity[alias]??={assumed:0,resolved:0};p.resolved++;}}
 for(const f of active){const sector=f.sector?.stringValue??'';if(metricSectors.includes(sector))sectors[sector][f.status?.stringValue==='pendente'?'pending':'active']++;}for(const f of tracked)collect(f);
 const liveWaits=tracked.filter(f=>f.status?.stringValue==='pendente').map(f=>metricDuration(f.updatedAt?.timestampValue,new Date(now).toISOString())).filter((n):n is number=>n!==null);
 return {closed:valid.length,open:active.length,untrackedOpen:active.length-tracked.length,waitAverageSeconds:average(waits),waitSamples:waits.length,resolutionAverageSeconds:average(resolutions),resolutionSamples:resolutions.length,liveWaitSeconds:liveWaits.length?Math.max(...liveWaits):null,transfers,sectorTransfers:Object.entries(routes).filter(([key])=>{const[a,b]=key.split('__');return a!==b;}).reduce((sum,[,n])=>sum+n,0),routes,productivity,sectors,hasMore};
}
export type MetricsFilter={from?:string;to?:string;sector?:string;attendant?:string;waitMinutes?:number;resolutionMinutes?:number};
export function managementMetrics(closed:MetricDoc[],open:MetricDoc[],attempts:MetricDoc[],filter:MetricsFilter={},hasMore=false,botHasMore=false,now=Date.now()){
 const day=(date:string|undefined)=>{const t=Date.parse(date??'');return Number.isFinite(t)?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(t):'';};
 const inPeriod=(date:string|undefined)=>{const d=day(date);return !!d&&(!filter.from||d>=filter.from)&&(!filter.to||d<=filter.to);};
 const inScope=(f:Record<string,MetricField>,closed:boolean)=>(!filter.sector||f[closed?'finalSector':'sector']?.stringValue===filter.sector)&&(!filter.attendant||f[closed?'finalAssignee':'assignee']?.stringValue===filter.attendant);
 const valid=closed.filter(({fields:f={}})=>f.environment?.stringValue==='test'&&f.version?.integerValue==='1'&&metricSectors.includes(f.finalSector?.stringValue??'')&&inPeriod(f.closedAt?.timestampValue)&&inScope(f,true));
 const active=open.filter(({fields:f={}})=>f.environment?.stringValue==='test'&&['pendente','em_atendimento'].includes(f.status?.stringValue??'')&&inPeriod(f.createdAt?.timestampValue)&&inScope(f,false));
 const botResolved=valid.filter(d=>d.fields?.resolutionMode?.stringValue==='bot').length;const humanValid=valid.filter(d=>d.fields?.resolutionMode?.stringValue!=='bot');const humanResolved=humanValid.length;const total=botResolved+humanResolved;const resolutionShare={bot:botResolved,human:humanResolved,total,botPercent:total?Math.round(botResolved*1000/total)/10:null,humanPercent:total?Math.round(humanResolved*1000/total)/10:null};const summary=summarizeTestMetrics(humanValid,active,hasMore,now);
 const threshold=(minutes:number|undefined,fallback:number)=>Number.isFinite(minutes)&&minutes!>=1&&minutes!<=10080?minutes!*60:fallback*60;
 const sla=(values:(number|null)[],limit:number)=>{const known=values.filter((n):n is number=>n!==null),met=known.filter(n=>n<=limit).length;return {targetMinutes:limit/60,met,missed:known.length-met,measured:known.length,percent:known.length?Math.round(100*met/known.length):null};};
 const waitSla=sla(valid.map(d=>metricSeconds(d.fields?.waitSeconds)),threshold(filter.waitMinutes,15));
 const resolutionSla=sla(valid.map(d=>metricSeconds(d.fields?.resolutionSeconds)),threshold(filter.resolutionMinutes,60));
 const timeline:Record<string,{closed:number;automatic:number;handoffs:number}>={};
 const bucket=(date:string)=>timeline[date]??={closed:0,automatic:0,handoffs:0};
 for(const {fields:f={}} of humanValid)bucket(day(f.closedAt?.timestampValue)).closed++;
 for(const {fields:f={}} of [...humanValid,...active])if(inPeriod(f.createdAt?.timestampValue))bucket(day(f.createdAt?.timestampValue)).handoffs++;
 const bot={accepted:0,rejected:0,uncertain:0,claimed:0,hasMore:botHasMore,global:true};
 for(const {fields:f={}} of attempts){
  if(f.environment?.stringValue!=='test'||!inPeriod(f.createdAt?.timestampValue))continue;
  const state=f.state?.stringValue;
  if(state==='accepted'){bot.accepted++;bucket(day(f.createdAt?.timestampValue)).automatic++;}
  else if(state==='rejected')bot.rejected++;else if(state==='uncertain')bot.uncertain++;else if(state==='claimed')bot.claimed++;
 }
 const attendants=[...new Set([...closed,...open].flatMap(({fields:f={}})=>f.environment?.stringValue==='test'?[f.finalAssignee?.stringValue,f.assignee?.stringValue,...Object.keys(metricMap(f.assumptions,/^Teste [0-9]{2}$/))]:[]).filter((a):a is string=>!!a&&/^Teste [0-9]{2}$/.test(a)))].sort();
 return {...summary,resolutionShare,waitSla,resolutionSla,bot,attendants,timeline:Object.entries(timeline).sort(([a],[b])=>a.localeCompare(b)).map(([date,v])=>({date,...v})),filter};
}
export async function getTestMetrics(request:typeof fetch=fetch,filter:MetricsFilter={}){
 const {project,token}=await getTestStorageContext(request);
 const base='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/';
 const load=async(collection:string,sort:string,size:string)=>{const url=new URL(base+collection);url.searchParams.set('pageSize',size);url.searchParams.set('orderBy',sort);const r=await request(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('METRICS_UNAVAILABLE');return r.json();};
 const [closed,open,attempts]=await Promise.all([load('whatsapp-test-service-metrics','closedAt desc','100'),load('whatsapp-test-human-handoffs','updatedAt desc','50'),load('whatsapp-test-reply-attempts','createdAt desc','200')]);
 return managementMetrics(closed.documents??[],open.documents??[],attempts.documents??[],filter,!!closed.nextPageToken||!!open.nextPageToken,!!attempts.nextPageToken);
}

