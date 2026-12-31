import {isListingId} from './model.mjs';
export const BILLING_LABELS=Object.freeze({
 paying:'Betaler',former:'Tidligere betalende',past_due:'Betaling mangler',trial:'Gratis prøveperiode',not_paying:'Ikke betalende',unconfirmed:'Ikke bekræftet'
});
export const billingLabel=status=>Object.hasOwn(BILLING_LABELS,status)?BILLING_LABELS[status]:'Ukendt';
const moneyInt=(n,negative=false)=>Number.isSafeInteger(n)&&(negative||n>=0);
const validMonth=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])-01$/.test(s);
export const formatMoney=ore=>moneyInt(ore,true)?new Intl.NumberFormat('da-DK',{style:'currency',currency:'DKK',minimumFractionDigits:ore%100===0?0:2,maximumFractionDigits:2}).format(ore/100):'—';
export function normalizeBillingSettings(v){
 if(!v||typeof v.customer_mode!=='boolean'||typeof v.processor_connected!=='boolean'||typeof v.test_enabled!=='boolean'||v.test_enabled===v.customer_mode)throw Error('Ugyldig betalingsopsætning.');
 return {customer_mode:v.customer_mode,processor_connected:v.processor_connected,test_enabled:v.test_enabled};
}
export function normalizeBillingSummary(v){
 const counts=['paying_count','former_count','past_due_count','trial_count','not_paying_count','unconfirmed_count','total_records'];
 if(!v||!counts.every(k=>moneyInt(v[k]))||!moneyInt(v.mrr_ore)||!moneyInt(v.received_month_ore,true)||!validMonth(v.month_start))throw Error('Ugyldige betalingstal.');
 if(counts.slice(0,-1).reduce((n,k)=>n+v[k],0)!==v.total_records)throw Error('Betalingstællere stemmer ikke.');
 return Object.fromEntries([...counts,'mrr_ore','received_month_ore','month_start'].map(k=>[k,v[k]]));
}
export function normalizeBillingPlans(rows){
 if(!Array.isArray(rows)||rows.length>20)throw Error('Ugyldig abonnementsoversigt.');
 const seen=new Set();
 return rows.map(p=>{
  if(!p||typeof p.code!=='string'||!/^[a-z0-9_-]{1,30}$/.test(p.code)||seen.has(p.code)||typeof p.name!=='string'||p.name.length>100||!moneyInt(p.monthly_price_ore)||p.monthly_price_ore===0||typeof p.launch_available!=='boolean'||!moneyInt(p.paying_count)||!moneyInt(p.former_count)||!moneyInt(p.mrr_ore)||!moneyInt(p.received_month_ore,true))throw Error('Ugyldigt abonnement.');
  seen.add(p.code);return Object.fromEntries(['code','name','monthly_price_ore','launch_available','paying_count','former_count','mrr_ore','received_month_ore'].map(k=>[k,p[k]]));
 });
}
export function normalizeBillingRows(rows){
 if(!Array.isArray(rows)||rows.length>100)throw Error('Ugyldig abonnentoversigt.');
 const seen=new Set();
 return rows.map(r=>{
  if(!r||!isListingId(r.listing_id)||!isListingId(r.identity_version)||typeof r.company_name!=='string'||typeof r.cvr!=='string'||!/^\d{8}$/.test(r.cvr)||typeof r.current_identity!=='boolean'||typeof r.has_paid!=='boolean'||!Object.hasOwn(BILLING_LABELS,r.billing_status)||!moneyInt(r.total_filtered)||r.monthly_amount_ore!==null&&!moneyInt(r.monthly_amount_ore))throw Error('Ugyldig abonnentrække.');
  const key=r.listing_id+':'+r.identity_version;if(seen.has(key))throw Error('Dublet i abonnentoversigt.');seen.add(key);
  return Object.fromEntries(['listing_id','identity_version','company_name','cvr','current_identity','subscription_id','plan_code','plan_name','monthly_amount_ore','subscription_status','paid_until','billing_status','has_paid','total_filtered'].map(k=>[k,r[k]]));
 });
}
export function validateTestBillingAction(row,action,plan,requestId){
 if(!row||!isListingId(row.listing_id)||!isListingId(row.identity_version)||row.current_identity!==true||!isListingId(requestId)||!['start','renew','past_due','cancel'].includes(action))throw Error('Ugyldig testsimulering.');
 if(action==='start'){if(!['intro','basis','pro','business'].includes(plan)||row.subscription_status==='active'&&row.billing_status==='paying')throw Error('Vælg en gyldig testpakke.')}
 else if(plan!==null||!['active','past_due'].includes(row.subscription_status))throw Error('Vælg et eksisterende testabonnement.');
 return true;
}

// Aggregate signed net receipts in integer øre. No inferred historical MRR.
export function normalizeBillingHistory(rows){
 if(!Array.isArray(rows)||rows.length<12||rows.length>240)throw Error('Ugyldig månedshistorik.');
 const months=new Map(),catalog=new Map();
 for(const r of rows){
  if(!r||!validMonth(r.month_start)||typeof r.plan_code!=='string'||!/^[a-z0-9_-]{1,30}$/.test(r.plan_code)||typeof r.plan_name!=='string'||!r.plan_name||r.plan_name.length>100||!moneyInt(r.paid_ore)||!moneyInt(r.refunded_ore)||!moneyInt(r.net_ore,true)||r.paid_ore-r.refunded_ore!==r.net_ore)throw Error('Ugyldige historiske betalingstal.');
  if(catalog.has(r.plan_code)&&catalog.get(r.plan_code)!==r.plan_name)throw Error('Uens pakkenavn.');
  catalog.set(r.plan_code,r.plan_name);
  if(!months.has(r.month_start))months.set(r.month_start,{month_start:r.month_start,plans:[],paid_ore:0,refunded_ore:0,net_ore:0});
  const month=months.get(r.month_start);
  if(month.plans.some(p=>p.plan_code===r.plan_code))throw Error('Dublet i månedshistorik.');
  month.plans.push(Object.fromEntries(['plan_code','plan_name','paid_ore','refunded_ore','net_ore'].map(k=>[k,r[k]])));
  for(const key of ['paid_ore','refunded_ore','net_ore']){month[key]+=r[key];if(!moneyInt(month[key],key==='net_ore'))throw Error('Månedsbeløb er for stort.');}
 }
 const sorted=[...months.values()].sort((a,b)=>b.month_start.localeCompare(a.month_start));
 if(sorted.length!==12||catalog.size>20||sorted.some(m=>m.plans.length!==catalog.size||m.paid_ore-m.refunded_ore!==m.net_ore))throw Error('Ufuldstændig månedshistorik.');
 const monthIndex=s=>Number(s.slice(0,4))*12+Number(s.slice(5,7));
 if(sorted.some((m,i)=>monthIndex(m.month_start)!==monthIndex(sorted[0].month_start)-i))throw Error('Måneder mangler i historik.');
 return sorted;
}
