'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useAuth, useUser } from '@/firebase';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import type { TestRoster } from '../../../../../webhook-receiver/lib/training.mjs';
import type { TestHandoff } from '@/lib/whatsapp/storage.server';
import { examTypes, appointmentStatuses, isOverdue, type Appointment, type ExamType, type AppointmentStatus } from '@/lib/whatsapp/appointment-intake';

const examLabels:Record<ExamType,string>={admissional:'Admissional',demissional:'Demissional',periodico:'Periódico',retorno_ao_trabalho:'Retorno ao trabalho',mudanca_de_risco:'Mudança de risco ocupacional',outro:'Outro'};
const sectorLabels:Record<TestHandoff['sector'],string>={agendamento:'Agendamento',documentos:'Documentação',comercial:'Comercial',financeiro:'Financeiro',area_tecnica:'Área técnica',central_relacionamento:'Central de relacionamento'};
const statusLabels:Record<AppointmentStatus,string>={pendente:'Pendente',em_atendimento:'Em atendimento',resolvido:'Resolvido',cancelado:'Cancelado'};
const endpoint='/api/whatsapp/appointments';
const handoffEndpoint='/api/whatsapp/handoffs';
const button='rounded-md border px-4 py-2 font-medium disabled:opacity-50';
const field='w-full rounded-md border bg-background p-2 text-sm';

export default function AppointmentTestPage() {
  const {user,isUserLoading}=useUser();
  const auth=useAuth();
  const [authorized,setAuthorized]=useState(false);
  const [authBusy,setAuthBusy]=useState(false);
  const [authMessage,setAuthMessage]=useState('');
  const [items,setItems]=useState<Appointment[]>([]);
  const [handoffs,setHandoffs]=useState<TestHandoff[]>([]);
  const [handoffMessage,setHandoffMessage]=useState('');
  const [team,setTeam]=useState<{roster:TestRoster;revision:number}|null>(null);
  const [rosterDraft,setRosterDraft]=useState<TestRoster|null>(null);
  const [teamMessage,setTeamMessage]=useState('');
  const [sectorFilter,setSectorFilter]=useState<'all'|TestHandoff['sector']>('all');
  const [hasMore,setHasMore]=useState(false);
  const [company,setCompany]=useState('');
  const [examType,setExamType]=useState<ExamType>('admissional');
  const [count,setCount]=useState('1');
  const [date,setDate]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [now,setNow]=useState(Date.now());
  const nextId=useRef<string|null>(null);
  async function call(method:string,body?:unknown,signal?:AbortSignal,path=endpoint) {
    if(!user) throw new Error('unauthorized');
    const response=await fetch(path,{method,headers:{Authorization:'Bearer '+await user.getIdToken(),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal});
    if(!response.ok) throw new Error(String(response.status));
    return response.json();
  }
  async function refresh(signal?:AbortSignal) {
    const data=await call('GET',undefined,signal);
    setItems(Array.isArray(data.items)?data.items:[]);setHasMore(Boolean(data.hasMore));
    await refreshHandoffs(signal);
  }
  async function refreshHandoffs(signal?:AbortSignal) {
    try {
      const result=await call('GET',undefined,signal,handoffEndpoint);
      if(!signal?.aborted){setHandoffs(Array.isArray(result.items)?result.items:[]);setHandoffMessage('');if(result.team){setTeam(previous=>previous??result.team);setRosterDraft(previous=>previous??result.team.roster);}}
    } catch {if(!signal?.aborted)setHandoffMessage('Não foi possível atualizar a fila de atendimento humano.');}
  }
  async function saveTeam(){
    if(!team||!rosterDraft||busy||!authorized)return;setBusy(true);setTeamMessage('');
    try{const result=await call('PUT',{roster:Object.fromEntries(Object.entries(rosterDraft).map(([s,names])=>[s,names.map(n=>n.trim()).filter(Boolean)])),revision:team.revision},undefined,handoffEndpoint);setTeam(result.team);setRosterDraft(result.team.roster);setTeamMessage('Equipe fictícia salva. Novos atendimentos usam a distribuição atualizada.');}
    catch{setTeamMessage('Não foi possível salvar. Atualize a página e confira os códigos.');}
    finally{setBusy(false);}
  }
  async function changeHandoff(id:string,status:'em_atendimento'|'resolvido') {
    if(busy||!authorized)return;setBusy(true);
    try {await call('PATCH',{id,status},undefined,handoffEndpoint);await refreshHandoffs();setHandoffMessage(status==='em_atendimento'?'Atendimento assumido.':'Atendimento encerrado; o bot pode voltar a responder.');}
    catch{setHandoffMessage('Não foi possível alterar o atendimento humano. Atualize a fila.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    if(!authorized||!user)return;
    const abort=new AbortController();
    const timer=setInterval(()=>{if(!busy)void refreshHandoffs(abort.signal);},30000);
    return ()=>{clearInterval(timer);abort.abort();};
  },[authorized,user,busy]);
  useEffect(()=>{
    setTeam(null);setRosterDraft(null);setItems([]);setHandoffs([]);setHandoffMessage('');setHasMore(false);setAuthorized(false);setAuthMessage('');
    if(!user)return;
    const abort=new AbortController();
    refresh(abort.signal).then(()=>{if(!abort.signal.aborted)setAuthorized(true);}).catch((error)=>{if(!abort.signal.aborted)setAuthMessage(error instanceof Error && ['401','403'].includes(error.message)?'Esta conta não tem autorização para a fila de testes.':'Não foi possível verificar o acesso à fila. Atualize a página e tente novamente.');});
    return ()=>abort.abort();
  },[user]);
  useEffect(()=>{const interval=setInterval(()=>setNow(Date.now()),60000);return ()=>clearInterval(interval);},[]);
  async function login(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!auth||authBusy)return;
    const form=event.currentTarget;
    const values=new FormData(form);
    setAuthBusy(true);setAuthMessage('');
    try{await signInWithEmailAndPassword(auth,String(values.get('email')??'').trim(),String(values.get('password')??''));form.reset();}
    catch{setAuthMessage('Não foi possível entrar. Confira o e-mail e a senha da sua conta autorizada do CRM.');}
    finally{setAuthBusy(false);}
  }
  async function logout(){if(!auth||authBusy)return;setAuthBusy(true);try{await signOut(auth);setAuthorized(false);setItems([]);setHandoffs([]);setHandoffMessage('');setMessage('');}catch{setAuthMessage('Não foi possível sair. Tente novamente.');}finally{setAuthBusy(false);}}
  async function submit(event:FormEvent) {
    event.preventDefault();if(busy||!user||!authorized)return;
    setBusy(true);setMessage('');
    try {
      nextId.current??=crypto.randomUUID();
      await call('POST',{id:nextId.current,input:{company,examType,employeeCount:Number(count),preferredDate:date}});
      nextId.current=null;setCompany('');setCount('1');setDate('');
      await refresh();setMessage('Solicitação registrada. Aguarda validação da equipe.');
    } catch(e) {
      if(e instanceof Error && e.message==='409'){nextId.current=null;await refresh().catch(()=>{});setMessage('Solicitação já registrada; confira a fila.');}
      else setMessage('Não foi possível registrar a solicitação. Confira os dados e tente novamente.');
    }finally{setBusy(false);}
  }
  async function changeStatus(id:string,status:AppointmentStatus) {
    if(busy||!authorized)return;setBusy(true);setMessage('');
    try {await call('PATCH',{id,status});await refresh();setMessage('Situação atualizada.');}
    catch{setMessage('Não foi possível alterar a situação.');}
    finally{setBusy(false);}
  }
  return <main className="mx-auto max-w-5xl space-y-6 p-6">
    <header className="space-y-2">
      <p className="text-sm font-medium text-muted-foreground">WhatsApp • Ambiente de testes</p>
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-3xl font-semibold">Solicitações de agendamento</h1><div className="flex flex-wrap gap-2"><Link href="/settings/whatsapp/team" className={button}>Gestão da equipe</Link><Link href="/settings/whatsapp/training" className={button}>Central de treinamento</Link></div></div>
      <p className="text-sm text-muted-foreground">Fila de solicitações para a equipe. Não confirma horários e não armazena o histórico de mensagens.</p>
      <p className="rounded-md border p-3 text-sm">Utilize somente dados fictícios nesta fase. Não informe nomes de funcionários, resultados de exames ou documentos.</p>
    </header>
    {user&&<div className="flex flex-wrap items-center justify-between gap-3 border rounded-lg p-3 text-sm"><span>Conta conectada: {user.email}</span><button className={button} disabled={authBusy} onClick={logout}>Sair</button></div>}
    {authMessage&&<p role="alert" className="rounded-md border p-3 text-sm">{authMessage}</p>}
    {isUserLoading?<p>Verificando sessão...</p>:!user?<section className="max-w-md rounded-lg border p-5 space-y-4">
      <h2 className="text-xl font-semibold">Entrar no ambiente de testes</h2>
      <p className="text-sm text-muted-foreground">Use a conta autorizada do CRM Grupo Florencio.</p>
      <form onSubmit={login} className="grid gap-4">
        <label className="space-y-1 text-sm">E-mail<input className={field} type="email" name="email" autoComplete="username" required/></label>
        <label className="space-y-1 text-sm">Senha<input className={field} type="password" name="password" autoComplete="current-password" required/></label>
        <button className={button+' bg-primary text-primary-foreground'} type="submit" disabled={authBusy||!auth}>{authBusy?'Entrando...':'Entrar'}</button>
      </form>
    </section>:!authorized?<p>{authMessage?'A fila está indisponível para esta sessão.':'Verificando autorização para a fila de testes...'}</p>:<>
      <section className="rounded-lg border p-5 space-y-4">
        <h2 className="text-lg font-semibold">Nova solicitação de teste</h2>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm">Empresa<input className={field} required maxLength={100} value={company} onChange={e=>{setCompany(e.target.value);nextId.current=null;}} placeholder="Empresa Exemplo"/></label>
          <label className="space-y-1 text-sm">Tipo de exame<select className={field} value={examType} onChange={e=>{setExamType(e.target.value as ExamType);nextId.current=null;}}>{examTypes.map(t=><option key={t} value={t}>{examLabels[t]}</option>)}</select></label>
          <label className="space-y-1 text-sm">Quantidade de funcionários<input className={field} type="number" min={1} max={1000} required value={count} onChange={e=>{setCount(e.target.value);nextId.current=null;}}/></label>
          <label className="space-y-1 text-sm">Data de preferência<input className={field} type="date" required value={date} onChange={e=>{setDate(e.target.value);nextId.current=null;}}/></label>
          <div className="sm:col-span-2"><button className={button+' bg-primary text-primary-foreground'} disabled={busy} type="submit">Registrar solicitação</button></div>
        </form>
      </section>
      <section className="rounded-lg border p-5 space-y-3" aria-label="Equipe de testes">
        <h2 className="text-lg font-semibold">Atendentes por setor (teste)</h2>
        <p className="text-sm text-muted-foreground">Use somente códigos fictícios de Teste 01 a Teste 99. Até oito por setor, em ordem de rodízio. Nenhum acesso real é concedido.</p>
        {rosterDraft&&team?<><div className="grid gap-3 sm:grid-cols-2">{(Object.keys(sectorLabels) as TestHandoff['sector'][]).map(sector=><label key={sector} className="space-y-1 text-sm">{sectorLabels[sector]}<input className={field} value={rosterDraft[sector].join(", ")} onChange={e=>setRosterDraft(old=>old?{...old,[sector]:e.target.value.split(",").map(s=>s.trimStart())}:old)} placeholder="Teste 01, Teste 02"/></label>)}</div><button className={button} disabled={busy} onClick={()=>void saveTeam()}>Salvar equipe de testes</button></>:<p>Equipe indisponível.</p>}
        {teamMessage&&<p role="status">{teamMessage}</p>}
      </section>
      <section className="rounded-lg border p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Atendimento humano</h2>
          <button className={button} disabled={busy} onClick={()=>void refreshHandoffs()}>Atualizar atendimentos</button>
        </div>
        <p className="text-sm text-muted-foreground">Solicitações de todos os setores. O bot fica pausado enquanto um atendimento estiver pendente ou em andamento. Confira a conversa no WhatsApp de teste autorizado.</p>
        <div role="status" aria-live="polite" className="rounded-md border p-3 text-sm font-medium">{handoffs.filter(item=>item.status==='pendente').length} novo(s) atendimento(s) pendente(s). Aviso interno atualizado automaticamente a cada 30 segundos.</div>
        <label className="text-sm">Filtrar por setor<select className={field} value={sectorFilter} onChange={e=>setSectorFilter(e.target.value as typeof sectorFilter)}><option value="all">Todos</option>{(Object.keys(sectorLabels) as TestHandoff['sector'][]).map(s=><option value={s} key={s}>{sectorLabels[s]}</option>)}</select></label>
        {handoffMessage&&<p role="status" className="text-sm">{handoffMessage}</p>}
        {handoffs.length===0?<p className="text-sm text-muted-foreground">Nenhum atendimento humano registrado.</p>:<div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead className="bg-muted text-muted-foreground"><tr>{['Origem','Setor','Responsável','Motivo','Situação','Ação'].map(h=><th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead><tbody>{handoffs.filter(item=>sectorFilter==='all'||item.sector===sectorFilter).map(item=><tr key={item.id} className="border-t">
          <td className="p-3">WhatsApp de teste</td>
          <td className="p-3">{sectorLabels[item.sector]}</td><td className="p-3">{item.assignee??'Sem responsável'}</td>
          <td className="p-3">{item.reason==='manual_reply'?'Resposta manual no WhatsApp':item.reason==='address_insistence'?'Insistência pelo endereço':item.reason==='unmatched_rule'?'Sem regra segura ou conflito':'Solicitou atendente humano'}</td>
          <td className="p-3">{statusLabels[item.status]}</td>
          <td className="p-3">{item.status==='pendente'?<button className={button} disabled={busy} onClick={()=>void changeHandoff(item.id,'em_atendimento')}>Assumir</button>:item.status==='em_atendimento'?<button className={button} disabled={busy} onClick={()=>void changeHandoff(item.id,'resolvido')}>Encerrar</button>:<span className="text-muted-foreground">Concluído</span>}</td>
        </tr>)}</tbody></table></div>}
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Fila de atendimento</h2><button className={button} disabled={busy} onClick={()=>{setBusy(true);refresh().catch(()=>setMessage('Fila indisponível.')).finally(()=>setBusy(false));}}>Atualizar</button></div>
        {message&&<p role="status" className="rounded-md border p-3 text-sm">{message}</p>}
        {items.length===0?<p className="rounded-lg border p-6 text-sm text-muted-foreground">Nenhuma solicitação carregada.</p>:<div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm text-left"><thead className="bg-muted text-muted-foreground"><tr>{['Empresa','Exame','Qtd.','Data pretendida','Situação'].map(h=><th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead><tbody>{items.map(item=><tr key={item.id} className="border-t">
          <td className="p-3 font-medium">{item.company}{isOverdue(item,now)&&<span className="block text-xs text-amber-700 dark:text-amber-400">Pendente há 24h ou mais</span>}</td>
          <td className="p-3">{examLabels[item.examType]}</td><td className="p-3">{item.employeeCount}</td>
          <td className="p-3 whitespace-nowrap">{item.preferredDate.split('-').reverse().join('/')}</td>
          <td className="p-3"><select aria-label={'Situação de '+item.company} disabled={busy} className={field} value={item.status} onChange={e=>void changeStatus(item.id,e.target.value as AppointmentStatus)}>{appointmentStatuses.map(s=><option key={s} value={s}>{statusLabels[s]}</option>)}</select></td>
        </tr>)}</tbody></table></div>}
        {hasMore&&<p className="text-xs text-muted-foreground">Exibindo as 50 solicitações mais recentes.</p>}
      </section>
    </>}
  </main>;
}
