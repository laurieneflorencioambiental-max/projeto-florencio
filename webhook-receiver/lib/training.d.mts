export type Sector = 'agendamento'|'documentos'|'comercial'|'financeiro'|'area_tecnica'|'central_relacionamento';
export type RuleEntry = {id:string;title:string;keywords:string[];synonyms?:string[];response:string;enabled:boolean};
export type SystemReplies = {asoForm:string;serviceInfo:string;addressReply:string;handoffReply:string};
export type OfficeDay='Mon'|'Tue'|'Wed'|'Thu'|'Fri'|'Sat'|'Sun';
export type OfficeHours={enabled:boolean;days:Record<OfficeDay,{open:string;close:string}|null>;notice:string;handoff:string};
export function defaultOfficeHours():OfficeHours;
export function isBusinessHours(office:OfficeHours,now?:number):boolean;
export type Knowledge = {schemaVersion:1;context:string;officeHours?:OfficeHours;systemReplies:SystemReplies;systemKeywords?:Partial<Record<keyof SystemReplies,string[]>>;systemSectors?:Partial<Record<keyof SystemReplies,Sector>>;sectors:Record<Sector,{context:string;entries:RuleEntry[]}>};
export type ConversationState = 'new'|'address_answered'|'human_active';
export type Simulation = {sector:Sector;body:string|null;source:string;entryId?:string;title?:string;nextState:ConversationState};
export const SECTORS:Sector[];
export const DEFAULT_SYSTEM_SECTORS:Readonly<Record<keyof SystemReplies,Sector>>;
export function systemSector(knowledge:Knowledge,key:keyof SystemReplies):Sector;
export function humanHandoffSector(message:unknown,knowledge:Knowledge):Sector;
export function defaultKnowledge():Knowledge;
export function validateKnowledge(value:unknown):Knowledge;
export function simulateKnowledge(text:string,knowledge:Knowledge,state?:ConversationState):Simulation;

export type TestRoster=Record<Sector,string[]>;
export function defaultTestRoster():TestRoster;
export function validateTestRoster(value:unknown):TestRoster;
export function chooseTestAttendant(roster:TestRoster,sector:Sector,previous?:string):string|null;
export function readTestRoster(project:string,token:string,request?:typeof fetch):Promise<{roster:TestRoster;revision:number;updateTime:string|null}>;

export type TeamAvailability='available'|'busy'|'unavailable';
export type TestMember={uid:string;label:string;sectors:Sector[];availability:TeamAvailability};
export const TEAM_AVAILABILITIES:TeamAvailability[];
export function validateTestMembers(value:unknown):TestMember[];
export function memberMayAccess(item:{assigneeUid:string|null;sector:Sector},member:TestMember|null):boolean;
export function chooseAvailableMember(members:TestMember[],sector:Sector,previous?:string):TestMember|null;
export function readTestMembers(project:string,token:string,request?:typeof fetch):Promise<{members:TestMember[];revision:number;updateTime:string|null}>;

export function pendingTeamNotice(items:{id:string;createdAt:string;status:string}[],previousKeys:Set<string>):{keys:Set<string>;count:number;hasNew:boolean};
