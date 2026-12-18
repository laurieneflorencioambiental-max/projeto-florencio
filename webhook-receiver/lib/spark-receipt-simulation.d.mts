export function simulateSparkReceipt(options:{
 env:Record<string,string|undefined>;oidc:string|null;request?:typeof fetch;now?:number;
}):Promise<{code:number;body:{status:string;id?:string;at?:string;simulation?:boolean}}>;
