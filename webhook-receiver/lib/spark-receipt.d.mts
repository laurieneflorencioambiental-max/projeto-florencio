type Runtime = {env:Record<string,string|undefined>;request?:typeof fetch;now?:number};
export function handleSparkReceipt(req:Request, options:Runtime):Promise<Response>;
export function readSparkReceipt(options:Runtime & {oidc:string|null}):Promise<{code:number;body:{status:string;run?:string;at?:string}}>;
