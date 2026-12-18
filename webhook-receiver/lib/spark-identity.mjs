export const sparkProject='crm-grupo-florencio-whatsapp';
const audience='//iam.googleapis.com/projects/970761014769/locations/global/workloadIdentityPools/vercel-spark-inbox/providers/preview';
const account=Object.freeze({reader:'crm-spark-inbox-reader',ingress:'crm-spark-test-ingress'});
const tokenType='urn:ietf:params:oauth:token-type:';
const validToken=v=>typeof v==='string'&&v.length>0&&v.length<=16384&&!/\s/.test(v);

export function sparkRequest(request,url,options){
 return request(url,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
}

// Vercel's short-lived workload identity is verified by Google STS; the caller
// cannot select an audience, cloud project, impersonation URL or OAuth scope.
export async function getSparkAccess(oidc,kind,request=fetch){
 if(!Object.hasOwn(account,kind)||!validToken(oidc)||!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(oidc))return null;
 async function post(url,body,token){
  const response=await sparkRequest(request,url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  return response.ok?response.json():null;
 }
 const federation=await post('https://sts.googleapis.com/v1/token',{
  audience,grantType:'urn:ietf:params:oauth:grant-type:token-exchange',
  requestedTokenType:tokenType+'access_token',subjectTokenType:tokenType+'jwt',
  scope:'https://www.googleapis.com/auth/cloud-platform',subjectToken:oidc,
 });
 if(!validToken(federation?.access_token))return null;
 const identityUrl='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+account[kind]+'@'+sparkProject+'.iam.gserviceaccount.com:generateAccessToken';
 const access=await post(identityUrl,{scope:['https://www.googleapis.com/auth/datastore'],lifetime:'600s'},federation.access_token);
 return validToken(access?.accessToken)?access.accessToken:null;
}
