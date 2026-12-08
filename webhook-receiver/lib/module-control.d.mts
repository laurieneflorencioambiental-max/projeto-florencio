export type ModuleControl={enabled:boolean;revision:number;updateTime:string|null};
export function readModuleControl(project:string,token:string,request?:typeof fetch):Promise<ModuleControl>;
export function writeModuleControl(project:string,token:string,enabled:boolean,expectedRevision:number,request?:typeof fetch):Promise<{enabled:boolean;revision:number}>;
