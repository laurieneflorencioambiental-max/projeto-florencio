'use client';

import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';

type Conversation={id:string;label:string};
type Message={id:string;text:string};
const statusLabels:Record<string,string>={
 not_configured:'A leitura da base Spark ainda não está liberada para este deploy.',
 fixtures_missing:'As conversas fictícias ainda não foram preparadas na base Spark.',
 forbidden:'Só a gestão pode consultar estas conversas de homologação.',
 disabled:'A caixa Spark está disponível apenas no ambiente de homologação.',
};

export function SparkInboxPanel({user}:{user:User}){
 const [conversations,setConversations]=useState<Conversation[]>([]);
 const [selected,setSelected]=useState('');
 const [messages,setMessages]=useState<Message[]>([]);
 const [pending,setPending]=useState(false);
 const [notice,setNotice]=useState('');
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);

 async function load(id?:string){
  active.current?.abort();
  const controller=new AbortController();
  active.current=controller;
  setNotice('');setPending(true);setSelected(id??'');setMessages([]);
  if(!id)setConversations([]);
  try{
   const token=await user.getIdToken();
   const response=await fetch('/api/whatsapp/spark-inbox'+(id?'?conversationId='+encodeURIComponent(id):''),{
    headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal,
   });
   const data=await response.json();
   if(controller.signal.aborted)return;
   if(!response.ok||data.source!=='spark'){
    setNotice(statusLabels[data.status]??'Não foi possível consultar a base Spark.');return;
   }
   if(id&&data.selectedId===id&&Array.isArray(data.messages))setMessages(data.messages);
   else if(!id&&Array.isArray(data.conversations))setConversations(data.conversations);
   else setNotice('A resposta não corresponde à conversa selecionada.');
  }catch{
   if(!controller.signal.aborted)setNotice('Não foi possível consultar a base Spark.');
  }finally{
   if(!controller.signal.aborted)setPending(false);
  }
 }
 return <section aria-label="Caixa de entrada Spark" className="space-y-3">
  <p className="text-sm text-muted-foreground">Somente leitura de conversas fictícias. Nenhuma mensagem é enviada.</p>
  <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={pending&&!selected} onClick={()=>void load()}>
   {conversations.length?'Atualizar lista Spark':'Carregar conversas Spark'}
  </button>
  {conversations.length>0&&<div className="grid gap-3 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
   <ul aria-label="Conversas de homologação" className="space-y-2">{conversations.map(item=><li key={item.id}>
    <button type="button" className={'w-full rounded border px-3 py-2 text-left text-sm '+(selected===item.id?'border-primary bg-primary/10':'')} aria-pressed={selected===item.id} onClick={()=>void load(item.id)}>{item.label}</button>
   </li>)}</ul>
   <div className="space-y-2 rounded border p-3 text-sm" aria-label="Histórico da conversa Spark" aria-busy={pending}>
    {!selected?<p className="text-muted-foreground">Selecione uma conversa.</p>:messages.map(item=><p key={item.id}>{item.text}</p>)}
   </div>
  </div>}
  {pending&&<p role="status" className="text-sm">Consultando a base Spark…</p>}
  {notice&&<p role="status" className="text-sm">{notice}</p>}
 </section>;
}
