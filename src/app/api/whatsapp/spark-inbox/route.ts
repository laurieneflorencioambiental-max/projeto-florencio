import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {canReadSparkInbox,readSparkInbox} from '../../../../../webhook-receiver/lib/spark-inbox.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status:number,body:unknown)=>NextResponse.json(body,{status,headers:{
 'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
}});

export async function GET(req:NextRequest){
 if(!canReadSparkInbox(process.env))return reply(404,{status:'disabled'});
 if(req.headers.get('x-whatsapp-test-auth')==='isolated')return reply(403,{status:'forbidden'});
 try{await requireWhatsAppAdministrator(req.headers.get('authorization'));}catch{return reply(403,{status:'forbidden'});}
 const query=req.nextUrl.searchParams,ids=query.getAll('conversationId');
 if(ids.length>1||Array.from(query.keys()).some(k=>k!=='conversationId'))return reply(400,{status:'invalid_conversation'});
 const {code,body}=await readSparkInbox({env:process.env,oidc:req.headers.get('x-vercel-oidc-token'),selected:ids[0]??null});
 return reply(code,body);
}
