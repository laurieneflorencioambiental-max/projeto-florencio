import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {canReadSparkInbox} from '../../../../../webhook-receiver/lib/spark-inbox.mjs';
import {readSparkReceipt} from '../../../../../webhook-receiver/lib/spark-receipt.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(code:number,body:unknown)=>NextResponse.json(body,{status:code,headers:{
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
}});

export async function GET(req:NextRequest){
 if(!canReadSparkInbox(process.env))return reply(404,{status:'disabled'});
 if(req.headers.get('x-whatsapp-test-auth')==='isolated')return reply(403,{status:'forbidden'});
 try{await requireWhatsAppAdministrator(req.headers.get('authorization'));}catch{return reply(403,{status:'forbidden'});}
 const {code,body}=await readSparkReceipt({env:process.env,oidc:req.headers.get('x-vercel-oidc-token')});
 return reply(code,body);
}
