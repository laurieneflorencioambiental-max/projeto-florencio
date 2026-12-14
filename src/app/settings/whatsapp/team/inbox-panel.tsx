'use client';
import {useEffect,useState,useRef,type FormEvent} from 'react';
import type {User} from 'firebase/auth';
const sectorLabels:Record<string,string>={agendamento:'Agendamento',documentos:'Documentação',comercial:'Comercial',financeiro:'Financeiro',area_tecnica:'Área técnica',central_relacionamento:'Central de relacionamento'};
type Transfer={id:string;sector:string;assignee:string|null;assigneeUid:string|null;updatedAt:string;targets:{uid:string;label:string;sectors:string[]}[]};
type Conversation={id:string;sector:string;assignee:string|null;status:string;updatedAt:string};
type Message={id:string;at:string;direction:string;status:string;body:string};
const labels:Record<string,string>={received:'Recebida',accepted:'Aceita pela Meta',claimed:'Em processamento',rejected:'Não enviada',uncertain:'Resultado incerto'};
const directions:Record<string,string>={incoming:'Cliente de teste',automatic:'Bot',manual:'Equipe',device:'WhatsApp Business'};
export function InboxPanel({user,isolated}:{user:User;isolated:boolean}){
 const [body,setBody]=useState('');
 const [messages,setMessages]=useState<Message[]>([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[hasMore,setHasMore]=useState(false),[available,setAvailable]=useState(false);
 const [transfer,setTransfer]=useState<Transfer|null>(null),[sector,setSector]=useState(''),[target,setTarget]=useState('');
 const sending=useRef(false),selection=useRef(''),generation=useRef(0);
 const [conversations,setConversations]=useState<Conversation[]>([]),[selected,setSelected]=useState('');
 async function request(method='GET',payload?:unknown,id=selection.current){
  return fetch('/api/whatsapp/inbox'+(id?'?conversationId='+encodeURIComponent(id):''),{method,headers:{Authorization:'Bearer '+await user.getIdToken(),...(isolated?{'X-WhatsApp-Test-Auth':'isolated'}:{}),...(payload?{'Content-Type':'application/json'}:{})},body:payload?JSON.stringify(payload):undefined,cache:'no-store'});
 }
 async function refresh(){
  const current=++generation.current,id=selection.current;
  try{
   let response=await request('GET',undefined,id);
   if(response.status===403&&id)response=await request('GET',undefined,'');
   if(current!==generation.current)return;
   if(!response.ok)throw Error('unavailable');
   const data=await response.json();if(current!==generation.current)return;
   if(selection.current!==(data.selectedId??'')){setBody('');setSector('');setTarget('');}selection.current=data.selectedId??'';setSelected(selection.current);setConversations(data.conversations??[]);setMessages(data.messages??[]);setHasMore(!!data.hasMore);setTransfer(data.transfer??null);setAvailable(true);
  }catch{if(current===generation.current){setMessages([]);setAvailable(false);setTransfer(null);setConversations([]);selection.current='';setSelected('');}}
 }
 function selectConversation(id:string){
  if(sending.current||id===selection.current)return;
  selection.current=id;setSelected(id);setMessages([]);setBody('');setTransfer(null);setHasMore(false);setSector('');setTarget('');setNotice('');void refresh();
 }
 useEffect(()=>{generation.current++;selection.current='';setSelected('');setConversations([]);setMessages([]);setTransfer(null);setAvailable(false);void refresh();const timer=setInterval(()=>void refresh(),15000);return()=>{generation.current++;clearInterval(timer);};},[user,isolated]);
 async function send(e:FormEvent){
  e.preventDefault();const id=selection.current;
  if(sending.current||!available||!id||transfer?.id!==id||!body.trim())return;
  sending.current=true;setBusy(true);setNotice('');
  try{
   const response=await request('POST',{id:crypto.randomUUID(),body:body.trim()},id);
   const data=await response.json();
   if(data.status==='accepted'){setBody('');setNotice('Mensagem aceita pela Meta para a conversa selecionada.');}
   else if(data.status==='uncertain'||data.status==='already_claimed'){setBody('');setNotice('Envio não confirmado. Confira o WhatsApp antes de tentar novamente.');}
   else if(data.status==='forbidden')setNotice('Conversa não habilitada para envio ao contato de teste autorizado.');
   else if(data.status==='invalid')setNotice('Use apenas texto fictício, sem dados pessoais.');
   else setNotice('Envio não realizado. Confira a autorização e o receptor de testes.');
  }catch{setBody('');setNotice('Resultado não confirmado. Confira o WhatsApp antes de tentar novamente.');}
  finally{sending.current=false;setBusy(false);await refresh();}
 }
 async function move(e:FormEvent){
  e.preventDefault();if(sending.current||!transfer||!sector||!target)return;
  sending.current=true;setBusy(true);setNotice('');
  try{
   const response=await request('PATCH',{id:transfer.id,sector,targetUid:target==='queue'?null:target,expectedUpdatedAt:transfer.updatedAt});
   const data=await response.json();
   if(response.ok&&data.status==='transferred'){setNotice('Conversa transferida. O bot continuará pausado enquanto o novo setor assume o atendimento.');setSector('');setTarget('');}
   else if(data.status==='target_unavailable')setNotice('O atendente não está mais disponível para este setor. Atualize e tente novamente.');
   else if(data.status==='conflict')setNotice('O atendimento mudou. Confira a atualização e tente novamente.');
   else setNotice('Transferência não realizada. Confira as permissões.');
  }catch{setNotice('Não foi possível confirmar a transferência. Atualize a conversa antes de tentar novamente.');}
  finally{sending.current=false;setBusy(false);await refresh();}
 }
 return <section className="rounded-lg border overflow-hidden bg-card"><div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><h2 className="text-lg font-semibold">Conversas</h2><button type="button" className="rounded border px-3 py-2 text-sm" disabled={busy} onClick={()=>void refresh()}>Atualizar</button></div>
 <details className="px-4 py-2 text-xs text-muted-foreground border-b"><summary className="cursor-pointer">Regras do ambiente de testes</summary><p className="pt-1">Apenas mensagens recebidas iniciadas por TESTE: podem ter texto armazenado. O histórico mostra as últimas 100 mensagens de teste. Respostas automáticas não aprovadas aparecem sem conteúdo.</p></details><div className={available?'grid lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)]':'p-4'}>
 {available&&<aside aria-label="Conversas ativas" className="min-w-0 border-b lg:border-b-0 lg:border-r p-3 space-y-2"><h3 className="text-sm font-semibold">Ativas ({conversations.length})</h3>{conversations.length===0?<p className="text-sm text-muted-foreground">Nenhuma conversa ativa.</p>:<div className="grid max-h-64 lg:max-h-[36rem] overflow-y-auto gap-2">{conversations.map(item=><button key={item.id} type="button" disabled={busy} aria-pressed={selected===item.id} onClick={()=>selectConversation(item.id)} className={'rounded border p-3 text-left text-sm '+(selected===item.id?'border-primary bg-primary/10':'')}><span className="block font-medium">Conversa {item.id.slice(0,8)}</span><span className="block text-muted-foreground">{sectorLabels[item.sector]??item.sector} · {item.assignee??'Sem responsável'} · {item.status==='pendente'?'Pendente':'Em atendimento'}</span></button>)}</div>}</aside>}
 {!available?<p role="status">Caixa de entrada indisponível ou sem atendimento atribuído.</p>:<div className="min-w-0 p-3 space-y-3"><div className="h-[20rem] sm:h-[24rem] overflow-y-auto rounded border bg-muted/10 p-3 space-y-3" aria-label="Histórico das mensagens">{hasMore&&<p className="text-xs text-muted-foreground">Existem mensagens anteriores não exibidas.</p>}{!messages.length?<p className="text-muted-foreground">Sem histórico registrado ainda.</p>:messages.map(m=><article key={m.id} className={'rounded-md p-3 max-w-[90%] '+(m.direction==='incoming'?'border mr-auto':'bg-primary/10 ml-auto')}><div className="text-xs text-muted-foreground flex flex-wrap gap-2"><span>{directions[m.direction]??m.direction}</span><time dateTime={m.at}>{new Date(m.at).toLocaleString('pt-BR')}</time><span>{m.direction==='device'?'Registrada':labels[m.status]??m.status}</span></div><p className="whitespace-pre-wrap break-words">{m.body}</p></article>)}</div>
 {transfer&&<details key={selected} className="rounded border p-3"><summary className="cursor-pointer text-sm font-medium">Transferir conversa</summary><form className="mt-3 space-y-3" onSubmit={move}><p className="text-sm">Setor atual: <strong>{sectorLabels[transfer.sector]}</strong> · Responsável: <strong>{transfer.assignee??'Sem responsável'}</strong></p><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Setor de destino<select className="block w-full rounded border bg-background p-2" value={sector} onChange={e=>{setSector(e.target.value);setTarget('');}} required><option value="">Selecione o setor</option>{Object.entries(sectorLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label className="text-sm">Atendente de destino<select className="block w-full rounded border bg-background p-2" value={target} onChange={e=>setTarget(e.target.value)} disabled={!sector} required><option value="">Selecione o atendente</option>{sector&&<option value="queue">Sem responsável — fila do setor</option>}{transfer.targets.filter(m=>m.sectors.includes(sector)&&(m.uid!==transfer.assigneeUid||sector!==transfer.sector)).map(m=><option key={m.uid} value={m.uid}>{m.label}</option>)}</select></label></div><p className="text-xs text-muted-foreground">A conversa ficará pendente para o destino, com histórico preservado e bot pausado. Apenas atendentes disponíveis aparecem na lista.</p><button type="submit" disabled={busy||!sector||!target||(target==='queue'&&!transfer.assigneeUid&&sector===transfer.sector)} className="rounded border px-4 py-2 text-sm disabled:opacity-50">Transferir atendimento de teste</button></form></details>}
 {transfer&&<form className="space-y-2" onSubmit={send}><label className="block text-sm font-medium" htmlFor="inbox-body">Mensagem de teste</label><textarea id="inbox-body" className="w-full rounded border bg-background p-3" value={body} onChange={e=>setBody(e.target.value)} maxLength={500} rows={2} required placeholder="Ex.: O atendimento de teste foi recebido."/><p className="text-xs text-muted-foreground">Somente o contato de teste autorizado. {body.length}/500</p><button type="submit" disabled={busy||!body.trim()||transfer.id!==selected} className="rounded bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50">{busy?'Enviando...':'Enviar mensagem de teste'}</button></form>}</div>}</div>
 {notice&&<p role="status" className="m-3 rounded border p-2 text-sm">{notice}</p>}</section>;
}
