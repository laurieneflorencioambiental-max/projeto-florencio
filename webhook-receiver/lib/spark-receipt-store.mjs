import {sparkProject,sparkRequest} from './spark-identity.mjs';

// Private storage adapter, shared by signed messages and the synthetic diagnostic.
// It never derives a location, marker type or field name from user input.
const types=Object.freeze({
 meta:{collection:'whatsapp-spark-recebimento',kind:'meta_sandbox_message'},
 simulated:{collection:'whatsapp-spark-recebimento-simulado',kind:'simulated_receipt'},
});
const origin='https://firestore.googleapis.com/v1/';
function location(type,id){
 if(!Object.hasOwn(types,type)||!/^(?:run-[a-f0-9]{12}|sim-[a-f0-9]{24})$/.test(id)||
    (type==='meta')!==id.startsWith('run-'))throw Error('invalid_receipt');
 const c=types[type];
 const collection='projects/'+sparkProject+'/databases/(default)/documents/'+c.collection;
 return {collection,name:collection+'/'+id,kind:c.kind};
}
export async function createSparkReceipt({type,id,token,at,request=fetch}){
 const {collection,kind}=location(type,id);
 return sparkRequest(request,origin+collection+'?documentId='+encodeURIComponent(id),{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({fields:{kind:{stringValue:kind},receivedAt:{timestampValue:at}}}),
 });
}
export async function loadSparkReceipt({type,id,token,request=fetch}){
 const {name,kind}=location(type,id);
 const r=await sparkRequest(request,origin+name+'?mask.fieldPaths=kind&mask.fieldPaths=receivedAt',{
  method:'GET',headers:{Authorization:'Bearer '+token},
 });
 if(r.status===404)return {status:'missing'};
 if(!r.ok)return {status:'unavailable'};
 const d=await r.json(),at=d?.fields?.receivedAt?.timestampValue;
 if(d?.name!==name||d?.fields?.kind?.stringValue!==kind||typeof at!=='string'||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(at)||!Number.isFinite(Date.parse(at)))return {status:'unavailable'};
 return {status:'found',at:new Date(at).toISOString()};
}
