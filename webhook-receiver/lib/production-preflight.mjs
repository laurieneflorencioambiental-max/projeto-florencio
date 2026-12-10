/**
 * Dry-run contract for future production deployment. Never sends messages,
 * reads customer data, calls external services, or enables live operations.
 * Values are validated locally and never returned or printed.
 */
import {inspectLiveOidcConfiguration} from './live-runtime-oidc.mjs';
const roles=['crm','receiver'];
const TEST_ASSETS=new Set(['1177893114843156','1432881259912328','15551532839']);
const LIVE_ORIGIN='https://crm.grupoflorencio.com.br';
const LIVE_DB='crm-whatsapp-live';
const TEST_ACCOUNT='crm-whatsapp@studio-4254367347-1a796.iam.gserviceaccount.com';
const common=[
 'WHATSAPP_LIVE_ENABLED',
 'WHATSAPP_LIVE_BRIDGE_KEY','WHATSAPP_LIVE_CONVERSATION_KEY','WHATSAPP_LIVE_BUDGET_KEY','WHATSAPP_LIVE_CONTACT_KEY','WHATSAPP_LIVE_DELIVERY_KEY',
 'WHATSAPP_LIVE_INBOUND_ENABLED','WHATSAPP_LIVE_ROUND_ROBIN_ENABLED','WHATSAPP_LIVE_HISTORY_IMPORT','WHATSAPP_LIVE_MEDIA_STORAGE',
 'WHATSAPP_LIVE_STORE_MESSAGE_BODY','WHATSAPP_LIVE_TEMPLATES_ENABLED',
 'WHATSAPP_LIVE_AUTOREPLY_ENABLED','WHATSAPP_LIVE_N8N_FORWARD_ENABLED',
 'WHATSAPP_LIVE_MAX_MONTHLY_ATTEMPTS','WHATSAPP_LIVE_BILLING_TIMEZONE',
];
const crm=[
 'WHATSAPP_LIVE_FIRESTORE_PROJECT_ID','WHATSAPP_LIVE_FIRESTORE_DATABASE_ID',
 'WHATSAPP_LIVE_FIRESTORE_CLIENT_EMAIL','WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY',
 'WHATSAPP_LIVE_CRM_ORIGIN','WHATSAPP_LIVE_ADMIN_UIDS',
 'WHATSAPP_LIVE_META_APP_ID','WHATSAPP_LIVE_META_APP_SECRET',
 'WHATSAPP_LIVE_META_SIGNUP_CONFIG_ID','WHATSAPP_LIVE_GRAPH_VERSION',
 'WHATSAPP_LIVE_SIGNUP_STATE_KEY','WHATSAPP_LIVE_TOKEN_ENCRYPTION_KEY',
 'WHATSAPP_LIVE_EXPECTED_PHONE_DIGITS',
];
const receiver=[
 'WHATSAPP_LIVE_META_APP_SECRET','WHATSAPP_LIVE_GRAPH_VERSION',
 'WHATSAPP_LIVE_WEBHOOK_VERIFY_TOKEN','WHATSAPP_LIVE_WABA_ID',
 'WHATSAPP_LIVE_PHONE_NUMBER_ID','WHATSAPP_LIVE_ACCESS_TOKEN',
];
const oidcKeys=['GCP_PROJECT_ID','GCP_PROJECT_NUMBER','GCP_SERVICE_ACCOUNT_EMAIL','GCP_WORKLOAD_IDENTITY_POOL_ID','GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID','GCP_AUDIENCE','FIRESTORE_DATABASE_ID','VERCEL_ENV'];
const literalFalse=common.filter(k=>/(?:ENABLED|IMPORT|STORAGE|STORE_MESSAGE_BODY)$/.test(k));
function text(env,k){return typeof env[k]==='string'?env[k].trim():'';}
function b64Key(value){
 if(!/^[A-Za-z0-9+/]{43}=$/.test(value))return false;
 const data=Buffer.from(value,'base64');return data.length===32&&!data.every(v=>v===data[0])&&data.toString('base64')===value;
}
function checkValue(key,value){
 if(literalFalse.includes(key))return value==='false';
 if(key==='WHATSAPP_LIVE_CRM_ORIGIN')return value===LIVE_ORIGIN;
 if(key==='WHATSAPP_LIVE_FIRESTORE_DATABASE_ID')return value===LIVE_DB;
 if(key==='WHATSAPP_LIVE_FIRESTORE_PROJECT_ID')return /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value);
 if(key==='WHATSAPP_LIVE_FIRESTORE_CLIENT_EMAIL')return value!==TEST_ACCOUNT&&/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(value);
 if(key==='WHATSAPP_LIVE_FIRESTORE_PRIVATE_KEY')return /^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----$/.test(value.replace(/\\n/g,'\n'));
 if(key==='WHATSAPP_LIVE_ADMIN_UIDS')return value.split(',').every(v=>/^[A-Za-z0-9_-]{1,128}$/.test(v.trim())&&!v.trim().startsWith('testauth_'));
 if(/(?:WABA_ID|PHONE_NUMBER_ID|META_APP_ID|META_SIGNUP_CONFIG_ID)$/.test(key))return /^\d{6,30}$/.test(value)&&!TEST_ASSETS.has(value);
 if(key==='WHATSAPP_LIVE_EXPECTED_PHONE_DIGITS')return /^\d{10,15}$/.test(value)&&!TEST_ASSETS.has(value);
 if(key==='WHATSAPP_LIVE_GRAPH_VERSION')return /^v\d{1,2}\.\d+$/.test(value);
 if(key==='WHATSAPP_LIVE_MAX_MONTHLY_ATTEMPTS')return /^[1-9]\d{0,2}$/.test(value)&&Number(value)<=900;
 if(key==='WHATSAPP_LIVE_BILLING_TIMEZONE')return value==='America/Sao_Paulo';
 if(/(?:DELIVERY_KEY|CONTACT_KEY|BUDGET_KEY|CONVERSATION_KEY|SIGNUP_STATE_KEY|TOKEN_ENCRYPTION_KEY)$/.test(key))return b64Key(value);
 if(key==='WHATSAPP_LIVE_BRIDGE_KEY')return /^[a-f0-9]{64}$/.test(value)&&new Set(value).size>6;
 if(key==='WHATSAPP_LIVE_META_APP_SECRET')return /^[a-f0-9]{32}$/i.test(value)&&new Set(value.toLowerCase()).size>6;
 if(key==='WHATSAPP_LIVE_WEBHOOK_VERIFY_TOKEN')return /^[A-Za-z0-9_-]{32,128}$/.test(value)&&new Set(value).size>6;
 if(key==='WHATSAPP_LIVE_ACCESS_TOKEN')return value.length>=32&&!/\s/.test(value)&&new Set(value).size>6;
 return false;
}
/**
 * Structural check only; no evidence of eligibility, valid credentials,
 * IAM, prices, verified tenancy or operational approval is inferred.
 */
export function productionPreflight(role,env={}){
 if(!roles.includes(role))throw Error('INVALID_PREFLIGHT_ROLE');
 const keys=[...new Set([...common,...(role==='crm'?crm:receiver)])];
 const missing=[],invalid=[];
 for(const key of keys){const value=text(env,key);if(!value)missing.push(key);else if(!checkValue(key,value))invalid.push(key);}
 if(role==='receiver'){
  const identity=inspectLiveOidcConfiguration(env);
  for(const key of oidcKeys)if(!text(env,key))missing.push(key);
  for(const key of identity.invalid)if(!missing.includes(key)&&!invalid.includes(key))invalid.push(key);
 }
 const prohibited=[];
 // Prevent mixing the known pilot flags/credentials with the future live profile.
 for(const key of Object.keys(env))if(key.startsWith('WHATSAPP_TEST_')&&text(env,key))prohibited.push(key);
 if(text(env,'WHATSAPP_WEBHOOK_TEST_ENABLED')==='true')prohibited.push('WHATSAPP_WEBHOOK_TEST_ENABLED');
 // Different functions should not reuse the same signing/encryption key.
 const sensitiveKeys=['WHATSAPP_LIVE_DELIVERY_KEY','WHATSAPP_LIVE_CONTACT_KEY','WHATSAPP_LIVE_BUDGET_KEY','WHATSAPP_LIVE_CONVERSATION_KEY','WHATSAPP_LIVE_SIGNUP_STATE_KEY','WHATSAPP_LIVE_TOKEN_ENCRYPTION_KEY'].filter(k=>text(env,k));
 if(new Set(sensitiveKeys.map(k=>text(env,k))).size!==sensitiveKeys.length)invalid.push('WHATSAPP_LIVE_DISTINCT_CRYPTO_KEYS');
 const project=text(env,'WHATSAPP_LIVE_FIRESTORE_PROJECT_ID'),account=text(env,'WHATSAPP_LIVE_FIRESTORE_CLIENT_EMAIL');
 if(role==='crm'&&project&&account&&!account.endsWith('@'+project+'.iam.gserviceaccount.com'))invalid.push('WHATSAPP_LIVE_FIRESTORE_ACCOUNT_PROJECT');
 return {role,configurationValid:missing.length===0&&invalid.length===0&&prohibited.length===0,
  activationAllowed:false,missing,invalid,prohibited,remainingGates:['production_transport_not_activated','runtime_credential_and_send_policy_not_e2e_verified','meta_eligibility_and_billing_not_verified','atomic_send_budget_not_integrated_live','real_two_contact_pilot_not_validated','explicit_production_approval_required']};
}

