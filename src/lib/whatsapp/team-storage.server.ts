import 'server-only';
import {getTestStorageContext} from './storage.server';
import {readTestMembers,validateTestMembers,type TestMember,type TeamAvailability} from '../../../webhook-receiver/lib/training.mjs';
export type MembersVersion={members:TestMember[];revision:number};
export async function getTeamMembers(request:typeof fetch=fetch):Promise<MembersVersion>{
  const {project,token}=await getTestStorageContext(request);
  const {members,revision}=await readTestMembers(project,token,request);
  return {members,revision};
}
async function writeMembers(members:TestMember[],current:Awaited<ReturnType<typeof readTestMembers>>,project:string,token:string,request:typeof fetch):Promise<MembersVersion>{
  const revision=current.revision+1,fields={environment:{stringValue:'test'},revision:{integerValue:String(revision)},membersJson:{stringValue:JSON.stringify(members)}};
  const url=new URL('https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-team'+(current.updateTime?'/members':''));
  if(current.updateTime){url.searchParams.set('currentDocument.updateTime',current.updateTime);for(const name of Object.keys(fields))url.searchParams.append('updateMask.fieldPaths',name);}
  else url.searchParams.set('documentId','members');
  const response=await request(url,{method:current.updateTime?'PATCH':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({fields}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if([409,412].includes(response.status))throw Error('MEMBERS_CONFLICT');
  if(!response.ok)throw Error('MEMBERS_UNAVAILABLE');
  return {members,revision};
}
export async function saveTeamMembers(value:unknown,expectedRevision:number,request:typeof fetch=fetch):Promise<MembersVersion>{
  const members=validateTestMembers(value),{project,token}=await getTestStorageContext(request);
  const current=await readTestMembers(project,token,request);
  if(current.revision!==expectedRevision)throw Error('MEMBERS_CONFLICT');
  return writeMembers(members,current,project,token,request);
}
export async function setMyAvailability(uid:string,availability:TeamAvailability,request:typeof fetch=fetch):Promise<TestMember>{
  if(!['available','busy','unavailable'].includes(availability))throw Error('MEMBERS_INVALID');
  const {project,token}=await getTestStorageContext(request),current=await readTestMembers(project,token,request);
  const member=current.members.find(m=>m.uid===uid);
  if(!member)throw Error('MEMBERS_FORBIDDEN');
  const next={...member,availability};
  await writeMembers(current.members.map(m=>m.uid===uid?next:m),current,project,token,request);
  return next;
}
