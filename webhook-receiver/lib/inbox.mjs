import {createHmac} from 'node:crypto';
const project='studio-4254367347-1a796';
const base='https://firestore.googleapis.com/v1/projects/'+project+'/databases/crm-whatsapp/documents/whatsapp-test-inbox';
const str=stringValue=>({stringValue});
const digest=(secret,kind,id)=>createHmac('sha256',secret).update(kind+':').update(id).digest('hex');
/** Stable opaque identifier, identical to the existing handoff document key.
 * Only canonical WhatsApp digits are accepted; no phone is written into history.
 */
export function conversationId(secret,recipient){
 if(typeof secret!=='string'||!secret||typeof recipient!=='string'||!/^\d{10,15}$/.test(recipient))throw Error('invalid_conversation_identity');
 return digest(secret,'human-handoff',recipient);
}
export function fictionalText(value){
  if(typeof value!=='string')return null;
  const text=value.trim();
  if(!text||text.length>500||/[\x00-\x08\x0b-\x1f]/.test(text)||/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(text)||/(?:\d[ .()-]*){5,}/.test(text)||/\b(?:cpf|rg|senha|prontu[aá]rio|laudo|resultado de exame)\s*:/i.test(text))return null;
  return text;
}
export function inboundPreview(message){
  const body=message?.type==='text'&&typeof message.text?.body==='string'?message.text.body:'';
  return /^teste\s*:/i.test(body)?fictionalText(body.replace(/^teste\s*:\s*/i,''))??'[Conteúdo não armazenado]':'[Mensagem recebida sem marcador TESTE; conteúdo não armazenado]';
}
export async function recordInbox({id,direction,body,status,at,recipient},accessToken,secret,request=fetch){
  const conversation=conversationId(secret,recipient);
  const key=digest(secret,'inbox',direction+':'+id);
  const url=new URL(base);url.searchParams.set('documentId',key);
  const response=await request(url,{method:'POST',headers:{authorization:'Bearer '+accessToken,'content-type':'application/json'},body:JSON.stringify({fields:{environment:str('test'),conversation:str('test-recipient'),conversationId:str(conversation),direction:str(direction),body:str(body),status:str(status),createdAt:{timestampValue:at}}}),redirect:'error',signal:AbortSignal.timeout(8000)});
  if(response.status===409)return {key,created:false};
  if(!response.ok)throw Error('inbox_write_failed');
  return {key,created:true};
}
export async function updateInbox(key,status,token,request=fetch){
  const url=new URL(base+'/'+key);url.searchParams.append('updateMask.fieldPaths','status');
  const response=await request(url,{method:'PATCH',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({fields:{status:str(status)}}),redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('inbox_update_failed');
}

