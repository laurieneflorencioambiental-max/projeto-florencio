import {randomUUID} from 'node:crypto';

export const sparkPreviewTarget=Object.freeze({
 project:'crm-grupo-florencio-whatsapp',
 database:'(default)',
 collection:'whatsapp-preview-connectivity',
});
const previewBranch='feat/whatsapp-embedded-signup';
const testProject='studio-4254367347-1a796';
const testAccount='crm-whatsapp@studio-4254367347-1a796.iam.gserviceaccount.com';
const targetName='projects/'+sparkPreviewTarget.project+'/databases/'+sparkPreviewTarget.database+'/documents/'+sparkPreviewTarget.collection;
const base='https://firestore.googleapis.com/v1/'+targetName;
const value='synthetic-whatsapp-preview';
const updateTimeFormat=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;
export function canRunSparkPreviewProbe(env={}){
 return env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF===previewBranch
  &&env.WHATSAPP_SPARK_PROBE_ENABLED==='true'&&env.WHATSAPP_FIRESTORE_PROJECT_ID===testProject
  &&env.WHATSAPP_FIRESTORE_CLIENT_EMAIL===testAccount;
}
/** The source credential is reused, but all storage operations are pinned to the empty Spark database. */
export async function runSparkPreviewProbe({env,accessToken,request=fetch}){
 if(!canRunSparkPreviewProbe(env))return {status:'disabled'};
 if(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken))return {status:'unavailable'};
 const id='probe-'+randomUUID(),name=targetName+'/'+id,documentUrl=base+'/'+id;
 const call=(url,options)=>request(url,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'}});
 let created;
 try{
  const response=await call(base+'?documentId='+id,{method:'POST',body:JSON.stringify({fields:{probe:{stringValue:value}}})});
  if(response.status===403)return {status:'iam_required'};
  if(!response.ok)return {status:'unavailable'};
  created=await response.json();
 }catch{return {status:'unavailable'};}
 // Remove only the exact synthetic document we just created and only if it has not changed.
 if(created?.name!==name||typeof created.updateTime!=='string'||!updateTimeFormat.test(created.updateTime))return {status:'cleanup_unconfirmed'};
 let verified=false,removed=false;
 try{
  const response=await call(documentUrl+'?mask.fieldPaths=probe',{method:'GET'});
  const doc=response.ok?await response.json():null;
  verified=doc?.name===name&&doc?.updateTime===created.updateTime&&doc?.fields?.probe?.stringValue===value;
 }catch{}finally{
  try{
   const response=await call(documentUrl+'?currentDocument.updateTime='+encodeURIComponent(created.updateTime),{method:'DELETE'});
   removed=response.ok;
  }catch{}
 }
 if(!removed)return {status:'cleanup_unconfirmed'};
 return verified?{status:'passed',...sparkPreviewTarget}:{status:'verification_failed'};
}
