// Shared test-only module control; a missing document preserves existing behavior.
// Other storage failures and malformed values fail closed.
const base=project=>'https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-control';
const auth=token=>({Authorization:'Bearer '+token,'Content-Type':'application/json'});
export async function readModuleControl(project,token,request=fetch){
 const response=await request(base(project)+'/module',{headers:auth(token),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
 if(response.status===404)return {enabled:true,revision:0,updateTime:null};
 if(!response.ok)throw Error('MODULE_UNAVAILABLE');
 const doc=await response.json(),f=doc.fields??{},enabled=f.enabled?.booleanValue,revision=Number(f.revision?.integerValue);
 if(f.environment?.stringValue!=='test'||typeof enabled!=='boolean'||!Number.isSafeInteger(revision)||revision<1||typeof doc.updateTime!=='string'||!doc.updateTime)throw Error('MODULE_UNAVAILABLE');
 return {enabled,revision,updateTime:doc.updateTime};
}
export async function writeModuleControl(project,token,enabled,expectedRevision,request=fetch){
 if(typeof enabled!=='boolean'||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)throw Error('MODULE_INVALID');
 const current=await readModuleControl(project,token,request);
 if(current.revision!==expectedRevision)throw Error('MODULE_CONFLICT');
 if(current.enabled===enabled)return current;
 const revision=current.revision+1,fields={environment:{stringValue:'test'},enabled:{booleanValue:enabled},revision:{integerValue:String(revision)}};
 const url=new URL(base(project)+(current.updateTime?'/module':''));
 if(current.updateTime){url.searchParams.set('currentDocument.updateTime',current.updateTime);for(const field of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',field);}
 else url.searchParams.set('documentId','module');
 const response=await request(url,{method:current.updateTime?'PATCH':'POST',headers:auth(token),body:JSON.stringify({fields}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
 if([409,412].includes(response.status))throw Error('MODULE_CONFLICT');
 if(!response.ok)throw Error('MODULE_UNAVAILABLE');
 return {enabled,revision};
}
