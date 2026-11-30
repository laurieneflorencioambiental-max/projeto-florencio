'use client';
import {useEffect,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {useAuth,useUser} from '@/firebase';
import {signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {systemSector} from '../../../../../webhook-receiver/lib/training.mjs';
import type {Knowledge,RuleEntry,Sector,ConversationState,Simulation,SystemReplies} from '../../../../../webhook-receiver/lib/training.mjs';
import type {KnowledgeVersion} from '@/lib/whatsapp/training-storage.server';

const labels:Record<Sector,string>={agendamento:'Agendamento',documentos:'Documentação',comercial:'Comercial',financeiro:'Financeiro',area_tecnica:'Área técnica',central_relacionamento:'Central de relacionamento'};
const sectors=Object.keys(labels) as Sector[];
const replyLabels:Record<keyof SystemReplies,string>={asoForm:'Formulário de ASO',serviceInfo:'Locais e horários',addressReply:'Endereço completo',handoffReply:'Transferência para humano'};
const sources:Record<string,string>={knowledge:'Base de conhecimento',aso_form:'Formulário padrão de ASO',service_info:'Informações padrões de atendimento',address:'Orientação de endereço',handoff:'Encaminhamento humano',handoff_check:'Verificar insistência',human_active:'Bot pausado — atendimento humano',ambiguous:'Intenção ambígua',human_review:'Revisão humana',appointment_fallback:'Solicitação de agendamento'};
const field='w-full rounded-md border bg-background px-3 py-2 text-sm';
const button='rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50';
const primary=button+' bg-primary text-primary-foreground';
const endpoint='/api/whatsapp/training';
type Tab='contexto'|'setores'|'respostas';
type Target={kind:'custom';sector:Sector;id:string}|{kind:'standard';key:keyof SystemReplies};
const targetId=(target:Target)=>target.kind==='custom'?target.id:target.key;
const terms=(values:string[])=>values.map(value=>value.trim()).filter(Boolean);
function ruleFrom(base:Knowledge,target:Target,source:Knowledge):Knowledge{
  if(target.kind==='standard'){
    const aliases=terms(source.systemKeywords?.[target.key]??[]);
    const next={...base,systemReplies:{...base.systemReplies,[target.key]:source.systemReplies[target.key].trim()}};
    if(source.systemKeywords?.[target.key]!==undefined||base.systemKeywords?.[target.key]!==undefined)next.systemKeywords={...base.systemKeywords,[target.key]:aliases};
    if(source.systemSectors?.[target.key]!==undefined||base.systemSectors?.[target.key]!==undefined)next.systemSectors={...base.systemSectors,[target.key]:systemSector(source,target.key)};
    return next;
  }
  const current=source.sectors[target.sector].entries.find(entry=>entry.id===target.id);
  if(!current)throw Error('Regra não encontrada.');
  const entry={...current,title:current.title.trim(),keywords:terms(current.keywords),...(current.synonyms!==undefined?{synonyms:terms(current.synonyms)}:{}),response:current.response.trim()};
  const entries=base.sectors[target.sector].entries;
  return {...base,sectors:{...base.sectors,[target.sector]:{...base.sectors[target.sector],entries:entries.some(item=>item.id===target.id)?entries.map(item=>item.id===target.id?entry:item):[...entries,entry]}}};
}
const standardExamples:Record<keyof SystemReplies,string>={asoForm:'Quero agendar um ASO.',serviceInfo:'Qual o horário de atendimento?',addressReply:'Qual o endereço completo da clínica?',handoffReply:'Quero falar com um atendente humano.'};

export default function TrainingPage(){
  const {user,isUserLoading}=useUser();const auth=useAuth();
  const [draft,setDraft]=useState<KnowledgeVersion|null>(null),[published,setPublished]=useState<KnowledgeVersion|null>(null);
  const [knowledge,setKnowledge]=useState<Knowledge|null>(null),[tab,setTab]=useState<Tab>('contexto'),[sector,setSector]=useState<Sector>('agendamento');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[authMessage,setAuthMessage]=useState('');
  const [question,setQuestion]=useState(''),[simulation,setSimulation]=useState<Simulation|null>(null),[simState,setSimState]=useState<ConversationState>('new');
  const [ruleStatus,setRuleStatus]=useState<Record<string,string>>({});
  const [standardFilter,setStandardFilter]=useState<Sector|'all'>('all');
  const [editingStandard,setEditingStandard]=useState<Partial<Record<keyof SystemReplies,boolean>>>({});
  const [ruleQuestions,setRuleQuestions]=useState<Record<string,string>>({});
  const [simSource,setSimSource]=useState<'draft'|'published'>('draft');
  const dirty=!!knowledge&&!!draft&&JSON.stringify(knowledge)!==JSON.stringify(draft.knowledge);
  async function call(body?:unknown,signal?:AbortSignal){
    if(!user)throw Error('unauthorized');
    const response=await fetch(endpoint,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+await user.getIdToken(),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal});
    if(!response.ok)throw Error(String(response.status));return response.json();
  }
  async function load(signal?:AbortSignal){
    const data=await call(undefined,signal);if(signal?.aborted)return;
    setDraft(data.draft);setPublished(data.published);setKnowledge(data.draft.knowledge);setMessage('');setRuleStatus({});setRuleQuestions({});setEditingStandard({});setStandardFilter('all');
  }
  useEffect(()=>{setKnowledge(null);setDraft(null);setPublished(null);setAuthMessage('');setSimulation(null);
    if(!user)return;const ctrl=new AbortController();
    load(ctrl.signal).catch(err=>{if(!ctrl.signal.aborted)setAuthMessage(err.message==='403'?'Esta conta não tem autorização para a central.':'Não foi possível verificar o acesso. Atualize a página.');});
    return()=>ctrl.abort();
  },[user]);
  async function login(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!auth||busy)return;const form=event.currentTarget,values=new FormData(form);setBusy(true);setAuthMessage('');
    try{await signInWithEmailAndPassword(auth,String(values.get('email')??'').trim(),String(values.get('password')??''));form.reset();}
    catch{setAuthMessage('Não foi possível entrar. Confira suas credenciais.');}finally{setBusy(false);}}
  async function logout(){if(!auth||busy)return;setBusy(true);try{await signOut(auth);}finally{setBusy(false);}}
  function updateSector(values:Partial<Knowledge['sectors'][Sector]>){setKnowledge(prev=>prev?{...prev,sectors:{...prev.sectors,[sector]:{...prev.sectors[sector],...values}}}:prev);}
  function updateEntry(id:string,value:Partial<RuleEntry>){setRuleStatus(prev=>({...prev,[id]:''}));setKnowledge(prev=>prev?{...prev,sectors:{...prev.sectors,[sector]:{...prev.sectors[sector],entries:prev.sectors[sector].entries.map(e=>e.id===id?{...e,...value}:e)}}}:prev);}
  function addEntry(){if(!knowledge||knowledge.sectors[sector].entries.length>=30)return;updateSector({entries:[...knowledge.sectors[sector].entries,{id:crypto.randomUUID(),title:'',keywords:[''],response:'',enabled:true}]});}
  function removeEntry(id:string){if(knowledge)updateSector({entries:knowledge.sectors[sector].entries.filter(e=>e.id!==id)});}
  const errorMessage=(error:unknown)=>error instanceof Error&&error.message==='409'?'Outra alteração foi salva. Atualize a página antes de tentar novamente.':'Confira se os campos de respostas e palavras-chave estão preenchidos. Se persistir, tente novamente.';
  async function save(){if(!knowledge||!draft||busy)return;setBusy(true);setMessage('');try{
    const result=await call({action:'save',knowledge,expectedRevision:draft.revision});setDraft(result.draft);setKnowledge(result.draft.knowledge);setEditingStandard({});setMessage('Rascunho salvo. O WhatsApp ainda utiliza a versão ativa.');
  }catch(e){setMessage(errorMessage(e));}finally{setBusy(false);}}
  async function saveRule(target:Target){
    if(!knowledge||!draft||busy)return;
    const id=targetId(target);
    setBusy(true);setRuleStatus(prev=>({...prev,[id]:'Salvando regra...'}));
    try{
      const selected=ruleFrom(draft.knowledge,target,knowledge);
      const result=await call({action:'save',knowledge:selected,expectedRevision:draft.revision});
      const saved=result.draft as KnowledgeVersion;
      setDraft(saved);
      // Apply only the saved rule so unrelated unsaved edits remain on screen.
      setKnowledge(prev=>{
        if(!prev)return prev;
        const merged=ruleFrom(prev,target,saved.knowledge);
        if(target.kind==='standard'&&saved.knowledge.systemKeywords)merged.systemKeywords={...saved.knowledge.systemKeywords,...merged.systemKeywords};
        if(target.kind==='standard'&&saved.knowledge.systemSectors)merged.systemSectors={...saved.knowledge.systemSectors,...merged.systemSectors};
        if(target.kind==='custom'){
          const local=merged.sectors[target.sector].entries,savedEntries=saved.knowledge.sectors[target.sector].entries;
          const byId=new Map(local.map(item=>[item.id,item]));
          const savedIds=new Set(savedEntries.map(item=>item.id));
          const ordered=savedEntries.flatMap(item=>{const present=byId.get(item.id);return present?[present]:[];});
          merged.sectors[target.sector]={...merged.sectors[target.sector],entries:[...ordered,...local.filter(item=>!savedIds.has(item.id))]};
        }
        return merged;
      });
      if(target.kind==='standard')setEditingStandard(prev=>({...prev,[target.key]:false}));
      setRuleStatus(prev=>({...prev,[id]:'Regra salva no rascunho. A versão ativa no WhatsApp não foi alterada.'}));
    }catch(e){setRuleStatus(prev=>({...prev,[id]:errorMessage(e)}));}finally{setBusy(false);}
  }
  async function testRule(target:Target){
    if(!knowledge||!draft||busy)return;
    const id=targetId(target);
    const entry=target.kind==='custom'?knowledge.sectors[target.sector].entries.find(item=>item.id===target.id):undefined;
    const example=entry?(terms(entry.keywords)[0]??terms(entry.synonyms??[])[0]??''):target.kind==='standard'?standardExamples[target.key]:'';
    const text=ruleQuestions[id]?.trim()||example.trim();
    if(!text){setRuleStatus(prev=>({...prev,[id]:'Preencha uma palavra-chave ou uma mensagem de teste.'}));return;}
    setQuestion(text);setSimSource('draft');setSimState('new');setSimulation(null);
    setRuleStatus(prev=>({...prev,[id]:'Testando regra...'}));setBusy(true);
    try{
      const selected=ruleFrom(draft.knowledge,target,knowledge);
      const result=await call({action:'simulate',text,state:'new',version:'draft',knowledge:selected});
      const response=result.result as Simulation;
      setSimulation(response);setSimState(response.nextState);
      const standardSources={asoForm:'aso_form',serviceInfo:'service_info',addressReply:'address',handoffReply:'handoff'};
      const expected=target.kind==='custom'?response.entryId===target.id:response.source===standardSources[target.key]&&response.body===selected.systemReplies[target.key]&&response.sector===systemSector(selected,target.key);
      setRuleStatus(prev=>({...prev,[id]:expected?'Teste concluído: a regra foi reconhecida. Confira a resposta no simulador.':'Teste concluído: outra regra, bloqueio ou encaminhamento humano prevaleceu. Confira o simulador.'}));
    }catch(e){setRuleStatus(prev=>({...prev,[id]:errorMessage(e)}));}finally{setBusy(false);}
  }
  function cancelStandardEdit(key:keyof SystemReplies){
    if(!draft||busy)return;
    setKnowledge(prev=>{
      if(!prev)return prev;
      const next={...prev,systemReplies:{...prev.systemReplies,[key]:draft.knowledge.systemReplies[key]}};
      const aliases={...prev.systemKeywords};
      if(draft.knowledge.systemKeywords?.[key]!==undefined)aliases[key]=draft.knowledge.systemKeywords[key];
      else delete aliases[key];
      if(Object.keys(aliases).length)next.systemKeywords=aliases;else delete next.systemKeywords;
      const assignments={...prev.systemSectors};
      if(draft.knowledge.systemSectors?.[key]!==undefined)assignments[key]=draft.knowledge.systemSectors[key];else delete assignments[key];
      if(Object.keys(assignments).length)next.systemSectors=assignments;else delete next.systemSectors;
      return next;
    });
    setEditingStandard(prev=>({...prev,[key]:false}));
    setRuleStatus(prev=>({...prev,[key]:'Edição cancelada. As outras regras não foram alteradas.'}));
  }
  function ruleActions(target:Target,example:string,canSave=true){
    const id=targetId(target),status=ruleStatus[id];
    return <div className="space-y-2 border-t pt-3">
      <label className="block space-y-1 text-sm">Mensagem de teste (opcional)<input className={field} value={ruleQuestions[id]??''} onChange={e=>setRuleQuestions(prev=>({...prev,[id]:e.target.value}))} placeholder={example||'Digite uma mensagem fictícia'} maxLength={4000}/></label>
      <div className="flex flex-wrap gap-2">{canSave&&<button type="button" className={primary} disabled={busy} onClick={()=>void saveRule(target)}>Salvar regra</button>}<button type="button" className={button} disabled={busy} onClick={()=>void testRule(target)}>Testar regra</button></div>
      {status&&<p role="status" className="text-sm text-muted-foreground">{status}</p>}
    </div>;
  }
  async function activate(){if(!draft||!published||dirty||draft.revision<1||busy)return;setBusy(true);setMessage('');try{
    const result=await call({action:'publish',draftRevision:draft.revision,expectedPublishedRevision:published.revision});setPublished(result.published);setMessage('Versão ativada no WhatsApp de testes.');
  }catch(e){setMessage(errorMessage(e));}finally{setBusy(false);}}
  async function simulate(event:FormEvent){event.preventDefault();if(!knowledge||!published||!question.trim()||busy)return;setBusy(true);setSimulation(null);try{
    const result=await call({action:'simulate',text:question,state:simState,version:simSource,knowledge:simSource==='draft'?knowledge:undefined});setSimulation(result.result);setSimState(result.result.nextState);
  }catch(e){setMessage(errorMessage(e));}finally{setBusy(false);}}
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium text-muted-foreground">WhatsApp • Ambiente de testes</p><h1 className="text-3xl font-semibold">Central de treinamento do Agente Virtual</h1></div><Link className={button} href="/settings/whatsapp/appointments">Fila de atendimento</Link></div>
      <p className="text-sm text-muted-foreground">Organize o conhecimento da empresa, prepare respostas por setor e simule o comportamento antes de ativar uma versão. O agente usa palavras-chave e sinônimos cadastrados, sem IA generativa.</p>
    </header>
    {authMessage&&<p role="alert" className="rounded-md border p-3 text-sm">{authMessage}</p>}
    {isUserLoading?<p>Verificando sessão...</p>:!user?<section className="max-w-md rounded-lg border p-5 space-y-4"><h2 className="text-xl font-semibold">Entrar no ambiente de testes</h2><form onSubmit={login} className="grid gap-4"><label>E-mail<input className={field} type="email" name="email" autoComplete="username" required/></label><label>Senha<input className={field} type="password" name="password" autoComplete="current-password" required/></label><button className={primary} disabled={busy}>Entrar</button></form></section>:!knowledge||!draft||!published?<p>{authMessage?'Central indisponível para esta sessão.':'Carregando conhecimento...'}</p>:<>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
        <div className="space-y-1"><p className="text-sm font-semibold">Versão ativa: {published.revision===0?'Padrão inicial':published.revision} <span className="ml-2 rounded-full bg-green-100 px-2 py-1 text-xs text-green-900 dark:bg-green-900 dark:text-green-100">Testes</span></p><p className="text-xs text-muted-foreground">Rascunho {draft.revision}{dirty?' • Alterações não salvas':''} · {published.updatedAt?'Ativada em '+new Date(published.updatedAt).toLocaleString('pt-BR'):'Respostas originais'}</p></div>
        <div className="flex flex-wrap gap-2"><button onClick={save} className={button} disabled={busy||!dirty}>Salvar rascunho</button><button onClick={activate} className={primary} disabled={busy||dirty||draft.revision<1||JSON.stringify(draft.knowledge)===JSON.stringify(published.knowledge)}>Ativar nos testes</button><button onClick={logout} className={button} disabled={busy}>Sair</button></div>
      </div>
      {message&&<p role="status" className="rounded-md border p-3 text-sm">{message}</p>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <section className="rounded-lg border p-4 sm:p-5 space-y-4" aria-label="Editor de conhecimento"><fieldset disabled={busy} className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-2 border-b pb-3">{([['contexto','Contexto geral'],['setores','Conhecimento por setor'],['respostas','Respostas padrão']] as [Tab,string][]).map(([id,label])=><button key={id} aria-pressed={tab===id} className={tab===id?primary:button} onClick={()=>setTab(id)}>{label}</button>)}</div>
          {tab==='contexto'&&<div className="space-y-3"><h2 className="text-lg font-semibold">Instruções da empresa</h2><p className="text-sm text-muted-foreground">Contexto interno para documentar políticas, tom e limites. Nesta versão baseada em regras, orientações livres são registradas para consulta; para alterar uma resposta real, cadastre uma regra ou edite as respostas padrão.</p><label className="block space-y-1 text-sm">Contexto geral<textarea rows={11} className={field} value={knowledge.context} maxLength={8000} onChange={e=>setKnowledge({...knowledge,context:e.target.value})}/></label></div>}
          {tab==='setores'&&<div className="space-y-4"><h2 className="text-lg font-semibold">Conhecimento por setor</h2><label className="block space-y-1 text-sm">Setor<select className={field} value={sector} onChange={e=>setSector(e.target.value as Sector)}>{sectors.map(id=><option key={id} value={id}>{labels[id]}</option>)}</select></label>
            <label className="block space-y-1 text-sm">Contexto interno do setor<textarea rows={4} className={field} value={knowledge.sectors[sector].context} onChange={e=>updateSector({context:e.target.value})} maxLength={8000}/></label>
            <p className="text-sm text-muted-foreground">Cadastre perguntas ou palavras-chave alternativas, uma por linha, e a resposta aprovada. O bot reconhece variações cadastradas, ignora acentos e maiúsculas; respostas conflitantes vão para revisão humana. Salve cada regra individualmente ou use o botão geral. Testar regra usa as alterações desta regra e as demais regras salvas, sem enviar mensagens.</p>
            <div className="flex justify-between items-center"><h3 className="font-semibold">Perguntas e respostas ({knowledge.sectors[sector].entries.length})</h3><button onClick={addEntry} className={button} disabled={knowledge.sectors[sector].entries.length>=30}>+ Nova regra</button></div>
            {knowledge.sectors[sector].entries.length===0?<p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhuma regra personalizada. Adicione a primeira.</p>:knowledge.sectors[sector].entries.map(entry=><div key={entry.id} className="rounded-md border p-3 space-y-3"><div className="flex justify-between gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={entry.enabled} onChange={e=>updateEntry(entry.id,{enabled:e.target.checked})}/>Ativa</label><button className="text-sm text-destructive" onClick={()=>removeEntry(entry.id)}>Remover regra</button></div><label className="block space-y-1 text-sm">Título<input className={field} value={entry.title} maxLength={120} onChange={e=>updateEntry(entry.id,{title:e.target.value})} placeholder="Ex.: Segunda via de boleto"/></label><label className="block space-y-1 text-sm">Palavras-chave / frases principais<textarea rows={3} className={field} value={entry.keywords.join('\n')} onChange={e=>updateEntry(entry.id,{keywords:e.target.value.split('\n')})} placeholder="segunda via de boleto"/></label><label className="block space-y-1 text-sm">Sinônimos e expressões equivalentes<textarea rows={3} className={field} value={(entry.synonyms??[]).join('\n')} onChange={e=>updateEntry(entry.id,{synonyms:e.target.value?e.target.value.split('\n'):[]})} placeholder={'2ª via de boleto\nreenviar cobrança'}/></label><label className="block space-y-1 text-sm">Resposta aprovada<textarea rows={5} className={field} maxLength={1900} value={entry.response} onChange={e=>updateEntry(entry.id,{response:e.target.value})}/></label>{ruleActions({kind:'custom',sector,id:entry.id},terms(entry.keywords)[0]??terms(entry.synonyms??[])[0]??'')}</div>)}
          </div>}
          {tab==='respostas'&&<div className="space-y-4">
            <h2 className="text-lg font-semibold">Respostas padrão</h2>
            <p className="text-sm text-muted-foreground">Clique em Editar para alterar o setor responsável, o texto ou cadastrar sinônimos adicionais. Os gatilhos originais continuam preservados. Salvar regra grava apenas no rascunho.</p>
            <label className="block space-y-1 text-sm">Filtrar por setor<select className={field} value={standardFilter} onChange={e=>setStandardFilter(e.target.value as Sector|'all')}><option value="all">Todos os setores</option>{sectors.map(id=><option key={id} value={id}>{labels[id]}</option>)}</select></label>
            {!(Object.keys(replyLabels) as (keyof SystemReplies)[]).some(key=>standardFilter==='all'||systemSector(knowledge,key)===standardFilter||editingStandard[key])&&<p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhuma resposta padrão vinculada a este setor.</p>}
            {(Object.keys(replyLabels) as (keyof SystemReplies)[]).filter(key=>standardFilter==='all'||systemSector(knowledge,key)===standardFilter||editingStandard[key]).map(key=>{
              const editing=!!editingStandard[key];
              return <article key={key} className="rounded-md border p-3 space-y-3" aria-label={replyLabels[key]}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><h3 className="font-semibold">{replyLabels[key]}</h3><span className="text-xs text-muted-foreground">{labels[systemSector(knowledge,key)]}</span></div>
                  {editing?<div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Em edição</span><button type="button" className={button} onClick={()=>cancelStandardEdit(key)}>Cancelar</button></div>:<button type="button" className={button} aria-label={'Editar '+replyLabels[key]} onClick={()=>{setEditingStandard(prev=>({...prev,[key]:true}));setRuleStatus(prev=>({...prev,[key]:''}));}}>Editar</button>}
                </div>
                <label className="block space-y-1 text-sm"><span className="font-medium">Setor responsável</span><select aria-label={'Setor responsável: '+replyLabels[key]} className={field+(!editing?' bg-muted/40':'')} disabled={!editing} value={systemSector(knowledge,key)} onChange={e=>{setRuleStatus(prev=>({...prev,[key]:''}));setKnowledge({...knowledge,systemSectors:{...knowledge.systemSectors,[key]:e.target.value as Sector}});}}>{sectors.map(id=><option key={id} value={id}>{labels[id]}</option>)}</select></label>
                <label className="block space-y-1 text-sm"><span className="font-medium">Resposta padrão</span>
                  <textarea aria-label={'Resposta padrão: '+replyLabels[key]} className={field+(!editing?' bg-muted/40':'')} readOnly={!editing} rows={key==='asoForm'?14:key==='serviceInfo'?9:4} maxLength={1900} value={knowledge.systemReplies[key]} onChange={e=>{setRuleStatus(prev=>({...prev,[key]:''}));setKnowledge({...knowledge,systemReplies:{...knowledge.systemReplies,[key]:e.target.value}});}}/>
                </label>
                <label className="block space-y-1 text-sm"><span className="block font-medium">Sinônimos / gatilhos adicionais</span>
                  <textarea aria-label={'Gatilhos adicionais '+replyLabels[key]} className={field+(!editing?' bg-muted/40':'')} readOnly={!editing} rows={3} value={(knowledge.systemKeywords?.[key]??[]).join('\n')} onChange={e=>{setRuleStatus(prev=>({...prev,[key]:''}));setKnowledge({...knowledge,systemKeywords:{...knowledge.systemKeywords,[key]:e.target.value?e.target.value.split('\n'):[]}});}} placeholder={editing?'Uma expressão por linha':'Nenhum gatilho adicional cadastrado'}/>
                </label>
                {ruleActions({kind:'standard',key},standardExamples[key],editing)}
              </article>;
            })}
          </div>}
        </fieldset></section>
        <aside className="rounded-lg border p-4 sm:p-5 space-y-4" aria-label="Simulador do agente">
          <div><h2 className="text-lg font-semibold">Simulador de conversa</h2><p className="text-sm text-muted-foreground">Não envia mensagens nem grava o histórico. Use somente perguntas fictícias, sem nomes, CPF, dados de saúde ou contatos.</p></div>
          <label className="block space-y-1 text-sm">Versão para simular<select className={field} value={simSource} onChange={e=>setSimSource(e.target.value as 'draft'|'published')}><option value="draft">Rascunho, inclusive alterações na tela</option><option value="published">Versão ativa</option></select></label>
          <label className="block space-y-1 text-sm">Estado da conversa<select className={field} value={simState} onChange={e=>setSimState(e.target.value as ConversationState)}><option value="new">Nova conversa</option><option value="address_answered">Endereço já foi orientado</option><option value="human_active">Atendimento humano em andamento</option></select></label>
          <form onSubmit={simulate} className="space-y-2"><label className="block space-y-1 text-sm">Mensagem do cliente<textarea className={field} rows={4} maxLength={4000} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Ex.: Quero agendar um ASO."/></label><div className="flex gap-2"><button type="submit" className={primary} disabled={busy||!question.trim()}>Simular resposta</button><button type="button" className={button} onClick={()=>{setSimulation(null);setQuestion('');setSimState('new');}}>Nova conversa</button></div></form>
          {simulation&&<div className="space-y-3 rounded-lg bg-muted/50 p-3" aria-live="polite"><div className="text-xs text-muted-foreground">{labels[simulation.sector]} · {sources[simulation.source]??simulation.source}{simulation.title?' · '+simulation.title:''}</div><div className="rounded-lg border bg-background p-3 whitespace-pre-wrap text-sm">{simulation.body??'Nenhuma resposta automática. Encaminhar para revisão humana ou manter o bot pausado.'}</div></div>}
        </aside>
      </div>
    </>}
  </main>;
}
