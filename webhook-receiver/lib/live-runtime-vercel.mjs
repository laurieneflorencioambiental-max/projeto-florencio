import {getVercelOidcToken} from '@vercel/oidc';
import {ExternalAccountClient} from 'google-auth-library';
import {createPreparedLiveRuntime,disabledLiveReceiver} from './live-runtime-oidc.mjs';

// Server-side adapter for the isolated Vercel receiver. No credentials are read
// during module import. The public routes remain disabled; only future approved
// internal entry points may instantiate the prepared runtime.
export function createVercelPreparedRuntime(env=process.env){
 return createPreparedLiveRuntime({env,getOidcToken:getVercelOidcToken,externalAccountFactory:cfg=>ExternalAccountClient.fromJSON(cfg),fetchImpl:fetch});
}
export {disabledLiveReceiver};
