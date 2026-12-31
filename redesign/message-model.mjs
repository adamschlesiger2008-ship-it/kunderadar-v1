import {isListingId} from './model.mjs';
export const MESSAGE_MAX_LENGTH=1500;
export const MESSAGE_PAGE_SIZE=50;
export function validateMessageStart(kind,source,quote=null){
 if(!isListingId(source)||!(kind==='job'&&isListingId(quote)||kind==='inquiry'&&quote===null))throw Error('Ugyldig samtale eller prisforslag.');
}
export function validateMessage(threadId,requestId,body){
 if(!isListingId(threadId)||!isListingId(requestId))throw Error('Ugyldig samtale.');
 const clean=String(body??'').trim();
 if(!clean||[...clean].length>MESSAGE_MAX_LENGTH)throw Error('Skriv en besked på 1–1.500 tegn.');
 return clean;
}
function boundedText(value,max){return typeof value==='string'&&value.trim().length>0&&[...value].length<=max}
function validDate(v){return typeof v==='string'&&Number.isFinite(Date.parse(v))}
export function normalizeInbox(rows){
 if(!Array.isArray(rows)||rows.length>200)throw Error('Indbakken kunne ikke bekræftes.');
 const seen=new Set();
 return rows.map(r=>{
  if(!r||!isListingId(r.thread_id)||!isListingId(r.source_id)||!['job','inquiry'].includes(r.kind)
    ||!boundedText(r.source_title,160)||!boundedText(r.counterpart,160)||!validDate(r.updated_at)
    ||!Number.isInteger(r.unread_count)||r.unread_count<0||r.unread_count>1000||seen.has(r.thread_id))throw Error('Indbakken kunne ikke bekræftes.');
  seen.add(r.thread_id);
  const {thread_id,kind,source_id,source_title,counterpart,updated_at,unread_count}=r;
  return {thread_id,kind,source_id,source_title,counterpart,updated_at,unread_count};
 });
}
export function normalizeMessagePage(rows){
 if(!Array.isArray(rows)||rows.length>MESSAGE_PAGE_SIZE)throw Error('Beskederne kunne ikke bekræftes.');
 const seen=new Set();
 return rows.map(r=>{
  if(!r||!isListingId(r.message_id)||!['mine','theirs'].includes(r.direction)||!boundedText(r.body,MESSAGE_MAX_LENGTH)
    ||!validDate(r.created_at)||typeof r.unread!=='boolean'||(r.direction==='mine'&&r.unread)||seen.has(r.message_id))throw Error('Beskederne kunne ikke bekræftes.');
  seen.add(r.message_id);
  const {message_id,direction,body,created_at,unread}=r;
  return {message_id,direction,body,created_at,unread};
 });
}
export function unreadCount(rows){return (rows||[]).reduce((n,r)=>n+r.unread_count,0)}
export function mergeMessagePages(newer,older){
 const seen=new Set();
 return [...newer,...older].filter(row=>{if(seen.has(row.message_id))return false;seen.add(row.message_id);return true});
}
export function incomingUnread(rows){return (rows||[]).filter(r=>r.direction==='theirs'&&r.unread).map(r=>r.message_id)}
