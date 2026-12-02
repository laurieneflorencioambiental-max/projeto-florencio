export type Sector = 'agendamento'|'documentos'|'comercial'|'financeiro'|'area_tecnica'|'central_relacionamento';
export type RuleEntry = {id:string;title:string;keywords:string[];synonyms?:string[];response:string;enabled:boolean};
export type SystemReplies = {asoForm:string;serviceInfo:string;addressReply:string;handoffReply:string};
export type Knowledge = {schemaVersion:1;context:string;systemReplies:SystemReplies;systemKeywords?:Partial<Record<keyof SystemReplies,string[]>>;systemSectors?:Partial<Record<keyof SystemReplies,Sector>>;sectors:Record<Sector,{context:string;entries:RuleEntry[]}>};
export type ConversationState = 'new'|'address_answered'|'human_active';
export type Simulation = {sector:Sector;body:string|null;source:string;entryId?:string;title?:string;nextState:ConversationState};
export const SECTORS:Sector[];
export const DEFAULT_SYSTEM_SECTORS:Readonly<Record<keyof SystemReplies,Sector>>;
export function systemSector(knowledge:Knowledge,key:keyof SystemReplies):Sector;
export function defaultKnowledge():Knowledge;
export function validateKnowledge(value:unknown):Knowledge;
export function simulateKnowledge(text:string,knowledge:Knowledge,state?:ConversationState):Simulation;

export type TestRoster=Record<Sector,string[]>;
export function defaultTestRoster():TestRoster;
export function validateTestRoster(value:unknown):TestRoster;
export function chooseTestAttendant(roster:TestRoster,sector:Sector,previous?:string):string|null;
export function readTestRoster(project:string,token:string,request?:typeof fetch):Promise<{roster:TestRoster;revision:number;updateTime:string|null}>;
