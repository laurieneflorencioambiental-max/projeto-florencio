import {productionPreflight} from '../webhook-receiver/lib/production-preflight.mjs';
const role=process.argv[2];
if(!['crm','receiver'].includes(role)){console.error('Uso: node scripts/whatsapp-production-preflight.mjs crm|receiver');process.exitCode=2;}
else{const result=productionPreflight(role,process.env);console.log(JSON.stringify(result,null,2));if(!result.configurationValid)process.exitCode=1;}
