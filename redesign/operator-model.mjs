// Shared display vocabulary and strict operator decision validation.
import {isListingId} from './model.mjs';
export const REVIEW_LABELS=Object.freeze({
 pending:'Afventer godkendelse',active:'Godkendt · aktiv prøve',expired:'Godkendt · udløbet',
 changes_requested:'Ændringer ønsket',revoked:'Godkendelse trukket tilbage',withdrawn:'Skjult af virksomheden',
 trial_unavailable:'Prøveadgang ikke tilgængelig'
});
export const REASON_LABELS=Object.freeze({
 verified:'Gennemgået og verificeret',cvr_mismatch:'CVR eller virksomhedsnavn stemmer ikke',
 contact_unverified:'Kontaktoplysninger skal kontrolleres',branch_unclear:'Branche skal afklares',
 profile_incomplete:'Profilen mangler oplysninger',duplicate_cvr:'CVR har allerede haft prøveadgang',
 verification_invalid:'Godkendelsen skal kontrolleres igen',other:'Andet – kontakt administratoren'
});
export const CHANGE_REASONS=['cvr_mismatch','contact_unverified','branch_unclear','profile_incomplete','duplicate_cvr','other'];
export const REVOKE_REASONS=['verification_invalid','cvr_mismatch','contact_unverified','branch_unclear','duplicate_cvr','other'];
export const reviewLabel=status=>Object.hasOwn(REVIEW_LABELS,status)?REVIEW_LABELS[status]:'Ukendt status';
export const reasonLabel=reason=>Object.hasOwn(REASON_LABELS,reason)?REASON_LABELS[reason]:'';
export function validateReviewDecision(row,action,reason,checks){
 if(!isListingId(row?.id)||!isListingId(row?.review_version))throw new Error('Ugyldig profil eller gennemgangsversion.');
 if(action==='approve'&&row.review_status==='pending'&&reason==='verified'&&checks===true)return true;
 if(action==='request_changes'&&['pending','trial_unavailable'].includes(row.review_status)&&CHANGE_REASONS.includes(reason))return true;
 if(action==='revoke'&&row.approved===true&&REVOKE_REASONS.includes(reason)&&checks===true)return true;
 throw new Error('Kontrollér status, begrundelse og bekræftelser.');
}
export function normalizeQueue(rows){
 if(!Array.isArray(rows)||rows.length>100)throw new Error('Ugyldigt svar fra godkendelseskøen.');
 const ids=new Set();
 return rows.map(row=>{
  if(!isListingId(row?.id)||!isListingId(row?.review_version)||ids.has(row.id)||typeof row.company_name!=='string'||!/^\d{8}$/.test(row.cvr)||!Object.hasOwn(REVIEW_LABELS,row.review_status))throw new Error('Ugyldig profil i godkendelseskøen.');
  ids.add(row.id);
  // Only projected fields needed by the operator are retained.
  const fields=['id','review_version','company_name','cvr','industry','work_type','description','city','region','contact_email','phone','website','postal_code','hourly_price_dkk_incl_vat','price_note','review_profile_url','public_contact_consent','approved','subscription_until','created_at','review_status','reason_code','reviewed_at'];
  return Object.fromEntries(fields.map(k=>[k,row[k]]));
 });
}
export function normalizeCounts(rows){
 if(!Array.isArray(rows)||rows.length>Object.keys(REVIEW_LABELS).length)throw new Error('Ugyldigt statusoverblik.');
 const out=Object.fromEntries(Object.keys(REVIEW_LABELS).map(k=>[k,0])),seen=new Set();
 for(const row of rows){
  if(!Object.hasOwn(out,row?.review_status)||seen.has(row.review_status)||!Number.isSafeInteger(row.total)||row.total<0)throw new Error('Ugyldigt statusoverblik.');
  out[row.review_status]=row.total;seen.add(row.review_status);
 }
 return out;
}

// Fail closed on missing, inconsistent, fractional or non-finite activity data.
// Retain only declared aggregate fields; never keep an unexpected user payload.
export function normalizeActivity(row){
 const counts=['private_customers','visible_companies','open_invites','activated_invites','open_jobs','jobs_without_quotes','open_inquiries','inquiries_without_quotes','visible_quotes','visible_threads'];
 if(!row||typeof row.snapshot_at!=='string'||!Number.isFinite(Date.parse(row.snapshot_at))||!counts.every(k=>Number.isSafeInteger(row[k])&&row[k]>=0)||row.jobs_without_quotes>row.open_jobs||row.inquiries_without_quotes>row.open_inquiries||row.visible_quotes<row.open_jobs-row.jobs_without_quotes+row.open_inquiries-row.inquiries_without_quotes)throw new Error('Ugyldigt driftsoverblik.');
 return Object.fromEntries(['snapshot_at',...counts].map(k=>[k,row[k]]));
}
