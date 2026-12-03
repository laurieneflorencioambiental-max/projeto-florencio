'use client';
import {useEffect,useState,useRef,type FormEvent} from 'react';
import type {User} from 'firebase/auth';
const sectorLabels:Record<string,string>={agendamento:'Agendamento',documentos:'Documentação',comercial:'Comercial',financeiro:'Financeiro',area_tecnica:'Área técnica',central_relacionamento:'Central de relacionamento'};
type Transfer={id:string;sector:string;assignee:string|null;assigneeUid:string|null;updatedAt:string;targets:{uid:string;label:string;sectors:string[]}[]};
type Message={id:string;at:string;direction:string;status:string;body:string};
const labels:Record<string,string>={received:'Recebida',accepted:'Aceita pela Meta',claimed:'Em processamento',rejected:'Não enviada',uncertain:'Resultado incerto'};
const directions:Record<string,string>={incoming:'Cliente de teste',automatic:'Bot',manual:'Equipe',device:'WhatsApp Business'};
export function InboxPanel({user,isolated}:{user:User;isolated:boolean}){
 const [messages,setMessages]=useState<Message[]>([]),[body,setBody]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[hasMore,setHasMore]=useState(false),[available,setAvailable]=useState(false);
 const [transfer,setTransfer]=useState<Transfer|null>(null),[sector,setSector]=useState(''),[target,setTarget]=useState('');
 const sending=useRef(false);
 async function request(method='GET',payload?:unknown){
  return fetch('/api/whatsapp/inbox',{method,headers:{Authorization:'Bearer '+await user.getIdToken(),...(isolated?{'X-WhatsApp-Test-Auth':'isolated'}:{}),...(payload?{'Content-Type':'application/json'}:{})},body:payload?JSON.stringify(payload):undefined,cache:'no-store'});
 }
 async function refresh(){
  try{const response=await request();if(!response.ok){setMessages([]);setAvailable(false);setTransfer(null);return;}const data=await response.json();setMessages(data.messages??[]);setHasMore(!!data.hasMore);setTransfer(data.transfer??null);setAvailable(true);}catch{setMessages([]);setAvailable(false);setTransfer(null);}
 }
 useEffect(()=>{setMessages([]);setAvailable(false);void refresh();const timer=setInterval(()=>void refresh(),15000);return()=>clearInterval(timer);},[user,isolated]);
 async function send(e:FormEvent){
  e.preventDefault();if(sending.current||!available||!body.trim())return;
  sending.current=true;setBusy(true);setNotice('');
  try{
   const response=await request('POST',{id:crypto.randomUUID(),body:body.trim()});
   const data=await response.json();
   if(data.status==='accepted'){setBody('');setNotice('Mensagem aceita pela Meta. O bot foi pausado.');}
   else if(data.status==='invalid')setNotice('Use apenas texto de teste, sem documentos, e-mails ou identificadores.');
   else if(data.status==='uncertain'||data.status==='already_claimed'){setBody('');setNotice('Envio não confirmado. Confira o WhatsApp antes de tentar novamente.');}
   else setNotice('Envio não realizado. Confira sua autorização e a conexão de testes.');
  }catch{setBody('');setNotice('Resultado não confirmado. Confira o WhatsApp antes de enviar novamente.');}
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
 return <section className="rounded-lg border p-5 space-y-4"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-xl font-semibold">Caixa de entrada compartilhada • WhatsApp de testes</h2><p className="text-sm text-muted-foreground">Conversa única com o destinatário de teste autorizado. Não use conteúdo real.</p></div><button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void refresh()}>Atualizar conversa</button></div>
 <p className="text-xs text-muted-foreground">Apenas mensagens recebidas iniciadas por TESTE: podem ter texto armazenado. O histórico mostra as últimas 100 mensagens de teste. Respostas automáticas não aprovadas aparecem sem conteúdo.</p>
 {!available?<p role="status">Caixa de entrada indisponível ou sem atendimento atribuído.</p>:<><div className="max-h-96 overflow-y-auto rounded border p-4 space-y-3" aria-label="Histórico das mensagens">{hasMore&&<p className="text-xs text-muted-foreground">Existem mensagens anteriores não exibidas.</p>}{!messages.length?<p className="text-muted-foreground">Sem histórico registrado ainda.</p>:messages.map(m=><article key={m.id} className={'rounded-md p-3 max-w-[90%] '+(m.direction==='incoming'?'border mr-auto':'bg-primary/10 ml-auto')}><div className="text-xs text-muted-foreground flex flex-wrap gap-2"><span>{directions[m.direction]??m.direction}</span><time dateTime={m.at}>{new Date(m.at).toLocaleString('pt-BR')}</time><span>{m.direction==='device'?'Registrada':labels[m.status]??m.status}</span></div><p className="whitespace-pre-wrap break-words">{m.body}</p></article>)}</div>
 {transfer&&<form className="rounded border p-3 space-y-3" onSubmit={move}><h3 className="font-semibold">Transferir conversa</h3><p className="text-sm">Setor atual: <strong>{sectorLabels[transfer.sector]}</strong> · Responsável: <strong>{transfer.assignee??'Sem responsável'}</strong></p><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Setor de destino<select className="block w-full rounded border bg-background p-2" value={sector} onChange={e=>{setSector(e.target.value);setTarget('');}} required><option value="">Selecione o setor</option>{Object.entries(sectorLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label className="text-sm">Atendente de destino<select className="block w-full rounded border bg-background p-2" value={target} onChange={e=>setTarget(e.target.value)} disabled={!sector} required><option value="">Selecione o atendente</option>{sector&&<option value="queue">Sem responsável — fila do setor</option>}{transfer.targets.filter(m=>m.sectors.includes(sector)&&(m.uid!==transfer.assigneeUid||sector!==transfer.sector)).map(m=><option key={m.uid} value={m.uid}>{m.label}</option>)}</select></label></div><p className="text-xs text-muted-foreground">A conversa ficará pendente para o destino, com histórico preservado e bot pausado. Apenas atendentes disponíveis aparecem na lista.</p><button type="submit" disabled={busy||!sector||!target||(target==='queue'&&!transfer.assigneeUid&&sector===transfer.sector)} className="rounded border px-4 py-2 text-sm disabled:opacity-50">Transferir atendimento de teste</button></form>}
 <form className="space-y-2" onSubmit={send}><label className="block text-sm font-medium" htmlFor="inbox-body">Mensagem manual fictícia</label><textarea id="inbox-body" className="w-full rounded border bg-background p-3" value={body} onChange={e=>setBody(e.target.value)} maxLength={500} rows={3} required placeholder="Ex.: O atendimento de teste foi recebido."/><p className="text-xs text-muted-foreground">O sistema adiciona TESTE: e pausa o bot. Envio apenas ao contato autorizado. {body.length}/500</p><button type="submit" disabled={busy||!body.trim()} className="rounded bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50">{busy?'Enviando...':'Enviar mensagem de teste'}</button></form></>}
 {notice&&<p role="status" className="rounded border p-2">{notice}</p>}</section>;
}
