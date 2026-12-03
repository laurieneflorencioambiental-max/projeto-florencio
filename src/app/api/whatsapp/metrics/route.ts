import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {getTestMetrics} from '@/lib/whatsapp/storage.server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status:number,body:Record<string,unknown>)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
export async function GET(req:NextRequest){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feat/whatsapp-embedded-signup')return reply(503,{status:'disabled'});
 try{if(req.headers.get('x-whatsapp-test-auth')==='isolated')return reply(403,{status:'forbidden'});await requireWhatsAppAdministrator(req.headers.get('authorization'));return reply(200,{metrics:await getTestMetrics()});}
 catch(e){return reply(e instanceof Error&&e.message==='ADMIN_UNAUTHORIZED'?403:503,{status:'unavailable'});}
}
