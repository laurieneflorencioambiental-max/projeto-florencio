import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {productionPreflight} from '../lib/production-preflight.mjs';
const key=()=>randomBytes(32).toString('base64');
const base={
 WHATSAPP_LIVE_ENABLED:'false',WHATSAPP_LIVE_FIRESTORE_PROJECT_ID:'synthetic-project',
 WHATSAPP_LIVE_FIRESTORE_DATABASE_ID:'crm-whatsapp-live',
 WHATSAPP_LIVE_FIRESTORE_CLIENT_EMAIL:'crm-live@synthetic-project.iam.gserviceaccount.com',
 WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'}),
 WHATSAPP_LIVE_BRIDGE_KEY:randomBytes(32).toString('hex'),WHATSAPP_LIVE_CONVERSATION_KEY:key(),WHATSAPP_LIVE_BUDGET_KEY:key(),WHATSAPP_LIVE_CONTACT_KEY:key(),WHATSAPP_LIVE_DELIVERY_KEY:key(),
 WHATSAPP_LIVE_INBOUND_ENABLED:'false',WHATSAPP_LIVE_ROUND_ROBIN_ENABLED:'false',WHATSAPP_LIVE_HISTORY_IMPORT:'false',WHATSAPP_LIVE_MEDIA_STORAGE:'false',WHATSAPP_LIVE_STORE_MESSAGE_BODY:'false',
 WHATSAPP_LIVE_TEMPLATES_ENABLED:'false',WHATSAPP_LIVE_AUTOREPLY_ENABLED:'false',WHATSAPP_LIVE_N8N_FORWARD_ENABLED:'false',
 WHATSAPP_LIVE_MAX_MONTHLY_ATTEMPTS:'900',WHATSAPP_LIVE_BILLING_TIMEZONE:'America/Sao_Paulo',
 WHATSAPP_LIVE_META_APP_SECRET:randomBytes(16).toString('hex'),WHATSAPP_LIVE_GRAPH_VERSION:'v27.0',
};
const crm={...base,WHATSAPP_LIVE_CRM_ORIGIN:'https://crm.grupoflorencio.com.br',
 WHATSAPP_LIVE_ADMIN_UIDS:'fake_admin',WHATSAPP_LIVE_META_APP_ID:'111111111111111',
 WHATSAPP_LIVE_META_SIGNUP_CONFIG_ID:'222222222222222',WHATSAPP_LIVE_SIGNUP_STATE_KEY:key(),
 WHATSAPP_LIVE_TOKEN_ENCRYPTION_KEY:key(),WHATSAPP_LIVE_EXPECTED_PHONE_DIGITS:'12025550101'};
const {WHATSAPP_LIVE_FIRESTORE_PROJECT_ID,WHATSAPP_LIVE_FIRESTORE_DATABASE_ID,WHATSAPP_LIVE_FIRESTORE_CLIENT_EMAIL,WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY,...receiverBase}=base;
const receiver={...receiverBase,GCP_PROJECT_ID:'studio-4254367347-1a796',GCP_PROJECT_NUMBER:'815408673372',GCP_SERVICE_ACCOUNT_EMAIL:'crm-whatsapp-live@studio-4254367347-1a796.iam.gserviceaccount.com',GCP_WORKLOAD_IDENTITY_POOL_ID:'crm-whatsapp-live-vercel',GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID:'vercel-crm-whatsapp-live',GCP_AUDIENCE:'https://iam.googleapis.com/projects/815408673372/locations/global/workloadIdentityPools/crm-whatsapp-live-vercel/providers/vercel-crm-whatsapp-live',FIRESTORE_DATABASE_ID:'crm-whatsapp-live',VERCEL_ENV:'production',WHATSAPP_LIVE_WEBHOOK_VERIFY_TOKEN:randomBytes(32).toString('base64url'),
 WHATSAPP_LIVE_WABA_ID:'333333333333333',WHATSAPP_LIVE_PHONE_NUMBER_ID:'444444444444444',WHATSAPP_LIVE_ACCESS_TOKEN:randomBytes(32).toString('base64url')};
test('empty configuration is incomplete and cannot activate',()=>{
 for(const role of ['crm','receiver']){const r=productionPreflight(role);assert.equal(r.configurationValid,false);assert.equal(r.activationAllowed,false);assert(r.missing.length>10);}
});
test('structurally valid isolated synthetic configuration still cannot activate',()=>{
 for(const [role,env] of [['crm',crm],['receiver',receiver]]){const r=productionPreflight(role,env);assert.equal(r.configurationValid,true);assert.equal(r.activationAllowed,false);assert(r.remainingGates.includes('explicit_production_approval_required'));for(const k of ['WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY','WHATSAPP_LIVE_META_APP_SECRET','WHATSAPP_LIVE_BRIDGE_KEY','WHATSAPP_LIVE_BUDGET_KEY'])if(env[k])assert(!JSON.stringify(r).includes(env[k]));}
});
test('reject production enabled, legacy databases, pilot assets, automated or paid campaign configuration',()=>{
 for(const [k,v] of [['WHATSAPP_LIVE_ENABLED','true'],['FIRESTORE_DATABASE_ID','(default)'],['FIRESTORE_DATABASE_ID','crm-whatsapp'],['WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY','fixture-not-a-key'],['VERCEL_ENV','preview'],['WHATSAPP_LIVE_WABA_ID','1177893114843156'],['WHATSAPP_LIVE_PHONE_NUMBER_ID','1432881259912328'],['WHATSAPP_LIVE_INBOUND_ENABLED','true'],['WHATSAPP_LIVE_ROUND_ROBIN_ENABLED','true'],['WHATSAPP_LIVE_HISTORY_IMPORT','true'],['WHATSAPP_LIVE_STORE_MESSAGE_BODY','true'],['WHATSAPP_LIVE_TEMPLATES_ENABLED','true'],['WHATSAPP_LIVE_AUTOREPLY_ENABLED','true'],['WHATSAPP_LIVE_MAX_MONTHLY_ATTEMPTS','1001']]){
  const r=productionPreflight('receiver',{...receiver,[k]:v});assert.equal(r.configurationValid,false,k);assert(r.invalid.includes(k),k);assert.equal(r.activationAllowed,false);
 }
});
test('reject incorrect origin, test identities, test credentials and key reuse',()=>{
 const invalid={...crm,WHATSAPP_LIVE_CRM_ORIGIN:'https://preview.example.test',WHATSAPP_LIVE_ADMIN_UIDS:'testauth_fake',WHATSAPP_TEST_ACCESS_TOKEN:'fixture-only',WHATSAPP_LIVE_TOKEN_ENCRYPTION_KEY:crm.WHATSAPP_LIVE_SIGNUP_STATE_KEY};
 const r=productionPreflight('crm',invalid);assert.equal(r.configurationValid,false);assert(r.invalid.includes('WHATSAPP_LIVE_CRM_ORIGIN'));assert(r.invalid.includes('WHATSAPP_LIVE_ADMIN_UIDS'));assert(r.invalid.includes('WHATSAPP_LIVE_DISTINCT_CRYPTO_KEYS'));assert.deepEqual(r.prohibited,['WHATSAPP_TEST_ACCESS_TOKEN']);assert(!JSON.stringify(r).includes(invalid.WHATSAPP_TEST_ACCESS_TOKEN));
});

