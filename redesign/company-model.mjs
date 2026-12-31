import {isListingId} from './model.mjs';
import {BILLING_LABELS} from './billing-model.mjs';

export const LEAD_STAGES=Object.freeze({
 new:'Ny',contacted:'Kontaktet',quote_sent:'Tilbud sendt',won:'Opgave aftalt',not_relevant:'Ikke relevant'
});
export const LEAD_KINDS=Object.freeze(['job','inquiry']);
export const leadKey=(kind,id)=>kind+':'+String(id).toLowerCase();
export function validateLeadStage(kind,id,stage){
 if(!LEAD_KINDS.includes(kind)||!isListingId(id)||!Object.hasOwn(LEAD_STAGES,stage))throw Error('Ugyldig opgave eller arbejdsstatus.');
 return true;
}
export function normalizeLeadStages(rows){
 if(!Array.isArray(rows)||rows.length>200)throw Error('Ugyldige arbejdsstatusser.');
 const out=new Map();
 for(const row of rows){
  if(!row||row.stage==='new')throw Error('Ugyldig gemt arbejdsstatus.');
  validateLeadStage(row.kind,row.source_id,row.stage);
  if(!Number.isFinite(Date.parse(row.updated_at)))throw Error('Ugyldig statustid.');
  const key=leadKey(row.kind,row.source_id);
  if(out.has(key))throw Error('Dublet i arbejdsstatus.');
  out.set(key,row.stage);
 }
 return out;
}
const price=v=>Number.isSafeInteger(v)&&v>0;
const validDate=v=>v===null||typeof v==='string'&&Number.isFinite(Date.parse(v));
export function normalizeCompanySubscription(v){
 if(!v||!Object.hasOwn(BILLING_LABELS,v.billing_status)||typeof v.processor_connected!=='boolean'||typeof v.customer_mode!=='boolean'
 ||v.launch_price_ore!==null&&!price(v.launch_price_ore)||!validDate(v.paid_until))throw Error('Ugyldig abonnementsstatus.');
 const noPlan=v.plan_code===null&&v.plan_name===null&&v.monthly_amount_ore===null&&v.paid_until===null;
 const plan=typeof v.plan_code==='string'&&/^[a-z0-9_-]{1,30}$/.test(v.plan_code)&&typeof v.plan_name==='string'&&v.plan_name.length>0&&v.plan_name.length<=100&&price(v.monthly_amount_ore);
 if(!noPlan&&!plan||noPlan&&!['trial','not_paying'].includes(v.billing_status)||v.billing_status==='paying'&&v.paid_until===null)throw Error('Ugyldig abonnementspakke.');
 return Object.fromEntries(['billing_status','plan_code','plan_name','monthly_amount_ore','paid_until','processor_connected','customer_mode','launch_price_ore'].map(k=>[k,v[k]]));
}
function contains(row,search){
 const q=String(search??'').trim().toLocaleLowerCase('da-DK');
 return !q||[row.title,row.city,row.industry,row.description,row.authority,row.geography].some(v=>String(v??'').toLocaleLowerCase('da-DK').includes(q));
}
export function filterCompanyLeads(rows,kind,stages,{search='',stage='all'}={}){
 if(!LEAD_KINDS.includes(kind)||stage!=='all'&&!Object.hasOwn(LEAD_STAGES,stage))return [];
 return rows.filter(r=>contains(r,search)&&(stage==='all'||(stages.get(leadKey(kind,r.id))||'new')===stage));
}
export function filterCompanyTenders(rows,search=''){return rows.filter(r=>contains(r,search))}
