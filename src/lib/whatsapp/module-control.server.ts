import 'server-only';
import {getTestStorageContext} from './storage.server';
import {readModuleControl,writeModuleControl} from '../../../webhook-receiver/lib/module-control.mjs';
export async function getModuleControl(request:typeof fetch=fetch){
 const {project,token}=await getTestStorageContext(request),{enabled,revision}=await readModuleControl(project,token,request);
 return {enabled,revision};
}
export async function setModuleControl(enabled:boolean,revision:number,request:typeof fetch=fetch){
 const {project,token}=await getTestStorageContext(request),result=await writeModuleControl(project,token,enabled,revision,request);
 return {enabled:result.enabled,revision:result.revision};
}
export async function requireModuleEnabled(request:typeof fetch=fetch){
 if(!(await getModuleControl(request)).enabled)throw Error('MODULE_DISABLED');
}
