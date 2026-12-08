// Test-only server-to-server endpoint. No browser token or real customer destination.
import {timingSafeEqual} from 'node:crypto';
import {getFirestoreToken,replyConfigs,replyConfigForConversation,pauseFromManualEcho} from './webhook.mjs';
import {fictionalText,recordInbox,updateInbox} from '../lib/inbox.mjs';
import {readModuleControl} from '../lib/module-control.mjs';
const respond=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
export default {async fetch(req){
 if(req.method!=='POST')return respond(405,{status:'method_not_allowed'});
 const key=process.env.WHATSAPP_TEST_INBOX_BRIDGE_KEY,provided=req.headers.get('x-inbox-key')??'';
 if(process.env.WHATSAPP_WEBHOOK_TEST_ENABLED!=='true'||!key||!/^([a-f0-9]{64})$/.test(key))return respond(503,{status:'disabled'});
 if(!/^[a-f0-9]{64}$/.test(provided)||!timingSafeEqual(Buffer.from(provided),Buffer.from(key)))return respond(403,{status:'forbidden'});
 if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length')??0)>4096)return respond(400,{status:'invalid'});
 let input;try{const raw=await req.text();if(raw.length>4096)throw Error();input=JSON.parse(raw);}catch{return respond(400,{status:'invalid'});}
 const body=fictionalText(input?.body),id=input?.id,memberUid=input?.memberUid,selectedId=input?.conversationId;
 if(typeof selectedId!=='string'||!/^[a-f0-9]{64}$/.test(selectedId)||!body||typeof id!=='string'||!/^([a-f0-9-]{36})$/.test(id)||!(memberUid===null||(typeof memberUid==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(memberUid))))return respond(400,{status:'invalid'});
 const secret=process.env.META_APP_SECRET;
 if(!replyConfigs().length||!secret)return respond(503,{status:'disabled'});
 const cfg=replyConfigForConversation(selectedId,secret);
 if(!cfg)return respond(403,{status:'forbidden'});
 let token,marker;
 try{
  token=await getFirestoreToken();
  if(!(await readModuleControl('studio-4254367347-1a796',token)).enabled)return respond(503,{status:'disabled'});
  marker=await recordInbox({id,recipient:cfg.recipient,direction:'manual',body:'TESTE: '+body,status:'claimed',at:new Date().toISOString()},token,secret);
  if(!marker.created)return respond(409,{status:'already_claimed'});
  if(!await pauseFromManualEcho({id:'crm-'+id,sentAt:Date.now()},cfg,token,secret,memberUid))throw Error('manual_echo_conflict');
 }catch(e){if(marker?.created){try{await updateInbox(marker.key,'rejected',token);}catch{}}return respond(e?.message==='manual_echo_forbidden'?403:503,{status:'not_sent'});}
 let status='uncertain';
 try{
  const response=await fetch('https://graph.facebook.com/'+cfg.version+'/1432881259912328/messages',{method:'POST',headers:{authorization:'Bearer '+cfg.token,'content-type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:cfg.recipient,type:'text',text:{preview_url:false,body:'TESTE: '+body}}),redirect:'error',signal:AbortSignal.timeout(8000)});
  const data=await response.json();status=response.ok&&typeof data?.messages?.[0]?.id==='string'?'accepted':'rejected';
 }catch{}
 try{await updateInbox(marker.key,status,token);}catch{}
 return respond(200,{status});
}};

