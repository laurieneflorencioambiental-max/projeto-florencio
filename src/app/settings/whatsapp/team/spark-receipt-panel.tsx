'use client';

import {useState} from 'react';
import type {User} from 'firebase/auth';

export function SparkReceiptPanel({user}:{user:User}){
 const [busy,setBusy]=useState(false),[status,setStatus]=useState('');
 async function check(){
  setBusy(true);setStatus('');
  try{
   const r=await fetch('/api/whatsapp/spark-receipt',{headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store'});
   const d=await r.json();
   if(r.ok&&d.status==='received'&&typeof d.at==='string'&&Number.isFinite(Date.parse(d.at)))setStatus('Recebimento confirmado na base Spark em '+new Date(d.at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' (Brasília).');
   else if(r.ok&&d.status==='waiting')setStatus('Aguardando a mensagem de teste. Não envie ao número oficial.');
   else if(d.status==='disabled')setStatus('Receptor Spark desativado neste deploy.');
   else if(d.status==='not_configured')setStatus('Acesso temporário à base Spark ainda não liberado.');
   else setStatus('Não foi possível confirmar o recebimento na base Spark.');
  }catch{setStatus('Não foi possível consultar o recebimento.');}
  finally{setBusy(false);}
 }
 async function simulate(){
  setBusy(true);setStatus('');
  try{
   const r=await fetch('/api/whatsapp/spark-receipt-simulation',{method:'POST',headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store'});
   const d=await r.json();
   if(r.ok&&d.simulation===true&&d.status==='verified'&&typeof d.at==='string')setStatus('Comprovante simulado gravado e relido na base Spark em '+new Date(d.at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' (Brasília).');
   else if(r.ok&&d.simulation===true&&d.status==='already_verified')setStatus('Comprovante simulado já conferido no Spark. Nenhum registro adicional foi criado.');
   else if(d.status==='not_configured')setStatus('Acesso temporário da simulação ainda não liberado.');
   else if(d.status==='verify_manually')setStatus('Resultado não confirmado. Confira o comprovante na base Spark antes de tentar novamente.');
   else setStatus('Simulação não executada.');
  }catch{setStatus('Resultado não confirmado. Confira a base Spark antes de repetir.');}
  finally{setBusy(false);}
 }
 return <section aria-label="Comprovante de recebimento Spark" className="space-y-2">
  <button type="button" className="rounded-md border px-3 py-2 text-sm disabled:opacity-50" disabled={busy} onClick={()=>void check()}>{busy?'Consultando…':'Consultar recebimento Spark'}</button>
  <button type="button" className="rounded-md border px-3 py-2 text-sm disabled:opacity-50" disabled={busy} onClick={()=>void simulate()}>Testar comprovante simulado</button>
  {status&&<p role="status" className="text-sm">{status}</p>}
 </section>;
}
