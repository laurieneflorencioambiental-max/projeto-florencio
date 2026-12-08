import {requireModuleEnabled} from '@/lib/whatsapp/module-control.server';
import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {getTestMetrics} from '@/lib/whatsapp/storage.server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status:number,body:Record<string,unknown>)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
export async function GET(req:NextRequest){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feat/whatsapp-embedded-signup')return reply(503,{status:'disabled'});
 try{if(req.headers.get('x-whatsapp-test-auth')==='isolated')return reply(403,{status:'forbidden'});await requireWhatsAppAdministrator(req.headers.get('authorization'));await requireModuleEnabled();const q=new URL(req.url).searchParams;const date=(k:string)=>{const v=q.get(k)??'';return /^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))?v:undefined;};const from=date('from'),to=date('to');if(from&&to&&from>to)return reply(400,{status:'invalid_period'});const sector=q.get('sector')??'',attendant=q.get('attendant')??'';if(sector&&!['agendamento','documentos','comercial','financeiro','area_tecnica','central_relacionamento'].includes(sector)||attendant&&!/^Teste [0-9]{2}$/.test(attendant))return reply(400,{status:'invalid_filter'});return reply(200,{metrics:await getTestMetrics(fetch,{from,to,sector:sector||undefined,attendant:attendant||undefined,waitMinutes:Number(q.get('waitMinutes')??15),resolutionMinutes:Number(q.get('resolutionMinutes')??60)})});}
 catch(e){return reply(e instanceof Error&&e.message==='ADMIN_UNAUTHORIZED'?403:503,{status:'unavailable'});}
}

