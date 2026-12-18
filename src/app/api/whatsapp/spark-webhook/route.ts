import {handleSparkReceipt} from '../../../../../webhook-receiver/lib/spark-receipt.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export function GET(request:Request){return handleSparkReceipt(request,{env:process.env});}
export function POST(request:Request){return handleSparkReceipt(request,{env:process.env});}
