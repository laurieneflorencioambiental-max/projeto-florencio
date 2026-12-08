import {NextRequest,NextResponse} from 'next/server';
import {requireWhatsAppAdministrator} from '@/lib/whatsapp/admin.server';
import {runStagedHomologation} from '../../../../../webhook-receiver/lib/staged-homologation.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status:number,body:Record<string,unknown>)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
export async function POST(req:NextRequest){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feat/whatsapp-embedded-signup')return reply(503,{status:'disabled'});
 if(!process.env.WHATSAPP_SIGNUP_ORIGIN||req.headers.get('origin')!==process.env.WHATSAPP_SIGNUP_ORIGIN||req.headers.get('x-whatsapp-test-auth')==='isolated')return reply(403,{status:'forbidden'});
 try{await requireWhatsAppAdministrator(req.headers.get('authorization'));}catch{return reply(403,{status:'forbidden'});}
 // No customer inputs: scenario is fixed, transient and fully synthetic.
 // Next's runtime may supply an empty stream even for a bodyless POST.
 if(req.headers.get('content-length')&&req.headers.get('content-length')!=='0')return reply(400,{status:'invalid'});
 if(req.body){const reader=req.body.getReader();try{for(let i=0;i<3;i++){const part=await reader.read();if(part.done)break;if(part.value?.byteLength||i===2){await reader.cancel();return reply(400,{status:'invalid'});}}}catch{return reply(400,{status:'invalid'});}finally{reader.releaseLock();}}
 try{const result=await runStagedHomologation();return reply(result.total===10&&result.passed===10?200:503,{status:result.total===10&&result.passed===10?'passed':'failed',...result});}
 catch{console.warn('[WhatsApp homologation] synthetic scenario unavailable');return reply(503,{status:'unavailable'});}
}
