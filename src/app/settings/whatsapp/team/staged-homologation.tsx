'use client';
import {useState} from 'react';
import type {User} from 'firebase/auth';
import {SparkInboxPanel} from './spark-inbox-panel';
import {SparkReceiptPanel} from './spark-receipt-panel';
const labels:Record<string,string>={roster:'Escala do setor',received:'Recebimento e abertura',rotation:'Rodízio de atendentes',isolation:'Isolamento das conversas',deduplication:'Envio sem duplicação',transfer:'Transferência e nova autorização',destination:'Destinatário correto',quota:'Bloqueio de limite',closed:'Encerramento',privacy:'Proteção dos dados'};
type Result={simulation:boolean;checks:{id:string;passed:boolean}[];passed:number;total:number};
export function StagedHomologation({user}:{user:User}){
 const [busy,setBusy]=useState(false),[result,setResult]=useState<Result|null>(null),[error,setError]=useState('');
 const [probeBusy,setProbeBusy]=useState(false),[probeStatus,setProbeStatus]=useState('');
 async function probe(){
  setProbeBusy(true);setProbeStatus('');
  try{
   const response=await fetch('/api/whatsapp/storage-probe',{method:'POST',headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store'});
   const data=await response.json();
   if(response.ok&&data.status==='passed'&&data.project==='crm-grupo-florencio-whatsapp'&&data.database==='(default)')setProbeStatus('Base Spark verificada: o registro fictício foi gravado, lido e removido.');
   else if(data.status==='iam_required')setProbeStatus('A conta técnica de testes ainda não tem acesso à base Spark.');
   else if(data.status==='cleanup_unconfirmed')setProbeStatus('Não foi possível confirmar a remoção do registro fictício. Confira o console antes de repetir.');
   else if(data.status==='disabled')setProbeStatus('Validação da base Spark ainda desativada neste deploy.');
   else setProbeStatus('A validação da base Spark não foi concluída.');
  }catch{setProbeStatus('Não foi possível verificar a base Spark.');}finally{setProbeBusy(false);}
 }
 async function run(){setBusy(true);setResult(null);setError('');try{
  const response=await fetch('/api/whatsapp/homologation',{method:'POST',headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store'});
  const data=await response.json();if(data.simulation===true&&Array.isArray(data.checks))setResult(data);else if(!response.ok){setError('Não foi possível executar a homologação de testes (HTTP '+response.status+').');return;}
  if(!response.ok)setError('A homologação não aprovou todos os cenários.');
 }catch{setError('Não foi possível executar a homologação de testes.');}finally{setBusy(false);}}
 return <section className="rounded-lg border p-5 space-y-3"><h2 className="text-xl font-semibold">Homologação integrada do CRM 2.0</h2><p className="text-sm text-muted-foreground">Executa uma simulação isolada com dois contatos fictícios. Não envia mensagens ao WhatsApp, não grava no banco e não usa o número oficial.</p><button className="rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50" onClick={()=>void run()} disabled={busy}>{busy?'Executando testes...':'Executar homologação integrada'}</button>{error&&<p role="status">{error}</p>}{result&&<div role="status" className="space-y-2"><p className="font-semibold">{result.passed} de {result.total} cenários aprovados — simulação</p><ul className="space-y-1 text-sm">{result.checks.map(check=><li key={check.id}>{check.passed?'✓':'✗'} {labels[check.id]??check.id}</li>)}</ul></div>}<details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Conexão com a base Spark</summary><div className="mt-2 space-y-2"><p className="text-xs text-muted-foreground">Grava, lê e remove um registro fictício na nova base. Não envia mensagens.</p><button type="button" className="rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50" disabled={probeBusy} onClick={()=>void probe()}>{probeBusy?'Verificando…':'Verificar nova base'}</button>{probeStatus&&<p role="status" className="text-sm">{probeStatus}</p>}</div></details><details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Caixa de entrada Spark</summary><div className="mt-3"><SparkInboxPanel user={user}/></div></details><details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Recebimento de teste na base Spark</summary><div className="mt-3"><SparkReceiptPanel user={user}/></div></details></section>;
}
