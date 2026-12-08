import {requireModuleEnabled} from '@/lib/whatsapp/module-control.server';
import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppIdentity,requireWhatsAppIsolatedIdentity,isWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {getTeamMembers} from '@/lib/whatsapp/team-storage.server';
import {getTestStorageContext,listTestHandoffs,transferTestHandoff,type TestHandoff} from '@/lib/whatsapp/storage.server';
import {memberMayAccess} from '../../../../../webhook-receiver/lib/training.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status:number,body:Record<string,unknown>)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
async function authorize(req:NextRequest,mutating:boolean){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feat/whatsapp-embedded-signup')throw Error('DISABLED');
 if(mutating&&(!process.env.WHATSAPP_SIGNUP_ORIGIN||req.headers.get('origin')!==process.env.WHATSAPP_SIGNUP_ORIGIN))throw Error('FORBIDDEN');
 const isolated=req.headers.get('x-whatsapp-test-auth')==='isolated';
 const uid=await (isolated?requireWhatsAppIsolatedIdentity(req.headers.get('authorization')):requireWhatsAppIdentity(req.headers.get('authorization')));
 await requireModuleEnabled();
 const manager=!isolated&&isWhatsAppAdministrator(uid);
 const member=manager?null:(await getTeamMembers()).members.find(m=>m.uid===uid)??null;
 const conversations=(await listTestHandoffs()).filter(h=>h.status!=='resolvido'&&/^[a-f0-9]{64}$/.test(h.id)&&(manager||memberMayAccess(h,member)));
 const selected=new URL(req.url).searchParams.get('conversationId');
 const active=selected?conversations.find(h=>h.id===selected)??null:conversations[0]??null;
 if((selected&&!active)||(!manager&&!active))throw Error('FORBIDDEN');
 const since=manager||!active?null:Date.parse(active.createdAt);
 if(since!==null&&!Number.isFinite(since))throw Error('FORBIDDEN');
 return {manager,uid,since,active,conversations};
}
function fail(e:unknown){const code=e instanceof Error?e.message:'';if(['FORBIDDEN','ADMIN_UNAUTHORIZED'].includes(code))return reply(403,{status:'forbidden'});if(code==='TRANSFER_INVALID')return reply(400,{status:'invalid'});if(['TRANSFER_CONFLICT','TRANSFER_TARGET_UNAVAILABLE'].includes(code))return reply(409,{status:code==='TRANSFER_TARGET_UNAVAILABLE'?'target_unavailable':'conflict'});return reply(503,{status:code==='MODULE_DISABLED'?'disabled':'unavailable'});}
type Field={stringValue?:string;timestampValue?:string};
type Doc={name?:string;fields?:Record<string,Field>};
export async function GET(req:NextRequest){
 try{
  const auth=await authorize(req,false),{project,token}=await getTestStorageContext();
  const conversations=auth.conversations.map(h=>({id:h.id,sector:h.sector,assignee:h.assignee,status:h.status,updatedAt:h.updatedAt}));
  const conversationId=auth.active?.id;
  if(!conversationId||!/^[a-f0-9]{64}$/.test(conversationId))return reply(200,{messages:[],hasMore:false,transfer:null,conversations,selectedId:null});
  const url=new URL('https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-inbox');
  url.searchParams.set('pageSize','100');url.searchParams.set('orderBy','createdAt desc');
  const messages:{id:string;at:string;direction:string;status:string;body:string}[]=[];
  let pageToken:string|undefined,hasMore=false;
  // Keep the legacy collection and chronological ordering; never assign unidentified records to a conversation.
  for(let page=0;page<10;page++){
   if(pageToken)url.searchParams.set('pageToken',pageToken);
   const response=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error('STORAGE');const data=await response.json();
   const matching=(Array.isArray(data.documents)?data.documents:[]).flatMap((doc:Doc)=>{
    const f=doc.fields??{},id=doc.name?.split('/').pop()??'',at=f.createdAt?.timestampValue??'',direction=f.direction?.stringValue??'',status=f.status?.stringValue??'',body=f.body?.stringValue??'';
    if(f.conversationId?.stringValue!==conversationId||!/^[a-f0-9]{64}$/.test(id)||f.environment?.stringValue!=='test'||f.conversation?.stringValue!=='test-recipient'||!['incoming','automatic','manual','device'].includes(direction)||!['received','accepted','claimed','rejected','uncertain'].includes(status)||!Number.isFinite(Date.parse(at))||body.length>8000||(auth.since!==null&&Date.parse(at)<auth.since&&!(direction==='incoming'&&id===auth.active?.openingMessageKey)))return [];
    return [{id,at,direction,status,body}];
   });
   messages.push(...matching);
   pageToken=typeof data.nextPageToken==='string'&&data.nextPageToken?data.nextPageToken:undefined;
   hasMore=messages.length>100||!!pageToken;
   if(messages.length>=100||!pageToken)break;
  }
  const active=auth.active,available=active?(await getTeamMembers()).members.filter(m=>m.availability==='available').map(m=>({uid:m.uid,label:m.label,sectors:m.sectors})):[];
  return reply(200,{messages:messages.slice(0,100).reverse(),hasMore,conversations,selectedId:conversationId,transfer:active?{id:active.id,sector:active.sector,assignee:active.assignee,assigneeUid:active.assigneeUid,updatedAt:active.updatedAt,targets:available}:null});
 }catch(e){return fail(e);}
}
export async function POST(req:NextRequest){
 try{
  const auth=await authorize(req,true),selected=new URL(req.url).searchParams.get('conversationId');
  if(!selected||!auth.active||auth.active.id!==selected)return reply(403,{status:'forbidden'});
  if(!req.headers.get('content-type')?.startsWith('application/json'))return reply(400,{status:'invalid'});
  const raw=await req.text();if(raw.length>4096)return reply(400,{status:'invalid'});
  let body;try{body=JSON.parse(raw);}catch{return reply(400,{status:'invalid'});}
  if(!body||typeof body.body!=='string'||!body.body.trim()||body.body.length>500||typeof body.id!=='string'||!/^[a-f0-9-]{36}$/.test(body.id)||Object.keys(body).some(k=>!['id','body'].includes(k)))return reply(400,{status:'invalid'});
  const key=process.env.WHATSAPP_TEST_INBOX_BRIDGE_KEY;
  if(!key||!/^[a-f0-9]{64}$/.test(key))throw Error('DISABLED');
  const response=await fetch('https://crm-florencio-whatsapp-teste.vercel.app/api/inbox-v2',{method:'POST',headers:{'Content-Type':'application/json','x-inbox-key':key},body:JSON.stringify({id:body.id,body:body.body,conversationId:selected,memberUid:auth.manager?null:auth.uid}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
  const result=await response.json();
  if(!['accepted','rejected','uncertain','invalid','forbidden','not_sent','already_claimed','disabled'].includes(result.status))throw Error('BRIDGE');
  return reply(response.status,{status:result.status});
 }catch(e){return fail(e);}
}

export async function PATCH(req:NextRequest){
 try{
  const auth=await authorize(req,true);
  if(!req.headers.get('content-type')?.startsWith('application/json'))return reply(400,{status:'invalid'});
  const raw=await req.text();if(raw.length>4096)return reply(400,{status:'invalid'});
  let input;try{input=JSON.parse(raw);}catch{return reply(400,{status:'invalid'});}
  if(!input||typeof input.id!=='string'||typeof input.sector!=='string'||typeof input.expectedUpdatedAt!=='string'||!(input.targetUid===null||typeof input.targetUid==='string')||Object.keys(input).some(k=>!['id','sector','targetUid','expectedUpdatedAt'].includes(k)))return reply(400,{status:'invalid'});
  if(!auth.active||auth.active.id!==input.id)return reply(409,{status:'conflict'});
  const item=await transferTestHandoff({id:input.id,sector:input.sector as TestHandoff['sector'],targetUid:input.targetUid,expectedUpdatedAt:input.expectedUpdatedAt,actorUid:auth.uid,manager:auth.manager});
  return reply(200,{status:'transferred',item});
 }catch(e){return fail(e);}
}
