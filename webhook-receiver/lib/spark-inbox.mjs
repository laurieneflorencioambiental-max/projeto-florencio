import {getSparkAccess,sparkProject,sparkRequest} from './spark-identity.mjs';
const path='projects/'+sparkProject+'/databases/(default)/documents/whatsapp-spark-inbox-homologacao';
const fixtures=Object.freeze({
 'sim-comercial':{id:'sim-comercial',label:'Comercial · teste',scenario:'commercial-v1',message:'Gostaria de conhecer os planos de teste.'},
 'sim-agendamento':{id:'sim-agendamento',label:'Agendamento · teste',scenario:'schedule-v1',message:'Gostaria de simular um agendamento.'},
});
const known=id=>typeof id==='string'&&Object.hasOwn(fixtures,id);
const result=(code,status)=>({code,body:{status}});
export function canReadSparkInbox(env={}){
 return env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='feat/whatsapp-embedded-signup';
}

// Receives the Vercel-issued request token, never the CRM user's ID token.
// Only Google exchanges/verifies it. There is no legacy storage fallback.
export async function readSparkInbox({env,oidc,selected=null,request=fetch}){
 if(!canReadSparkInbox(env))return result(404,'disabled');
 if(selected!==null&&!known(selected))return result(404,'invalid_conversation');
 try{
  const accessToken=await getSparkAccess(oidc,'reader',request);
  if(!accessToken)return result(503,'not_configured');
  const name=path+'/'+(selected??'catalog-v1');
  const response=await sparkRequest(request,'https://firestore.googleapis.com/v1/'+name+'?mask.fieldPaths=scenario',{
   method:'GET',headers:{Authorization:'Bearer '+accessToken},
  });
  if(response.status===404)return result(503,'fixtures_missing');
  if(response.status===401||response.status===403)return result(503,'not_configured');
  if(!response.ok)return result(503,'unavailable');
  const doc=await response.json();
  // Never return arbitrary database text or a mismatched document to the UI.
  const fixture=selected===null?null:fixtures[selected];
  if(doc?.name!==name||doc?.fields?.scenario?.stringValue!==(fixture?.scenario??'catalog-v1'))return result(503,'unavailable');
  if(!fixture)return {code:200,body:{status:'ready',source:'spark',conversations:Object.values(fixtures).map(({id,label})=>({id,label}))}};
  return {code:200,body:{status:'ready',source:'spark',selectedId:fixture.id,messages:[{id:fixture.scenario,text:fixture.message}]}};
 }catch{return result(503,'unavailable');}
}
