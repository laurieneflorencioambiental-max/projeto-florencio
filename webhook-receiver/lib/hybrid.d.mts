import type {Knowledge,ConversationState,Simulation} from './training.mjs';
export function simulateHybrid(text:string,knowledge:Knowledge,state?:ConversationState):Promise<Simulation & {approvedId?:string}>;
