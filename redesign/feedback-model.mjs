export const FEEDBACK_CATEGORIES=Object.freeze({bug:'Fejl eller problem',idea:'Forslag til forbedring',other:'Andet'});
export const FEEDBACK_STATUSES=Object.freeze({new:'Modtaget',in_review:'Under behandling',resolved:'Afsluttet'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateFeedback(category,body){
 const clean=typeof body==='string'?body.trim():'';
 if(!Object.hasOwn(FEEDBACK_CATEGORIES,category)||[...clean].length<10||[...clean].length>1000)throw new Error('Vælg en kategori, og skriv mellem 10 og 1.000 tegn.');
 return {category,body:clean};
}
export function normalizeFeedback(rows,limit=100){
 if(!Array.isArray(rows)||rows.length>limit)throw new Error('Feedbacklisten kunne ikke bekræftes.');
 const ids=new Set();
 return rows.map(r=>{
  if(!r||!uuid.test(r.id)||ids.has(r.id)||!['person','company'].includes(r.account_type)||!Object.hasOwn(FEEDBACK_STATUSES,r.status)||typeof r.created_at!=='string'||typeof r.updated_at!=='string'||!Number.isFinite(Date.parse(r.created_at))||!Number.isFinite(Date.parse(r.updated_at)))throw new Error('Feedbacklisten kunne ikke bekræftes.');
  ids.add(r.id);const d=validateFeedback(r.category,r.body);
  return {id:r.id,account_type:r.account_type,...d,status:r.status,created_at:r.created_at,updated_at:r.updated_at};
 });
}
export function validateFeedbackStatus(row,status){
 if(!uuid.test(row?.id)||!Object.hasOwn(FEEDBACK_STATUSES,row.status)||!Object.hasOwn(FEEDBACK_STATUSES,status))throw new Error('Ugyldig feedbackstatus.');
}
