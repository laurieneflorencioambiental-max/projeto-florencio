import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {canReadSparkInbox} from '../../../../../webhook-receiver/lib/spark-inbox.mjs';
import {simulateSparkReceipt} from '../../../../../webhook-receiver/lib/spark-receipt-simulation.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const respond=(code:number,body:unknown)=>NextResponse.json(body,{status:code,headers:{
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
}});

export async function POST(req:NextRequest){
 if(!canReadSparkInbox(process.env))return respond(404,{status:'disabled'});
 const origin=process.env.WHATSAPP_SIGNUP_ORIGIN;
 if(!origin||req.headers.get('origin')!==origin||req.headers.get('x-whatsapp-test-auth')==='isolated')return respond(403,{status:'forbidden'});
 if(req.nextUrl.search||req.headers.has('content-type')||(req.headers.get('content-length')??'0')!=='0')return respond(400,{status:'invalid'});
 try{await requireWhatsAppAdministrator(req.headers.get('authorization'));}catch{return respond(403,{status:'forbidden'});}
 if(req.body){
  const reader=req.body.getReader();
  try{for(let i=0;i<2;i++){const part=await reader.read();if(part.done)break;if(part.value?.byteLength||i===1){await reader.cancel();return respond(400,{status:'invalid'});}}}
  catch{return respond(400,{status:'invalid'});}finally{reader.releaseLock();}
 }
 const {code,body}=await simulateSparkReceipt({env:process.env,oidc:req.headers.get('x-vercel-oidc-token')});
 return respond(code,body);
}
