import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {getTestStorageContext} from '@/lib/whatsapp/storage.server';
import {canRunSparkPreviewProbe,runSparkPreviewProbe} from '../../../../../webhook-receiver/lib/spark-preview-probe.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(code:number,body:unknown)=>NextResponse.json(body,{status:code,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});

export async function POST(req:NextRequest){
 if(!canRunSparkPreviewProbe(process.env))return reply(503,{status:'disabled'});
 if(!process.env.WHATSAPP_SIGNUP_ORIGIN||req.headers.get('origin')!==process.env.WHATSAPP_SIGNUP_ORIGIN||
    req.headers.get('x-whatsapp-test-auth')==='isolated')return reply(403,{status:'forbidden'});
 if(req.headers.has('content-type')||(req.headers.get('content-length')??'0')!=='0')return reply(400,{status:'invalid'});
 // Never consume user-provided data for this probe.
 if(req.body){const reader=req.body.getReader();try{for(let i=0;i<2;i++){const part=await reader.read();if(part.done)break;if(part.value?.byteLength||i===1){await reader.cancel();return reply(400,{status:'invalid'});}}}catch{return reply(400,{status:'invalid'});}finally{reader.releaseLock();}}
 try{await requireWhatsAppAdministrator(req.headers.get('authorization'));}catch{return reply(403,{status:'forbidden'});}
 try{
  // This only obtains a short-lived token from the existing test credential, without reading the old database.
  const {token}=await getTestStorageContext();
  const report=await runSparkPreviewProbe({env:process.env,accessToken:token});
  return reply(report.status==='passed'?200:503,report);
 }catch{return reply(503,{status:'unavailable'});}
}
