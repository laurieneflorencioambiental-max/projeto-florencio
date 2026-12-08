import {getModuleControl,setModuleControl,requireModuleEnabled} from '@/lib/whatsapp/module-control.server';
import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppIdentity,requireWhatsAppIsolatedIdentity,isWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {getTeamMembers,saveTeamMembers,setMyAvailability} from '@/lib/whatsapp/team-storage.server';
import {listTestHandoffs,updateTestHandoffStatus} from '@/lib/whatsapp/storage.server';
import {memberMayAccess,type TeamAvailability} from '../../../../../webhook-receiver/lib/training.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const reply=(status:number,body:Record<string,unknown>)=>NextResponse.json(body,{status,headers});
async function identity(req:NextRequest,mutating:boolean){
  if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feat/whatsapp-embedded-signup')throw Error('DISABLED');
  if(mutating&&(!process.env.WHATSAPP_SIGNUP_ORIGIN||req.headers.get('origin')!==process.env.WHATSAPP_SIGNUP_ORIGIN))throw Error('MEMBERS_FORBIDDEN');
  if(req.headers.get('x-whatsapp-test-auth')==='isolated')return {uid:await requireWhatsAppIsolatedIdentity(req.headers.get('authorization')),manager:false};
  const uid=await requireWhatsAppIdentity(req.headers.get('authorization'));
  return {uid,manager:isWhatsAppAdministrator(uid)};
}
function failure(e:unknown){
  const reason=e instanceof Error?e.message:'';
  if(['MEMBERS_FORBIDDEN','HANDOFF_FORBIDDEN','ADMIN_UNAUTHORIZED'].includes(reason))return reply(403,{status:'forbidden'});
  if(['MEMBERS_INVALID','HANDOFF_INVALID','MODULE_INVALID'].includes(reason)||e instanceof SyntaxError)return reply(400,{status:'invalid_input'});
  if(['MEMBERS_CONFLICT','HANDOFF_CONFLICT','MODULE_CONFLICT'].includes(reason))return reply(409,{status:'conflict'});
  if(reason==='HANDOFF_NOT_FOUND')return reply(404,{status:'not_found'});
  return reply(503,{status:['DISABLED','MODULE_DISABLED'].includes(reason)?'disabled':'unavailable'});
}
async function body(req:NextRequest){
  if(!req.headers.get('content-type')?.startsWith('application/json'))throw Error('MEMBERS_INVALID');
  const raw=await req.text();if(raw.length>24000)throw Error('MEMBERS_INVALID');
  const value=JSON.parse(raw);
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('MEMBERS_INVALID');
  return value as Record<string,unknown>;
}
export async function GET(req:NextRequest){
  try{
    const {uid,manager}=await identity(req,false),module=await getModuleControl(),team=await getTeamMembers();
    const member=team.members.find(m=>m.uid===uid)??null;
    if(!manager&&!member)return reply(200,{uid,role:'unlinked',member:null,items:[],moduleEnabled:module.enabled});
    const items=module.enabled?await listTestHandoffs():[];
    if(manager)return reply(200,{uid,role:'manager',team,member,items,module,moduleEnabled:module.enabled});
    // Never return other users, other sectors, or unassigned conversations.
    return reply(200,{uid,role:'member',member,items:items.filter(item=>memberMayAccess(item,member)),moduleEnabled:module.enabled});
  }catch(e){return failure(e);}
}
export async function PUT(req:NextRequest){
  try{
    const {manager}=await identity(req,true);if(!manager)throw Error('MEMBERS_FORBIDDEN');
    await requireModuleEnabled();
    const input=await body(req);
    if(Object.keys(input).some(k=>!['members','revision'].includes(k))||typeof input.revision!=='number'||!Number.isSafeInteger(input.revision)||input.revision<0)throw Error('MEMBERS_INVALID');
    return reply(200,{team:await saveTeamMembers(input.members,input.revision)});
  }catch(e){return failure(e);}
}
export async function PATCH(req:NextRequest){
  try{
    const {uid,manager}=await identity(req,true),input=await body(req);
    if(input.action==='module'){
      if(!manager)throw Error('MEMBERS_FORBIDDEN');
      if(Object.keys(input).some(k=>!['action','enabled','revision'].includes(k))||typeof input.enabled!=='boolean'||typeof input.revision!=='number'||!Number.isSafeInteger(input.revision)||input.revision<0)throw Error('MODULE_INVALID');
      return reply(200,{module:await setModuleControl(input.enabled,input.revision)});
    }
    await requireModuleEnabled();
    if(input.action==='availability'){
      if(Object.keys(input).some(k=>!['action','availability'].includes(k))||!['available','busy','unavailable'].includes(String(input.availability)))throw Error('MEMBERS_INVALID');
      return reply(200,{member:await setMyAvailability(uid,input.availability as TeamAvailability)});
    }
    if(input.action==='handoff'){
      if(Object.keys(input).some(k=>!['action','id','status'].includes(k))||typeof input.id!=='string'||(input.status!=='em_atendimento'&&input.status!=='resolvido'))throw Error('HANDOFF_INVALID');
      const team=await getTeamMembers(),member=team.members.find(m=>m.uid===uid);
      if(!manager&&!member)throw Error('MEMBERS_FORBIDDEN');
      return reply(200,{item:await updateTestHandoffStatus(input.id,input.status,fetch,manager?undefined:member)});
    }
    throw Error('MEMBERS_INVALID');
  }catch(e){return failure(e);}
}
