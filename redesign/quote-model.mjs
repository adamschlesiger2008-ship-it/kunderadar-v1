// Only the narrow price-estimate payload is retained in browser memory.
import {isListingId} from './model.mjs';
export const MAX_QUOTE_PRICE=10000000;
export function validateQuote(kind,id,price,note,version=null){
 if(!['job','inquiry'].includes(kind)||!isListingId(id)||(version!==null&&!isListingId(version)))throw Error('Ugyldig opgave eller prisforslag.');
 const raw=String(price??'').trim(),n=Number(raw),comment=String(note??'').trim();
 if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<1||n>MAX_QUOTE_PRICE)throw Error('Skriv en samlet pris fra 1 til 10.000.000 kr. i hele kroner inkl. moms.');
 if([...comment].length>800)throw Error('Beskeden må højst være 800 tegn.');
 return {price:n,note:comment,version};
}
export function normalizeQuotes(rows){
 if(!Array.isArray(rows)||rows.length>200)throw Error('Prisforslag kunne ikke bekræftes.');
 const ids=new Set();
 return rows.map(r=>{
  if(!r||!isListingId(r.quote_id)||!isListingId(r.version)||!isListingId(r.source_id)||!['job','inquiry'].includes(r.kind)
    ||typeof r.company_name!=='string'||!r.company_name.trim()||r.company_name.length>160
    ||!Number.isInteger(r.price_dkk)||r.price_dkk<1||r.price_dkk>MAX_QUOTE_PRICE
    ||typeof r.note!=='string'||[...r.note].length>800||typeof r.interested!=='boolean'||!Number.isFinite(Date.parse(r.updated_at))
    ||ids.has(r.quote_id))throw Error('Et prisforslag kunne ikke bekræftes.');
  ids.add(r.quote_id);
  const {quote_id,version,kind,source_id,company_name,price_dkk,note,interested,updated_at}=r;
  return {quote_id,version,kind,source_id,company_name,price_dkk,note,interested,updated_at};
 });
}
export function quotesFor(rows,kind,id){
 return (rows||[]).filter(r=>r.kind===kind&&r.source_id===id)
  .sort((a,b)=>a.price_dkk-b.price_dkk||a.company_name.localeCompare(b.company_name,'da')||a.quote_id.localeCompare(b.quote_id));
}
export function quotePrice(n){return new Intl.NumberFormat('da-DK',{maximumFractionDigits:0}).format(n)+' kr.'}
