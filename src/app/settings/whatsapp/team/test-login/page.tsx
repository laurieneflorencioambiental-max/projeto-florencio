'use client';
import {useEffect,useState} from 'react';
import {getApps,initializeApp} from 'firebase/app';
import {getAuth,setPersistence,inMemoryPersistence,onAuthStateChanged,type Auth,type User} from 'firebase/auth';
import {TeamView} from '../team-view';

export default function IsolatedTestLogin(){
  const [auth,setAuth]=useState<Auth|null>(null);
  const [user,setUser]=useState<User|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;let unsubscribe:(()=>void)|undefined;
    async function start(){
      const apiKey=process.env.NEXT_PUBLIC_WHATSAPP_TEST_AUTH_API_KEY;
      const projectId=process.env.NEXT_PUBLIC_WHATSAPP_TEST_AUTH_PROJECT_ID;
      const appId=process.env.NEXT_PUBLIC_WHATSAPP_TEST_AUTH_APP_ID;
      if(!apiKey||projectId!=='florencio-whatsapp-auth-teste'||!appId)throw Error('disabled');
      const name='whatsapp-isolated-auth';
      const app=getApps().find(a=>a.name===name)??initializeApp({apiKey,projectId,appId,authDomain:projectId+'.firebaseapp.com'},name);
      const isolatedAuth=getAuth(app);
      await setPersistence(isolatedAuth,inMemoryPersistence);
      if(!active)return;
      setAuth(isolatedAuth);
      unsubscribe=onAuthStateChanged(isolatedAuth,u=>{setUser(u);setLoading(false);},()=>{setError(true);setLoading(false);});
    }
    void start().catch(()=>{if(active){setError(true);setLoading(false);}});
    return()=>{active=false;unsubscribe?.();};
  },[]);
  if(error)return <main className="p-6">Autenticação isolada indisponível neste ambiente.</main>;
  return <TeamView auth={auth} user={user} isUserLoading={loading} isolated/>;
}
