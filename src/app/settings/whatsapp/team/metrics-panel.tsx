'use client';
import {useEffect,useState} from 'react';
import type {User} from 'firebase/auth';
type Metrics={closed:number;open:number;untrackedOpen:number;waitAverageSeconds:number|null;waitSamples:number;resolutionAverageSeconds:number|null;resolutionSamples:number;liveWaitSeconds:number|null;transfers:number;sectorTransfers:number;routes:Record<string,number>;productivity:Record<string,{assumed:number;resolved:number}>;sectors:Record<string,{resolved:number;pending:number;active:number}>;hasMore:boolean};
const sectors:Record<string,string>={agendamento:'Agendamento',documentos:'Documentação',comercial:'Comercial',financeiro:'Financeiro',area_tecnica:'Área técnica',central_relacionamento:'Central de relacionamento'};
function duration(seconds:number|null){if(seconds===null)return '—';const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),rest=seconds%60;return hours?hours+'h '+minutes+'min':minutes?minutes+'min '+rest+'s':rest+'s';}
export function MetricsPanel({user}:{user:User}){
 const [metrics,setMetrics]=useState<Metrics|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(false);
 async function refresh(){setLoading(true);try{const res=await fetch('/api/whatsapp/metrics',{headers:{Authorization:'Bearer '+await user.getIdToken()},cache:'no-store'});if(!res.ok)throw Error();const data=await res.json();setMetrics(data.metrics);setError(false);}catch{setMetrics(null);setError(true);}finally{setLoading(false);}}
 useEffect(()=>{void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>clearInterval(timer);},[user]);
 return <section className="rounded-lg border p-5 space-y-4"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-xl font-semibold">Indicadores de atendimento</h2><p className="text-sm text-muted-foreground">Painel gerencial • somente dados fictícios de teste</p></div><button type="button" onClick={()=>void refresh()} disabled={loading} className="rounded border px-3 py-2 text-sm disabled:opacity-50">{loading?'Atualizando...':'Atualizar indicadores'}</button></div>
 {error?<p role="status">Não foi possível consultar os indicadores.</p>:!metrics?<p role="status">Carregando indicadores...</p>:<>
 <p className="text-xs text-muted-foreground">Dados coletados a partir da ativação deste painel. Os tempos médios consideram atendimentos encerrados com medição válida. {metrics.hasMore?'Amostra limitada aos registros mais recentes.':''} {metrics.untrackedOpen?'Há '+metrics.untrackedOpen+' atendimento(s) antigo(s) sem medição completa.':''}</p>
 <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">{[
  ['Atendimentos encerrados',String(metrics.closed),'Ciclos registrados'],
  ['Atendimentos abertos',String(metrics.open),'Pendentes e em andamento'],
  ['Tempo médio de espera',duration(metrics.waitAverageSeconds),metrics.waitSamples+' atendimentos medidos'],
  ['Tempo médio de resolução',duration(metrics.resolutionAverageSeconds),metrics.resolutionSamples+' atendimentos medidos'],
  ['Espera atual mais longa',duration(metrics.liveWaitSeconds),'Desde última atribuição registrada'],
  ['Transferências',String(metrics.transfers),metrics.sectorTransfers+' entre setores']
 ].map(([label,value,detail])=><div key={label} className="rounded border p-3"><p className="text-xs text-muted-foreground">{label}</p><strong className="text-2xl">{value}</strong><p className="text-xs text-muted-foreground">{detail}</p></div>)}</div>
 <div className="grid gap-4 lg:grid-cols-2">
 <div className="rounded border p-3 overflow-x-auto"><h3 className="font-semibold mb-2">Produtividade por atendente</h3>{!Object.keys(metrics.productivity).length?<p className="text-sm text-muted-foreground">Nenhum atendimento medido ainda.</p>:<table className="w-full text-sm"><thead><tr className="text-left"><th>Atendente</th><th>Assumidos</th><th>Resolvidos</th></tr></thead><tbody>{Object.entries(metrics.productivity).sort().map(([name,v])=><tr key={name} className="border-t"><td className="py-2">{name}</td><td>{v.assumed}</td><td>{v.resolved}</td></tr>)}</tbody></table>}<p className="text-xs text-muted-foreground mt-2">Assumidos por ação registrada; resolvidos atribuídos ao responsável final.</p></div>
 <div className="rounded border p-3 overflow-x-auto"><h3 className="font-semibold mb-2">Atendimentos por setor</h3><table className="w-full text-sm"><thead><tr className="text-left"><th>Setor</th><th>Pendentes</th><th>Ativos</th><th>Resolvidos</th></tr></thead><tbody>{Object.entries(metrics.sectors).map(([id,v])=><tr key={id} className="border-t"><td className="py-2">{sectors[id]??id}</td><td>{v.pending}</td><td>{v.active}</td><td>{v.resolved}</td></tr>)}</tbody></table></div>
 </div><div className="rounded border p-3"><h3 className="font-semibold mb-2">Transferências por origem e destino</h3>{!Object.keys(metrics.routes).length?<p className="text-sm text-muted-foreground">Nenhuma transferência medida ainda.</p>:Object.entries(metrics.routes).sort((a,b)=>b[1]-a[1]).map(([route,n])=>{const[a,b]=route.split('__');return <div key={route} className="flex items-center justify-between border-t py-2 text-sm"><span>{sectors[a]} → {sectors[b]}{a===b?' (entre atendentes)':''}</span><strong>{n}</strong></div>;})}</div>
 </>}
 </section>;
}
