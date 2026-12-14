'use client';
import {useEffect,useState,useRef,type FormEvent} from 'react';
import Link from 'next/link';
import {InboxPanel} from './inbox-panel';
import {MetricsPanel} from './metrics-panel';
import {StagedHomologation} from './staged-homologation';
import {signInWithEmailAndPassword,signOut,type Auth,type User} from 'firebase/auth';
import type {TestHandoff} from '@/lib/whatsapp/storage.server';
import {pendingTeamNotice,type Sector,type TestMember,type TeamAvailability} from '../../../../../webhook-receiver/lib/training.mjs';

const labels:Record<Sector,string>={agendamento:'Agendamento',documentos:'Documentação',comercial:'Comercial',financeiro:'Financeiro',area_tecnica:'Área técnica',central_relacionamento:'Central de relacionamento'};
const avail:Record<TeamAvailability,string>={available:'Disponível',busy:'Ocupado',unavailable:'Indisponível'};
const sectors=Object.keys(labels) as Sector[];
const statuses={pendente:'Pendente',em_atendimento:'Em atendimento',resolvido:'Resolvido'};
const reasons={address_insistence:'Insistência pelo endereço',human_requested:'Solicitou atendente humano',unmatched_rule:'Sem regra segura ou conflito',manual_reply:'Resposta manual no WhatsApp'};
const button='rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50';
const field='w-full rounded-md border bg-background p-2 text-sm';
type Sla24hSample={
  code:string;sector:string;status:'pendente'|'em_atendimento'|'resolvido';
  openedAt:number;firstAttendedAt:number|null;escalatedAt:number|null;
};
const SLA24H_MS=24*60*60*1000;
export function previewSla24hState(item:Sla24hSample,now:number):'triagem'|'aguardando'|'atendido'|'nao_confirmado'{
  if(!Number.isFinite(now)||!Number.isFinite(item.openedAt)||item.openedAt>now)return 'nao_confirmado';
  if(!['pendente','em_atendimento','resolvido'].includes(item.status))return 'nao_confirmado';
  if(item.status!=='pendente')return 'atendido';
  if(item.firstAttendedAt!==null)return Number.isFinite(item.firstAttendedAt)&&item.firstAttendedAt>=item.openedAt&&item.firstAttendedAt<=now?'atendido':'nao_confirmado';
  const due=item.openedAt+SLA24H_MS;
  if(now<due)return 'aguardando';
  return item.escalatedAt!==null&&Number.isFinite(item.escalatedAt)&&item.escalatedAt>=due&&item.escalatedAt<=now?'triagem':'nao_confirmado';
}
export function buildSla24hPreview(){
  const now=Date.UTC(2026,0,2,12),hour=60*60*1000;
  const samples:Sla24hSample[]=[
    {code:'Atendimento A',sector:'Financeiro',status:'pendente',openedAt:now-25*hour,firstAttendedAt:null,escalatedAt:now-hour},
    {code:'Atendimento B',sector:'Agendamento',status:'pendente',openedAt:now-23*hour,firstAttendedAt:null,escalatedAt:null},
    {code:'Atendimento C',sector:'Documentação',status:'em_atendimento',openedAt:now-26*hour,firstAttendedAt:now-25*hour,escalatedAt:null}
  ];
  return samples.map(item=>({code:item.code,sector:item.sector,hours:Math.floor((now-item.openedAt)/hour),state:previewSla24hState(item,now)}));
}

function Sla24hPreview(){
  const [show,setShow]=useState(false);
  const rows=show?buildSla24hPreview():[];
  const count=rows.filter(row=>row.state==='triagem').length;
  const labels={triagem:'Triagem necessária',aguardando:'Dentro do prazo',atendido:'Atendimento humano registrado',nao_confirmado:'Alerta não confirmado'};
  return <section aria-label="Simulação de triagem após 24 horas" className="rounded-md border p-3 space-y-3">
    <div className="flex flex-wrap justify-between items-center gap-2">
      <h3 className="font-semibold">Triagem após 24 horas • simulação</h3>
      <button type="button" className={button} aria-expanded={show} onClick={()=>setShow(previous=>!previous)}>{show?'Ocultar simulação':'Simular alerta de triagem'}</button>
    </div>
    <p className="text-xs text-muted-foreground">Agendador real desativado. Exemplos fictícios: sem consultas, gravações ou mensagens.</p>
    {show&&<div className="space-y-2">
      <p role="status" className="rounded-md border border-amber-400 bg-amber-500/10 p-3 font-medium">{count} atendimento fictício acima de 24 horas sem atendimento humano.</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{['Exemplo','Setor','Tempo desde abertura','Situação'].map(label=><th key={label} className="p-2">{label}</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.code} className="border-t"><td className="p-2">{row.code}</td><td className="p-2">{row.sector}</td><td className="p-2">{row.hours} h</td><td className="p-2"><span className={row.state==='triagem'?'font-semibold text-amber-700 dark:text-amber-400':''}>{labels[row.state]}</span></td></tr>)}</tbody>
      </table></div>
      <p className="text-xs text-muted-foreground">O alerta é apenas interno e não altera o setor ou o responsável.</p>
    </div>}
  </section>;
}

type TeamVersion={members:TestMember[];revision:number};
type View={moduleEnabled:boolean;module?:{enabled:boolean;revision:number};uid:string;role:'manager'|'member'|'unlinked';member:TestMember|null;team?:TeamVersion;items:TestHandoff[]};
export function TeamView({user,isUserLoading,auth,isolated=false,section='attendance'}:{user:User|null;isUserLoading:boolean;auth:Auth|null;isolated?:boolean;section?:'attendance'|'management'}){
  const management=section==='management';
  const [managementTab,setManagementTab]=useState<'team'|'metrics'|'diagnostics'>('team');
  const [showResolved,setShowResolved]=useState(false);
  const [view,setView]=useState<View|null>(null),[draft,setDraft]=useState<TeamVersion|null>(null),[dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[notice,setNotice]=useState('');
  const [confirmDisable,setConfirmDisable]=useState(false);
  const [uid,setUid]=useState(''),[label,setLabel]=useState('Teste 01'),[selected,setSelected]=useState<Sector[]>([]);
  const [filter,setFilter]=useState<'all'|Sector>('all');
  const pending=useRef(new Set<string>());
  async function api(method='GET',body?:unknown,signal?:AbortSignal){
    if(!user)throw Error('unauthorized');
    const response=await fetch('/api/whatsapp/team',{method,headers:{Authorization:'Bearer '+await user.getIdToken(),...(isolated?{'X-WhatsApp-Test-Auth':'isolated'}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal});
    if(!response.ok)throw Error(String(response.status));return response.json();
  }
  async function refresh(signal?:AbortSignal){
    const data:View=await api('GET',undefined,signal);if(signal?.aborted)return;
    setView(data);
    if(data.role==='manager'&&data.team&&!dirty)setDraft(data.team);
    if(data.role!=='manager'){setDraft(null);setDirty(false);}
    const {keys,hasNew}=pendingTeamNotice(data.items,pending.current);
    if(hasNew)setNotice(data.role==='member'?'Novo atendimento atribuído a você.':'Novo atendimento aguardando a equipe.');
    if(!keys.size)setNotice('');
    pending.current=keys;
  }
  useEffect(()=>{
    setView(null);setDraft(null);setDirty(false);setConfirmDisable(false);setNotice('');setMessage('');pending.current=new Set();
    if(!user)return;const controller=new AbortController();refresh(controller.signal).catch(()=>{if(!controller.signal.aborted)setMessage('Não foi possível verificar o acesso de testes.');});return ()=>controller.abort();
  },[user]);
  useEffect(()=>{
    if(!user||busy)return;const controller=new AbortController();
    const timer=setInterval(()=>void refresh(controller.signal).catch(()=>{if(!controller.signal.aborted){setView(null);setDraft(null);setDirty(false);setMessage('Não foi possível atualizar a sessão.');}}),30000);
    return ()=>{clearInterval(timer);controller.abort();};
  },[user,busy,dirty]);
  async function run(action:()=>Promise<void>){
    if(busy)return;setBusy(true);setMessage('');
    try{await action();}catch(e){setMessage(e instanceof Error&&e.message==='409'?'A configuração foi alterada por outra sessão. Atualize e tente novamente.':'Não foi possível realizar a ação. Confira os dados ou a autorização.');}finally{setBusy(false);}
  }
  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!auth)return;const form=new FormData(event.currentTarget);
    await run(async()=>{await signInWithEmailAndPassword(auth,String(form.get('email')??'').trim(),String(form.get('password')??''));});
  }
  function editMembers(members:TestMember[]){setDraft(old=>old?{...old,members}:old);setDirty(true);}
  function changeMember(index:number,changes:Partial<TestMember>){if(draft)editMembers(draft.members.map((m,i)=>i===index?{...m,...changes}:m));}
  function addMember(event:FormEvent){event.preventDefault();if(!draft)return;const value=uid.trim();if(!/^[A-Za-z0-9_-]{1,128}$/.test(value)||!/^Teste [0-9]{2}$/.test(label)||!selected.length||draft.members.some(m=>m.uid===value)){setMessage('Informe um UID válido, um código de teste e ao menos um setor; não duplique usuários.');return;}
    editMembers([...draft.members,{uid:value,label,sectors:selected,availability:'unavailable'}]);setUid('');setSelected([]);setMessage('Vínculo adicionado ao rascunho, ainda sem acesso.');
  }
  async function save(){if(!draft)return;await run(async()=>{const result=await api('PUT',draft);setDraft(result.team);setDirty(false);await refresh();setDraft(result.team);setMessage('Vínculos de testes salvos. Nenhuma permissão do CRM comercial foi alterada.');});}
  async function updateAvailability(availability:TeamAvailability){await run(async()=>{await api('PATCH',{action:'availability',availability});await refresh();setMessage('Disponibilidade atualizada.');});}
  async function updateHandoff(id:string,status:'em_atendimento'|'resolvido'){await run(async()=>{await api('PATCH',{action:'handoff',id,status});await refresh();setMessage(status==='em_atendimento'?'Atendimento assumido.':'Atendimento encerrado; bot liberado.');});}
  async function toggleModule(){if(!view?.module)return;const next=!view.module.enabled;if(!next&&!confirmDisable){setConfirmDisable(true);return;}setConfirmDisable(false);await run(async()=>{await api('PATCH',{action:'module',enabled:next,revision:view.module!.revision});await refresh();setMessage(next?'Módulo WhatsApp de testes ativado.':'Módulo WhatsApp de testes desativado. Históricos preservados.');});}
  const visible=(view?.items??[]).filter(i=>(filter==='all'||i.sector===filter)&&(showResolved||i.status!=='resolvido'));
  const navClass=(active:boolean)=>'rounded-md px-4 py-2 text-sm font-medium transition-colors '+(active?'bg-primary text-primary-foreground':'text-muted-foreground hover:bg-muted hover:text-foreground');
  return <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
    <header className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-medium text-muted-foreground">WhatsApp · Ambiente de testes</p><h1 className="text-2xl font-semibold tracking-tight">{management?'Gestão do atendimento':'Atendimento WhatsApp'}</h1></div>{view?.role==='manager'&&view.moduleEnabled&&!management&&<Link className={button} href="/settings/whatsapp/appointments">Agendamentos</Link>}</div>
      {view?.role==='manager'&&<nav aria-label="Central WhatsApp" className="flex flex-wrap gap-1 rounded-lg border bg-muted/30 p-1 w-fit"><Link href="/settings/whatsapp/team" aria-current={!management?'page':undefined} className={navClass(!management)} onClick={e=>{if(dirty&&!window.confirm('Há alterações não salvas. Deseja sair sem salvá-las?'))e.preventDefault();}}>Atendimento</Link><Link href="/settings/whatsapp/team/management" aria-current={management?'page':undefined} className={navClass(management)}>Gestão</Link></nav>}
      <p className="text-xs text-muted-foreground">Somente dados fictícios de homologação. Não use dados reais de clientes.</p>
    </header>
    {message&&<p role="status" className="rounded-md border p-3">{message}</p>}
    {isUserLoading?<p>Verificando sessão...</p>:!user?<form onSubmit={login} className="rounded-lg border p-5 max-w-md space-y-3"><h2 className="font-semibold">{isolated?'Entrar com conta exclusiva de testes':'Entrar com a conta do CRM'}</h2><label className="block">E-mail<input name="email" type="email" required className={field} autoComplete="username"/></label><label className="block">Senha<input name="password" type="password" required className={field} autoComplete="current-password"/></label><button className={button} disabled={busy||!auth} type="submit">Entrar</button></form>:<>
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"><div className="min-w-0"><p className="break-all">{user.email}{view&&<> · <strong>{view.role==='manager'?'Gestor':view.role==='member'?'Atendente':'Não vinculado'}</strong></>}</p>{view&&(management||view.role!=='manager')&&<details className="text-xs text-muted-foreground"><summary className="cursor-pointer">UID da conta</summary><span className="break-all select-all">{view.uid}</span></details>}</div><button className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted disabled:opacity-50" disabled={busy||!auth} onClick={()=>auth&&void run(async()=>{await signOut(auth);})}>Sair</button></section>
      {management&&view?.role==='manager'&&<nav aria-label="Áreas da gestão" className="flex flex-wrap gap-1 border-b pb-2">{([{id:'team',label:'Equipe e permissões'},{id:'metrics',label:'Indicadores'},{id:'diagnostics',label:'Diagnóstico'}] as const).map(tab=><button key={tab.id} type="button" className={navClass(managementTab===tab.id)} aria-pressed={managementTab===tab.id} onClick={()=>setManagementTab(tab.id)}>{tab.label}</button>)}</nav>}
      {management&&managementTab==='team'&&view?.role==='manager'&&view.module&&<section className="rounded-lg border p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Módulo WhatsApp</h2><Link className={button} href="/settings/whatsapp/team/test-login" onClick={e=>{if(dirty&&!window.confirm('Há alterações não salvas. Deseja sair sem salvá-las?'))e.preventDefault();}}>Login de teste</Link></div><p>Estado: <strong>{view.module.enabled?'Ativo':'Desativado'}</strong></p><p className="text-sm text-muted-foreground">Desativar pausa novos eventos e envios do CRM de testes, sem apagar históricos. Mensagens recebidas durante a pausa não serão importadas automaticamente.</p>{view.module.enabled&&confirmDisable?<div role="group" aria-label="Confirmar desativação" className="rounded-md border p-3 space-y-2"><p>Confirma a desativação do WhatsApp de testes? Os históricos serão preservados.</p><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={()=>void toggleModule()}>Confirmar desativação</button><button type="button" className={button} disabled={busy} onClick={()=>setConfirmDisable(false)}>Cancelar</button></div></div>:<button type="button" className={button} disabled={busy} onClick={()=>void toggleModule()}>{view.module.enabled?'Desativar módulo':'Ativar módulo'}</button>}</section>}
      {!view?<p>Verificando permissão. <button className={button} disabled={busy} onClick={()=>void run(()=>refresh())}>Atualizar</button></p>:!view.moduleEnabled?<p role="status" className="rounded-lg border p-5">Módulo WhatsApp desativado. Atendimento pelo CRM pausado.</p>:management&&view.role!=='manager'?<p className="rounded-lg border p-5">Área exclusiva da gestão. <Link className="text-primary underline" href="/settings/whatsapp/team">Voltar ao atendimento</Link></p>:view.role==='unlinked'?<p className="rounded-lg border p-5">Esta conta ainda não está vinculada à central de testes. Solicite ao gestor o vínculo do UID mostrado acima. Nenhum atendimento é exibido.</p>:<>
      {management&&managementTab==='team'&&view.role==='manager'&&draft&&<section className="rounded-lg border p-5 space-y-4"><h2 className="text-lg font-semibold">Equipe e permissões</h2><p className="text-sm text-muted-foreground">Os vínculos autorizam apenas atendimentos de teste atribuídos à conta. Novos vínculos começam indisponíveis.</p>
      <details className="rounded-md border p-3"><summary className="cursor-pointer font-medium">Adicionar usuário de teste</summary><form onSubmit={addMember} className="mt-3 grid gap-3 sm:grid-cols-2"><label>UID do usuário<input className={field} value={uid} onChange={e=>setUid(e.target.value)} maxLength={128} required/></label><label>Código de teste<input className={field} value={label} onChange={e=>setLabel(e.target.value)} maxLength={8} required/></label><fieldset className="sm:col-span-2 flex flex-wrap gap-3"><legend className="font-medium">Setores autorizados</legend>{sectors.map(s=><label key={s} className="text-sm"><input type="checkbox" checked={selected.includes(s)} onChange={e=>setSelected(old=>e.target.checked?[...old,s]:old.filter(x=>x!==s))}/> {labels[s]}</label>)}</fieldset><button type="submit" className={button} disabled={busy}>Adicionar vínculo ao rascunho</button></form></details>
      <div className="space-y-3">{draft.members.length===0&&<p className="text-sm text-muted-foreground">Nenhum usuário vinculado. {draft.revision===0?'O rodízio fictício anterior continua ativo.':'O modo vinculado está ativo, sem responsáveis disponíveis.'}</p>}{draft.members.map((m,i)=><details key={m.uid} className="rounded-md border p-3"><summary className="cursor-pointer"><strong>{m.label}</strong><span className="ml-2 text-sm text-muted-foreground">{m.sectors.map(sector=>labels[sector]).join(', ')} · {avail[m.availability]}</span></summary><div className="mt-3 space-y-2"><div className="flex flex-wrap items-center gap-3"><span className="text-xs break-all">{m.uid}</span><button className={button} disabled={busy} onClick={()=>editMembers(draft.members.filter((_,j)=>j!==i))}>Remover vínculo do rascunho</button></div><div className="flex flex-wrap gap-3">{sectors.map(s=><label className="text-sm" key={s}><input type="checkbox" checked={m.sectors.includes(s)} onChange={e=>changeMember(i,{sectors:e.target.checked?[...m.sectors,s]:m.sectors.filter(x=>x!==s)})}/> {labels[s]}</label>)}</div><label className="block max-w-xs">Disponibilidade de {m.label}<select className={field} value={m.availability} onChange={e=>changeMember(i,{availability:e.target.value as TeamAvailability})}>{Object.entries(avail).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div></details>)}</div>
      <div className="flex flex-wrap gap-2"><button className={button+' bg-primary text-primary-foreground'} disabled={busy||!dirty} onClick={()=>void save()}>Salvar alterações</button><button className={button} disabled={busy||!dirty} onClick={()=>{if(view.team)setDraft(view.team);setDirty(false);}}>Descartar alterações</button></div>
      </section>}
      {management&&managementTab==='diagnostics'&&user&&view.role==='manager'&&<div className="space-y-4"><StagedHomologation user={user}/><Sla24hPreview/></div>}
      {management&&managementTab==='metrics'&&user&&view.role==='manager'&&<MetricsPanel user={user}/>}
      {!management&&view.member&&<section className="rounded-lg border p-5 space-y-3"><h2 className="text-lg font-semibold">Minha disponibilidade</h2><p>Setores: {view.member.sectors.map(s=>labels[s]).join(', ')}</p><label className="block max-w-xs">Meu status<select className={field} value={view.member.availability} disabled={busy} onChange={e=>void updateAvailability(e.target.value as TeamAvailability)}>{Object.entries(avail).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><p className="text-xs text-muted-foreground">Somente Disponível recebe novos atendimentos. A disponibilidade é declarada manualmente.</p></section>}
      {!management&&user&&(view.role==='manager'||view.items.some(i=>i.status!=='resolvido'))&&<InboxPanel user={user} isolated={isolated}/>}
      {!management&&<section className="rounded-lg border p-4 space-y-3" id="fila"><div className="flex justify-between items-center"><h2 className="text-lg font-semibold">{view.role==='manager'?'Fila de atendimentos':'Meus atendimentos'}</h2><button className={button} disabled={busy} onClick={()=>void run(()=>refresh())}>Atualizar</button></div>
      <div role="status" aria-live="polite" className="rounded-md border p-3 font-medium">{view.items.filter(i=>i.status==='pendente').length} atendimento(s) pendente(s) {view.role==='member'?'para você':''}. {notice&&<span className="block text-primary">{notice}</span>}<span className="ml-2 text-xs text-muted-foreground font-normal">Atualização a cada 30 segundos.</span></div>
      <div className="flex flex-wrap items-end gap-3"><label className="block max-w-xs">Filtrar setor<select className={field} value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">Todos os autorizados</option>{(view.role==='manager'?sectors:(view.member?.sectors??[])).map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></label><label className="text-sm flex items-center gap-2 pb-2"><input type="checkbox" checked={showResolved} onChange={e=>setShowResolved(e.target.checked)}/> Incluir encerrados</label></div>
      {visible.length===0?<p>Nenhum atendimento nesta fila.</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Setor','Responsável','Motivo','Situação','Ação'].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{visible.map(i=><tr key={i.id} className="border-t"><td className="p-2">{labels[i.sector]}</td><td className="p-2">{i.assignee??'Sem responsável'}</td><td className="p-2">{reasons[i.reason]}</td><td className="p-2">{statuses[i.status]}</td><td className="p-2">{i.status==='resolvido'?'Concluído':<button className={button} disabled={busy} onClick={()=>void updateHandoff(i.id,i.status==='pendente'?'em_atendimento':'resolvido')}>{i.status==='pendente'?'Assumir':'Encerrar'}</button>}</td></tr>)}</tbody></table></div>}
      </section>}</>}
    </>}
  </main>;
}
