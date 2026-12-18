export function canReadSparkInbox(env?: Record<string, string | undefined>): boolean;
export function readSparkInbox(input:{
 env:Record<string,string|undefined>;
 oidc:string|null;
 selected?:string|null;
 request?:typeof fetch;
}):Promise<{code:number;body:{status:string;source?:'spark';conversations?:{id:string;label:string}[];selectedId?:string;messages?:{id:string;text:string}[]}}>;
