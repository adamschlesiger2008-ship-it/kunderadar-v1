import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_FILTERS,DEMO_FIRMS,filterFirms,normalizePublicListing,fetchPublicDirectory,fetchPublicListing,publicDirectoryUrl,escapeHTML,safeWebsite,safeReviewLink,safeMail,safeTel,validateDraft,routeFromHash} from '../../redesign/model.mjs';
test('reference search, rating and price order',()=>{
 assert.deepEqual(filterFirms(DEMO_FIRMS,DEFAULT_FILTERS).map(f=>f.id),['vestjysk','midtjysk','holstebro']);
 assert.deepEqual(filterFirms(DEMO_FIRMS,{...DEFAULT_FILTERS,sort:'Laveste pris',budget:'Under 500 kr.'}).map(f=>f.id),['holstebro','vestjysk']);
 assert.deepEqual(filterFirms(DEMO_FIRMS,{...DEFAULT_FILTERS,sort:'Afstand',area:'7500'}).map(f=>f.id),['vestjysk','holstebro','midtjysk']);
 assert.equal(filterFirms(DEMO_FIRMS,{...DEFAULT_FILTERS,area:'Hele Danmark',branch:'Entreprenør'}).length,1);
});
const now=new Date('2026-12-28T12:00:00Z');
const sample={id:'10000000-0000-4000-8000-000000000001',company_name:'Test',industry:'Automekaniker',city:'Holstebro',description:'Test',approved:true,subscription_until:'2027-01-01T00:00:00Z',rating:5,price:200};
test('real rows never inherit demo rating, price or distance; only active rows accepted',()=>{
 const f=normalizePublicListing(sample,+now);assert.equal(f.branch,'Mekaniker');assert.equal(f.rating,null);assert.equal(f.price,null);assert.equal(f.dist,null);assert.equal(f.demo,false);
 assert.equal(normalizePublicListing({...sample,approved:false},+now),null);
 assert.equal(normalizePublicListing({...sample,subscription_until:now.toISOString()},+now),null);
 assert.equal(normalizePublicListing({...sample,subscription_until:'not-a-date'},+now),null);
 assert.equal(normalizePublicListing({...sample,company_name:''},+now),null);
 assert.equal(normalizePublicListing({...sample,id:'vestjysk'},+now),null);
 assert.equal(filterFirms([f],{...DEFAULT_FILTERS,branch:'Mekaniker',budget:'Under 500 kr.'}).length,0);
});
test('read-only public API uses bounded select and filters; does not attach user token or cookies',async()=>{
 const result=await fetchPublicDirectory('https://vnsjcvjmrjzgyxnwauxk.supabase.co','sb_publishable_fake',{now,fetcher:async(url,params)=>{
  const u=new URL(url);assert.equal(u.pathname,'/rest/v1/kr_service_listings');assert.equal(u.searchParams.get('approved'),'eq.true');assert.equal(u.searchParams.get('limit'),'500');assert.equal(params.method,'GET');assert.equal(params.credentials,'omit');assert.ok(!params.headers.Authorization);assert.equal(u.searchParams.get('select').includes('user_id'),false);
  return {ok:true,json:async()=>[sample,{...sample,id:'bad',approved:false}]};
 }});
 assert.equal(result.firms.length,1);assert.equal(result.limited,false);
 await assert.rejects(fetchPublicDirectory('https://vnsjcvjmrjzgyxnwauxk.supabase.co','sb_secret_bad',{now}),/offentlig/);
 assert.throws(()=>publicDirectoryUrl('https://wrong.example',now),/Ukendt/);
});
test('API failure does not fall back to examples',async()=>{
 await assert.rejects(fetchPublicDirectory('https://vnsjcvjmrjzgyxnwauxk.supabase.co','sb_publishable_fake',{now,fetcher:async()=>({ok:false})}),/kunne ikke/);
});
test('escaped untrusted content, safe contact links',()=>{
 assert.equal(escapeHTML('<script>"&'), '&lt;script&gt;&quot;&amp;');
 assert.equal(safeWebsite('javascript:alert(1)'),null);assert.equal(safeWebsite('https://user:pass@example.com/'),null);assert.equal(safeWebsite('https://example.com'), 'https://example.com/');
 assert.equal(safeMail('test@example.com?subject=bad'),null);assert.equal(safeTel('+45 12345678'),'tel:+4512345678');assert.equal(safeMail('test@example.com'),'mailto:test@example.com');
});
test('job draft validation and route parsing',()=>{
 assert.equal(validateDraft({title:'Tagrenovering',branch:'Tømrer',description:'Jeg vil have skiftet taget',area:'7500'}).length,0);
 assert.equal(validateDraft({}).length,4);
 assert.deepEqual(routeFromHash('#virksomhed/vestjysk'),{page:'virksomhed',id:'vestjysk'});
 assert.deepEqual(routeFromHash('#virksomhed/%ZZ'),{page:'find-virksomhed'});
 assert.deepEqual(routeFromHash('#unknown'),{page:'forside'});
});

test('enriched directory supports owner-supplied price, postal code and review link without fabricating a score',async()=>{
 const actual={...sample,postal_code:'7500',hourly_price_dkk_incl_vat:480,price_note:'Vejledende pris',review_profile_url:'https://dk.trustpilot.com/review/example.invalid'};
 const result=await fetchPublicDirectory('https://vnsjcvjmrjzgyxnwauxk.supabase.co','sb_publishable_fake',{now,enriched:true,fetcher:async(url,params)=>{
  const u=new URL(url);assert.equal(u.pathname,'/rest/v1/kr_directory_v1');
  for(const key of ['postal_code','hourly_price_dkk_incl_vat','price_note','review_profile_url'])assert.ok(u.searchParams.get('select').includes(key));
  assert.equal(u.searchParams.get('select').includes('user_id'),false);assert.equal(params.method,'GET');
  return {ok:true,json:async()=>[actual]};
 }});
 const f=result.firms[0];assert.equal(f.price,480);assert.equal(f.postal,'7500');assert.equal(f.rating,null);assert.equal(f.dist,null);
 assert.equal(f.reviewLink,'https://dk.trustpilot.com/review/example.invalid');
 assert.equal(filterFirms([f],{...DEFAULT_FILTERS,branch:'Mekaniker',area:'7500',budget:'Under 500 kr.'}).length,1);
 for(const bad of ['https://trustpilot.com.attacker.invalid/review/example.invalid','http://dk.trustpilot.com/review/example.invalid','https://dk.trustpilot.com/review/example.invalid?tracking=x','https://user@trustpilot.com/review/example.invalid'])assert.equal(safeReviewLink(bad),null);
 assert.equal(filterFirms([f],{...DEFAULT_FILTERS,branch:'Mekaniker',area:'7500 Holstebro',sort:'Navn A-Å'}).length,1);
 const invalid=normalizePublicListing({...sample,postal_code:'abc',hourly_price_dkk_incl_vat:-1,review_profile_url:'javascript:alert(1)'},+now);
 assert.equal(invalid.price,null);assert.equal(invalid.postal,null);assert.equal(invalid.reviewLink,null);
});

test('single-profile link is bounded, anonymous, exact and active',async()=>{
 const id='20000000-0000-4000-8000-000000000001',base='https://vnsjcvjmrjzgyxnwauxk.supabase.co',key='sb_publishable_fake';
 const firm=await fetchPublicListing(base,key,id,{now,fetcher:async(url,params)=>{
  const u=new URL(url);assert.equal(u.origin,base);assert.equal(u.pathname,'/rest/v1/kr_directory_v1');
  assert.equal(u.searchParams.get('id'),'eq.'+id);assert.equal(u.searchParams.get('limit'),'1');
  assert.ok(!u.searchParams.get('select').includes('user_id'));assert.ok(!params.headers.Authorization);
  assert.equal(params.credentials,'omit');assert.equal(params.redirect,'error');
  return {ok:true,json:async()=>[{...sample,id}]};
 }});
 assert.equal(firm.id,id);assert.equal(firm.demo,false);
 await assert.rejects(fetchPublicListing(base,key,'x',{now,fetcher:async()=>{throw Error('must not fetch')}}),/Ugyldig/);
 assert.equal(await fetchPublicListing(base,key,id,{now,fetcher:async()=>({ok:true,json:async()=>[]})}),null);
 assert.equal(await fetchPublicListing(base,key,id,{now,fetcher:async()=>({ok:true,json:async()=>[{...sample,id,approved:false}]})}),null);
 await assert.rejects(fetchPublicListing(base,key,id,{now,fetcher:async()=>({ok:true,json:async()=>[sample]})}),/Uventet/);
});
