import {isListingId} from './model.mjs';
export const INVITE_STATUS=Object.freeze({pending:'Afventer',in_progress:'Oprettelse i gang',accepted:'Aktiveret',expired:'Udløbet',revoked:'Tilbagekaldt'});
export const INVITE_TYPES=Object.freeze({company:'Virksomhed',person:'Privatkunde'});
const emailPattern=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const validEmail=v=>typeof v==='string'&&v.length<=254&&emailPattern.test(v);
const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
export function normalizeInviteCode(value){
 const code=String(value??'').trim().toUpperCase();
 if(!/^KR-[0-9A-F]{48}$/.test(code))throw Error('Indsæt hele invitationskoden fra administratoren.');
 return code;
}
export async function hashInviteCode(code){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalizeInviteCode(code)))))}
export function normalizeInviteDraft(data){
 const email=String(data.email??'').trim().toLowerCase(),recipientName=String(data.recipientName??'').trim(),accountType=data.accountType;
 if(!Object.hasOwn(INVITE_TYPES,accountType)||!validEmail(email)||recipientName.length<2||recipientName.length>160||data.deliveryConfirmed!==true)throw Error('Vælg kontotype, udfyld navn og e-mail, og bekræft sikker levering af koden.');
 return {email,recipientName,accountType,deliveryConfirmed:true};
}
export function generateInviteCode(){return 'KR-'+hex(crypto.getRandomValues(new Uint8Array(24))).toUpperCase()}
export function validateInviteActivation(input){
 const email=String(input.email??'').trim().toLowerCase(),code=normalizeInviteCode(input.code),password=input.password;
 if(!validEmail(email))throw Error('Angiv den e-mail, invitationen er sendt til.');
 if(typeof password!=='string'||password.length<12||new TextEncoder().encode(password).byteLength>72)throw Error('Vælg en unik adgangskode på mindst 12 tegn og højst 72 bytes.');
 if(input.passwordConfirm!==undefined&&password!==input.passwordConfirm)throw Error('Adgangskoderne er ikke ens.');
 return {email,code,password};
}
export function normalizeInvites(rows){
 if(!Array.isArray(rows)||rows.length>100)throw Error('Ugyldig invitationsliste.');
 const seen=new Set();
 return rows.map(r=>{
  if(!r||!isListingId(r.id)||seen.has(r.id)||!validEmail(r.email)||typeof r.recipient_name!=='string'||r.recipient_name.length<2||r.recipient_name.length>160||!Object.hasOwn(INVITE_TYPES,r.account_type)||!Object.hasOwn(INVITE_STATUS,r.invite_status)||!Number.isFinite(Date.parse(r.created_at))||!Number.isFinite(Date.parse(r.expires_at))||!(r.redeemed_at===null||Number.isFinite(Date.parse(r.redeemed_at)))||(r.invite_status==='accepted')!==(r.redeemed_at!==null))throw Error('Ugyldig invitation.');
  seen.add(r.id);return Object.fromEntries(['id','email','recipient_name','account_type','invite_status','created_at','expires_at','redeemed_at'].map(k=>[k,r[k]]));
 });
}
