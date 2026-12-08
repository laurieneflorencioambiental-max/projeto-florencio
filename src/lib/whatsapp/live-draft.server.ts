import 'server-only';
import {requireWhatsAppIdentity} from './admin.server';
import {createAuthenticatedStagedGateway,type StagedGatewayOptions} from '../../../webhook-receiver/lib/authenticated-staged-gateway.mjs';

// Preview-only internal composition. No API route is registered. The identity
// comes from Firebase verification, never the request body. No live transport.
export function createAuthenticatedLiveDraftHandler(options:Omit<StagedGatewayOptions,'verifyIdentity'|'expectedOrigin'>){
 const origin=process.env.WHATSAPP_SIGNUP_ORIGIN;
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feat/whatsapp-embedded-signup'||!origin)throw Error('LIVE_DRAFT_DISABLED');
 return createAuthenticatedStagedGateway({...options,expectedOrigin:origin,verifyIdentity:authorization=>requireWhatsAppIdentity(authorization)});
}
