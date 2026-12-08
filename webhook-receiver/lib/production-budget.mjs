import {createHmac} from 'node:crypto';

// Internal, server-side storage adapter. This module is not wired into any live route.
// The caller must authenticate and authorize the operation before calling it.
const DATABASE='crm-whatsapp-live';
const TEST_IDS=new Set(['1177893114843156','1432881259912328','15551532839']);
const requestIdRe=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const invalid=()=>{throw Error('BUDGET_INVALID');};
const unavailable=()=>{throw Error('BUDGET_UNAVAILABLE');};
const str=stringValue=>({stringValue});
const int=integerValue=>({integerValue:String(integerValue)});
function digest(secret,label,value){return createHmac('sha256',secret).update(label+':').update(value).digest('hex');}
export function validServiceRequestId(id){return typeof id==='string'&&requestIdRe.test(id);}
export function validLivePhoneId(id){return typeof id==='string'&&/^\d{6,30}$/.test(id)&&!TEST_IDS.has(id);}
export function validBudgetLimit(limit){return Number.isInteger(limit)&&limit>=1&&limit<=900;}
export function billingMonth(now){
 if(!Number.isFinite(now))return invalid();
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).formatToParts(new Date(now));
 return parts.find(v=>v.type==='year').value+'-'+parts.find(v=>v.type==='month').value;
}
function validatedKey(secret){
 if(typeof secret!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(secret))return invalid();
 const key=Buffer.from(secret,'base64');if(key.length!==32||key.toString('base64')!==secret||key.every(v=>v===key[0]))return invalid();
 return key;
}
function fieldsOk(doc,expected){
 const fields=doc?.fields;
 if(!fields||typeof doc.updateTime!=='string'||!doc.updateTime||fields.environment?.stringValue!=='live'||fields.schemaVersion?.integerValue!=='1')return false;
 return Object.entries(expected).every(([key,value])=>fields[key]?.stringValue===value);
}
function parseCount(doc,scope,period){
 if(!fieldsOk(doc,{scope,period}))return unavailable();
 const raw=doc.fields.attempts?.integerValue;
 if(typeof raw!=='string'||! /^(0|[1-9]\d{0,2})$/.test(raw)||Number(raw)>900)return unavailable();
 return Number(raw);
}
export function createBudgetStore({projectId,databaseId,accessToken,secret,request,clock=Date.now}){
 if(typeof projectId!=='string'||! /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||databaseId!==DATABASE||typeof accessToken!=='string'||!accessToken||typeof request!=='function'||typeof clock!=='function')return invalid();
 const key=validatedKey(secret);
 const root='projects/'+projectId+'/databases/'+DATABASE+'/documents';
 const base='https://firestore.googleapis.com/v1/'+root;
 const headers={Authorization:'Bearer '+accessToken,'Content-Type':'application/json'};
 async function read(path){
  let response;try{response=await request(base+'/'+path,{method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return unavailable();}
  if(response.status===404)return null;
  if(!response.ok)return unavailable();
  try{const doc=await response.json();if(!doc||typeof doc!=='object'||Array.isArray(doc))return unavailable();return doc;}catch{return unavailable();}
 }
 async function reserve({phoneNumberId,requestId,limit}){
  if(!validLivePhoneId(phoneNumberId)||!validServiceRequestId(requestId)||!validBudgetLimit(limit))return invalid();
  const scope=digest(key,'budget-phone',phoneNumberId);
  const attemptKey=digest(key,'budget-attempt',scope+':'+requestId.toLowerCase());
  const markerPath='whatsapp-live-send-reservations/'+attemptKey;
  // Global marker per official phone and request id; not scoped to month.
  // A duplicate after a month boundary cannot send again.
  for(let attempt=0;attempt<5;attempt++){
   const existing=await read(markerPath);
   if(existing){
    if(!fieldsOk(existing,{scope,kind:'send-reservation'})||! /^\d{4}-(0[1-9]|1[0-2])$/.test(existing.fields.period?.stringValue??''))return unavailable();
    return {reserved:false,reason:'duplicate'};
   }
   const period=billingMonth(clock());
   const counterPath='whatsapp-live-send-budget/'+scope+'_'+period;
   const counter=await read(counterPath);
   const count=counter?parseCount(counter,scope,period):0;
   if(count>=limit)return {reserved:false,reason:'limit_reached',period};
   // Do not reserve against a period that ended during the reads.
   if(billingMonth(clock())!==period)continue;
   const counterFields={environment:str('live'),schemaVersion:int(1),scope:str(scope),period:str(period),attempts:int(count+1)};
   const markerFields={environment:str('live'),schemaVersion:int(1),scope:str(scope),period:str(period),kind:str('send-reservation')};
   const writes=[
    {update:{name:root+'/'+counterPath,fields:counterFields},...(counter?{updateMask:{fieldPaths:Object.keys(counterFields)},currentDocument:{updateTime:counter.updateTime}}:{currentDocument:{exists:false}})},
    {update:{name:root+'/'+markerPath,fields:markerFields},currentDocument:{exists:false}}
   ];
   let response;
   try{response=await request(base+':commit',{method:'POST',headers,body:JSON.stringify({writes}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return unavailable();}
   if(response.ok)return {reserved:true,period,remaining:limit-count-1};
   if([409,412].includes(response.status))continue;
   if(response.status===400){
    let result;try{result=await response.json();}catch{return unavailable();}
    if(['ABORTED','FAILED_PRECONDITION','ALREADY_EXISTS'].includes(result?.error?.status))continue;
   }
   // An ambiguous transport or persistence result is never retried.
   return unavailable();
  }
  return {reserved:false,reason:'contention'};
 }
 return {reserve};
}
