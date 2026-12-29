import {PILOT_URL} from './pilot-config.mjs';
export const isListingId=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const BRANCHES = ['Tømrer','VVS','Mekaniker','Elektriker','Maler','Entreprenør','Ejendomsservice','Flytning','Gartner','Gulvlægger','IT og teknik','Murer','Rengøring','Tagdækker','Transport','Andet'];
export const FEATURED = BRANCHES.slice(0,6);
export const BUDGETS = ['Alle priser','Under 500 kr.','500 kr. og derover'];
export const SORTS = ['Bedste match','Laveste pris','Afstand'];
export const PILOT_SORTS = ['Navn A-Å','Laveste pris'];
export const DEFAULT_FILTERS = Object.freeze({branch:'Tømrer',area:'Holstebro',budget:'Alle priser',sort:'Bedste match'});
const demo = (id,name,branch,city,postal,dist,rating,reviews,price,special) => Object.freeze({id,name,branch,city,postal,dist,rating,reviews,price,special,description:'Vi hjælper private og erhvervskunder med kvalitetsarbejde og løsninger tilpasset deres behov.',demo:true});
export const DEMO_FIRMS = Object.freeze([
  demo('vestjysk','Vestjysk Tømrerfirma','Tømrer','Holstebro','7500',4,4.9,87,475,'Renovering, tagarbejde og nybyggeri'),
  demo('holstebro','Holstebro Byg & Montage','Tømrer','Holstebro','7500',7,4.7,124,425,'Tilbygninger, køkkener og montage'),
  demo('midtjysk','Midtjysk Tømrerservice','Tømrer','Holstebro','7500',18,4.8,56,550,'Specialopgaver og totalrenovering'),
  demo('vvs','Vestby VVS & Varme','VVS','Holstebro','7500',5,4.8,42,595,'Varmepumper, badeværelser og service'),
  demo('bil','Nordvest Bilservice','Mekaniker','Holstebro','7500',3,4.6,68,495,'Service, eftersyn og mekaniske reparationer'),
  demo('el','Vestkyst Elservice','Elektriker','Holstebro','7500',8,4.9,31,645,'Installationer, belysning og fejlfinding'),
  demo('maler','Midtby Malerhold','Maler','Holstebro','7500',6,4.7,51,450,'Indendørs maling, facader og tapet'),
  demo('entreprise','Vestegn Entreprise','Entreprenør','Herning','7400',35,4.7,24,695,'Jordarbejde, belægning og byggeri')
]);
const norm = value => String(value??'').normalize('NFC').trim().toLocaleLowerCase('da-DK');
export const escapeHTML = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function formatBranch(branch){return branch==='Automekaniker'?'Mekaniker':String(branch||'Andet')}
export function filterFirms(firms, filters) {
  const b=norm(filters.branch), area=norm(filters.area);
  const national=!area||['hele danmark','danmark','dk'].includes(area);
  const result=firms.filter(f=>{
    if(b&&b!=='alle brancher'&&norm(f.branch)!==b)return false;
    if(!national&&![f.city,f.region,f.postal,[f.postal,f.city].filter(Boolean).join(' ')].some(x=>norm(x).includes(area)))return false;
    if(filters.budget!=='Alle priser'){
      if(!Number.isFinite(f.price))return false;
      if(filters.budget==='Under 500 kr.' && f.price>=500)return false;
      if(filters.budget==='500 kr. og derover' && f.price<500)return false;
    }
    return true;
  });
  const val=(n)=>Number.isFinite(n)?n:Infinity;
  return result.sort((a,b)=>{
    if(filters.sort==='Laveste pris')return (val(a.price)-val(b.price))||a.name.localeCompare(b.name,'da');
    if(filters.sort==='Afstand')return (val(a.dist)-val(b.dist))||a.name.localeCompare(b.name,'da');
    if(filters.sort==='Navn A-Å')return a.name.localeCompare(b.name,'da');
    return ((b.rating??-1)-(a.rating??-1))||((b.reviews??0)-(a.reviews??0))||a.name.localeCompare(b.name,'da');
  });
}
export function normalizePublicListing(row, now=Date.now()){
  if(!row||row.approved!==true||!Number.isFinite(Date.parse(row.subscription_until))||Date.parse(row.subscription_until)<=now)return null;
  if(!isListingId(row.id)||typeof row.company_name!=='string'||!row.company_name.trim())return null;
  const text=(x)=>typeof x==='string'?x.trim():'';
  return {id:row.id,name:text(row.company_name),branch:formatBranch(row.industry),city:text(row.city),region:text(row.region),
    special:text(row.work_type),description:text(row.description),phone:text(row.phone),email:text(row.contact_email),website:text(row.website),
    postal:/^\d{4}$/.test(text(row.postal_code))?text(row.postal_code):null,dist:null,rating:null,reviews:null,
    price:Number.isInteger(row.hourly_price_dkk_incl_vat)&&row.hourly_price_dkk_incl_vat>=1&&row.hourly_price_dkk_incl_vat<=100000?row.hourly_price_dkk_incl_vat:null,
    priceNote:text(row.price_note).slice(0,200),reviewLink:safeReviewLink(row.review_profile_url),demo:false,expiresAt:Date.parse(row.subscription_until)};
}
export function safeWebsite(value){
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}
}
export function safeReviewLink(value){
  if(typeof value!=='string'||value.length>300||!/^https:\/\/(?:dk\.|www\.)?trustpilot\.com\/review\/[a-zA-Z0-9.-]+$/.test(value))return null;
  return safeWebsite(value);
}
export function safeMail(value){
  return /^[^\s@<>?&#]+@[^\s@<>?&#]+\.[^\s@<>?&#]+$/.test(value||'')?'mailto:'+value:null;
}
export function safeTel(value){
  const n=String(value||'').replace(/[^+0-9]/g,'');
  return /^\+?\d{5,17}$/.test(n)?'tel:'+n:null;
}
export function fullNumber(n){return Number(n).toLocaleString('da-DK')}
export function publicDirectoryUrl(base,now=new Date(),enriched=false){
  if(base!==PILOT_URL)throw new Error('Ukendt databasetilknytning');
  const url=new URL(enriched?'/rest/v1/kr_directory_v1':'/rest/v1/kr_service_listings',base);
  const fields='id,company_name,industry,work_type,description,city,region,contact_email,phone,website,approved,subscription_until'+(enriched?',postal_code,hourly_price_dkk_incl_vat,price_note,review_profile_url':'');
  url.search=new URLSearchParams({select:fields,approved:'eq.true',subscription_until:'gt.'+now.toISOString(),order:'company_name.asc,id.asc',limit:'500'});
  return url.href;
}
export async function fetchPublicDirectory(base,key,{fetcher=fetch,now=new Date(),signal,enriched=false}={}){
  if(typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))throw new Error('Ugyldig offentlig API-nøgle');
  const response=await fetcher(publicDirectoryUrl(base,now,enriched),{method:'GET',headers:{apikey:key,Accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  if(!response.ok)throw new Error('Virksomhedssøgning kunne ikke hentes');
  const rows=await response.json();
  if(!Array.isArray(rows))throw new Error('Ugyldigt svar fra kataloget');
  return {firms:rows.map(r=>normalizePublicListing(r,now.getTime())).filter(Boolean),limited:rows.length>=500};
}
// Fetch a single active public profile for deep links, independently of search
// limits or mode. Do not query owner IDs, CVR or authenticated listing rows.
export async function fetchPublicListing(base,key,id,{fetcher=fetch,now=new Date(),signal}={}){
  if(!isListingId(id))throw new Error('Ugyldig virksomhedsprofil');
  if(typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))throw new Error('Ugyldig offentlig API-nøgle');
  const url=new URL(publicDirectoryUrl(base,now,true));
  url.searchParams.set('id','eq.'+id);
  url.searchParams.set('limit','1');
  url.searchParams.delete('order');
  const response=await fetcher(url.href,{method:'GET',headers:{apikey:key,Accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  if(!response.ok)throw new Error('Virksomhedsprofilen kunne ikke hentes');
  const rows=await response.json();
  if(!Array.isArray(rows)||rows.length>1)throw new Error('Ugyldigt svar fra kataloget');
  if(!rows.length)return null;
  if(rows[0]?.id?.toLowerCase()!==id.toLowerCase())throw new Error('Uventet virksomhedsprofil');
  return normalizePublicListing(rows[0],now.getTime());
}
export function validateDraft(draft){
  const errors=[];
  if(String(draft.title||'').trim().length<5||String(draft.title||'').trim().length>160)errors.push('Skriv en titel på 5–160 tegn.');
  if(!BRANCHES.includes(draft.branch))errors.push('Vælg en branche.');
  if(String(draft.description||'').trim().length<10||String(draft.description||'').trim().length>2000)errors.push('Beskriv opgaven med 10–2.000 tegn.');
  if(!String(draft.area||'').trim()||String(draft.area||'').trim().length>120)errors.push('Skriv by eller postnummer.');
  return errors;
}
export function routeFromHash(hash){
  const p=String(hash||'').replace(/^#/,'').split('/');
  if(p[0]==='virksomhed'&&p[1]&&p.length===2){try{return {page:'virksomhed',id:decodeURIComponent(p[1])}}catch{return {page:'find-virksomhed'}}}
  return {page:['forside','find-virksomhed','opret-opgave','find-udbud','priser','dashboard'].includes(p[0])?p[0]:'forside'};
}
