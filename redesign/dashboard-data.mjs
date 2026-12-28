// Future adapter. Takes an already-authenticated Supabase client from the
// existing account flow. Preview deliberately does not instantiate such a client.
export function normalizeCompanyDashboard(rows){
  if(!Array.isArray(rows)||rows.length!==1)return null;
  const r=rows[0];
  if(!r||typeof r.approved!=='boolean'||typeof r.active!=='boolean')return null;
  const expires=typeof r.access_until==='string'?Date.parse(r.access_until):NaN;
  const count=Number(r.relevant_jobs);
  const active=r.approved&&r.active&&Number.isFinite(expires)&&expires>Date.now();
  return {listingId:typeof r.listing_id==='string'?r.listing_id:null,
    companyName:typeof r.company_name==='string'?r.company_name:'',
    approved:r.approved,active,accessUntil:Number.isFinite(expires)?expires:null,
    relevantJobs:active&&Number.isSafeInteger(count)&&count>=0?count:0,
    profileViews:null,customerInquiries:null,rating:null};
}
export async function fetchCompanyDashboard(client){
  if(!client||typeof client.rpc!=='function')throw new Error('Eksisterende login kræves');
  const {data,error}=await client.rpc('kr_company_dashboard_v1');
  if(error)throw new Error('Virksomhedsoverblikket kunne ikke hentes');
  return normalizeCompanyDashboard(data);
}
