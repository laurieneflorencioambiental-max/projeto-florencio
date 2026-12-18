import {createHash} from 'node:crypto';
import {canReadSparkInbox} from './spark-inbox.mjs';
import {getSparkAccess} from './spark-identity.mjs';
import {createSparkReceipt,loadSparkReceipt} from './spark-receipt-store.mjs';

const result=(code,status,fields={})=>({code,body:{status,...fields}});
export async function simulateSparkReceipt({env,oidc,request=fetch,now=Date.now()}){
 const host=env.VERCEL_URL??'';
 if(!canReadSparkInbox(env)||!/^projeto-florencio-[a-z0-9]+-laurienes-projects\.vercel\.app$/.test(host))return result(404,'disabled');
 const id='sim-'+createHash('sha256').update(host).digest('hex').slice(0,24);
 try{
  // Reuse the known keyless test identity. The cloud binding is deployment-specific
  // and supplies create/get only; this check deliberately cannot delete documents.
  const token=await getSparkAccess(oidc,'reader',request);
  if(!token)return result(503,'not_configured');
  const ctx={type:'simulated',id,token,request},at=new Date(now).toISOString();
  const write=await createSparkReceipt({...ctx,at});
  // Propagation can deny create before any record exists. No automatic retry.
  if(write.status===401||write.status===403)return result(503,'not_configured');
  if(!write.ok&&write.status!==409)return result(503,'verify_manually',{id});
  const read=await loadSparkReceipt(ctx);
  if(read.status!=='found'||(write.ok&&read.at!==at))return result(503,'verify_manually',{id});
  return result(200,write.ok?'verified':'already_verified',{id,at:read.at,simulation:true});
 }catch{return result(503,'verify_manually',{id});}
}
