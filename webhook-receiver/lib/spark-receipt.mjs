import {createHmac,timingSafeEqual} from 'node:crypto';
import {getSparkAccess,sparkProject,sparkRequest} from './spark-identity.mjs';
import {canReadSparkInbox} from './spark-inbox.mjs';

const testWaba='1177893114843156';
const testPhone='1432881259912328';
const prefix='projects/'+sparkProject+'/databases/(default)/documents/whatsapp-spark-recebimento';
const base='https://firestore.googleapis.com/v1/'+prefix;
const marker='meta_sandbox_message';
const maxBody=64*1024;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const reply=(status,text)=>new Response(text,{status,headers:{'Cache-Control':'private, no-store','Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const equal=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);

function config(env,now){
 if(!canReadSparkInbox(env)||env.WHATSAPP_SPARK_INGRESS_ENABLED!=='true')return null;
 const expires=env.WHATSAPP_SPARK_INGRESS_UNTIL??'',until=Date.parse(expires);
 const run=env.WHATSAPP_SPARK_INGRESS_RUN??'';
 const verify=env.WHATSAPP_SPARK_INGRESS_VERIFY_TOKEN??'';
 const secret=env.WHATSAPP_SPARK_INGRESS_APP_SECRET??'';
 const sender=env.WHATSAPP_SPARK_INGRESS_SENDER??'';
 if(!iso.test(expires)||!Number.isFinite(until)||until<=now||until-now>30*60_000||
    !/^[a-f0-9]{12}$/.test(run)||!/^\d{10,15}$/.test(sender)||
    !/^[a-zA-Z0-9_-]{32,128}$/.test(verify)||!/^[a-fA-F0-9]{32,64}$/.test(secret))return null;
 return {run,verify,secret,sender};
}

async function boundedBody(req){
 const declared=req.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||+declared>maxBody))return null;
 const reader=req.body?.getReader();
 if(!reader)return null;
 const chunks=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>maxBody){await reader.cancel().catch(()=>{});return null;}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 return Buffer.concat(chunks,size);
}

function matches(payload,c,now){
 if(payload?.object!=='whatsapp_business_account'||!Array.isArray(payload.entry))return false;
 return payload.entry.some(entry=>entry?.id===testWaba&&Array.isArray(entry.changes)&&entry.changes.some(change=>{
  const value=change?.value;
  if(change?.field!=='messages'||value?.messaging_product!=='whatsapp'||value?.metadata?.phone_number_id!==testPhone||!Array.isArray(value.messages))return false;
  return value.messages.some(message=>{
   if(message?.from!==c.sender||message.type!=='text'||message.text?.body!=='TESTE SPARK '+c.run||
      typeof message.id!=='string'||!/^wamid\.[A-Za-z0-9_+=/-]{1,300}$/.test(message.id)||
      typeof message.timestamp!=='string'||!/^\d{10}$/.test(message.timestamp))return false;
   const sent=Number(message.timestamp)*1000;
   return sent>=now-30*60_000&&sent<=now+60_000;
  });
 }));
}

// No outbound WhatsApp calls, existing webhook/CRM connections or legacy storage.
// A run has one create-only document. A signed retry cannot duplicate it.
export async function handleSparkReceipt(req,{env,request=fetch,now=Date.now()}){
 const c=config(env,now);
 if(!c)return reply(404,'disabled');
 if(req.method==='GET'){
  const p=new URL(req.url).searchParams,ch=p.get('hub.challenge')??'',v=p.get('hub.verify_token')??'';
  if(p.get('hub.mode')!=='subscribe'||!/^\d{1,128}$/.test(ch)||v.length>128||
     !equal(Buffer.from(v),Buffer.from(c.verify)))return reply(403,'forbidden');
  return reply(200,ch);
 }
 if(req.method!=='POST')return reply(405,'method_not_allowed');
 const signature=req.headers.get('x-hub-signature-256')??'';
 if(!/^sha256=[0-9a-f]{64}$/i.test(signature))return reply(403,'forbidden');
 let raw;
 try{raw=await boundedBody(req);}catch{return reply(400,'invalid_body');}
 if(!raw)return reply(413,'invalid_body');
 const expected=createHmac('sha256',c.secret).update(raw).digest();
 if(!equal(expected,Buffer.from(signature.slice(7),'hex')))return reply(403,'forbidden');
 let payload;
 try{payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{return reply(400,'invalid_body');}
 if(!matches(payload,c,now))return reply(200,'ignored');
 try{
  const token=await getSparkAccess(req.headers.get('x-vercel-oidc-token'),'ingress',request);
  if(!token)return reply(503,'retry');
  const url=base+'?documentId=run-'+c.run;
  const res=await sparkRequest(request,url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({fields:{
   kind:{stringValue:marker},receivedAt:{timestampValue:new Date(now).toISOString()},
  }})});
  if(res.status===409)return reply(200,'already_received');
  return res.ok?reply(200,'received'):reply(503,'retry');
 }catch{return reply(503,'retry');}
}

export async function readSparkReceipt({env,oidc,request=fetch,now=Date.now()}){
 const c=config(env,now);
 if(!c)return {code:404,body:{status:'disabled'}};
 try{
  const token=await getSparkAccess(oidc,'ingress',request);
  if(!token)return {code:503,body:{status:'not_configured'}};
  const id='run-'+c.run;
  const res=await sparkRequest(request,base+'/'+id+'?mask.fieldPaths=kind&mask.fieldPaths=receivedAt',{
   method:'GET',headers:{Authorization:'Bearer '+token},
  });
  if(res.status===404)return {code:200,body:{status:'waiting',run:c.run}};
  if(!res.ok)return {code:503,body:{status:'unavailable'}};
  const d=await res.json();
  const at=d?.fields?.receivedAt?.timestampValue??'';
  if(d?.name!==prefix+'/'+id||d?.fields?.kind?.stringValue!==marker||!iso.test(at)||!Number.isFinite(Date.parse(at)))return {code:503,body:{status:'unavailable'}};
  return {code:200,body:{status:'received',run:c.run,at}};
 }catch{return {code:503,body:{status:'unavailable'}};}
}
