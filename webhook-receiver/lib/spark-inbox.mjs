const project='crm-grupo-florencio-whatsapp';
const subjectType='urn:ietf:params:oauth:token-type:';
const audience='//iam.googleapis.com/projects/970761014769/locations/global/workloadIdentityPools/vercel-spark-inbox/providers/preview';
const identityUrl='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/crm-spark-inbox-reader@'+project+'.iam.gserviceaccount.com:generateAccessToken';
const path='projects/'+project+'/databases/(default)/documents/whatsapp-spark-inbox-homologacao';
const fixtures=Object.freeze({
 'sim-comercial':{id:'sim-comercial',label:'Comercial · teste',scenario:'commercial-v1',message:'Gostaria de conhecer os planos de teste.'},
 'sim-agendamento':{id:'sim-agendamento',label:'Agendamento · teste',scenario:'schedule-v1',message:'Gostaria de simular um agendamento.'},
});
const known=id=>typeof id==='string'&&Object.hasOwn(fixtures,id);
const result=(code,status)=>({code,body:{status}});
const authToken=v=>typeof v==='string'&&v.length>0&&v.length<=16384&&!/\s/.test(v);
export function canReadSparkInbox(env={}){
 return env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='feat/whatsapp-embedded-signup';
}

// Receives the Vercel-issued request token, never the CRM user's ID token.
// Only Google exchanges/verifies it. There is no legacy storage fallback.
export async function readSparkInbox({env,oidc,selected=null,request=fetch}){
 if(!canReadSparkInbox(env))return result(404,'disabled');
 if(selected!==null&&!known(selected))return result(404,'invalid_conversation');
 if(!authToken(oidc)||!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(oidc))return result(503,'not_configured');
 const call=(url,options)=>request(url,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
 async function post(url,payload,token){
  const response=await call(url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(payload)});
  return response.ok?response.json():null;
 }
 try{
  const federation=await post('https://sts.googleapis.com/v1/token',{
   audience,grantType:'urn:ietf:params:oauth:grant-type:token-exchange',
   requestedTokenType:subjectType+'access_token',subjectTokenType:subjectType+'jwt',
   scope:'https://www.googleapis.com/auth/cloud-platform',subjectToken:oidc,
  });
  if(!authToken(federation?.access_token))return result(503,'not_configured');
  const access=await post(identityUrl,{scope:['https://www.googleapis.com/auth/datastore'],lifetime:'600s'},federation.access_token);
  if(!authToken(access?.accessToken))return result(503,'not_configured');
  const name=path+'/'+(selected??'catalog-v1');
  const response=await call('https://firestore.googleapis.com/v1/'+name+'?mask.fieldPaths=scenario',{
   method:'GET',headers:{Authorization:'Bearer '+access.accessToken},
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
