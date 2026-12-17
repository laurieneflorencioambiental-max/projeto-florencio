type ProbeEnvironment=Record<string,string|undefined>;
type ProbeStatus='disabled'|'unavailable'|'iam_required'|'cleanup_unconfirmed'|'verification_failed';
export const sparkPreviewTarget:Readonly<{project:string;database:string;collection:string}>;
export function canRunSparkPreviewProbe(env?:ProbeEnvironment):boolean;
export function runSparkPreviewProbe(options:{env:ProbeEnvironment;accessToken:string;request?:typeof fetch}):Promise<{status:ProbeStatus}|{status:'passed';project:string;database:string;collection:string}>;
