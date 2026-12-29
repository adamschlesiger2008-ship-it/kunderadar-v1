import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.KR_PREVIEW_BASE||'http://127.0.0.1:8765/redesign/';
const origin='https://vnsjcvjmrjzgyxnwauxk.supabase.co';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox']});
const customer='10000000-0000-4000-8000-000000000001', firm='10000000-0000-4000-8000-000000000002', listingId='20000000-0000-4000-8000-000000000001';
const tokens={[customer]:'test-only-customer-token-1234567',[firm]:'test-only-company-token-1234567'};
const users=new Map(),jobs=new Map();let listing=null,approved=false,contactReads=0;const calls=[];
await mkdir('kr-screens',{recursive:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:900},deviceScaleFactor:1});
 const page=await context.newPage();const errors=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('request',req=>{if(req.url().includes('supabase.co'))assert.ok(req.url().startsWith(origin),'no production network')});
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'apikey,authorization,content-type,prefer'};
 await page.route(origin+'/**',async route=>{
  const req=route.request(),u=new URL(req.url()),m=req.method(),path=u.pathname;
  if(m==='OPTIONS')return route.fulfill({status:200,headers});
  const body=req.postDataJSON?.()||null,auth=req.headers().authorization,uid=Object.keys(tokens).find(id=>'Bearer '+tokens[id]===auth);
  calls.push({path,m,uid,body});
  const reply=(data,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:status===204?'':JSON.stringify(data)});
  if(path==='/auth/v1/token'){
   const id=body.email.startsWith('kunde')?customer:firm;return reply({access_token:tokens[id],expires_in:3600});
  }
  if(!uid)return reply({},401);
  if(path==='/auth/v1/user')return reply({id:uid,email:uid===customer?'kunde@example.invalid':'firma@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  if(path==='/auth/v1/logout')return reply(null,204);
  if(path.endsWith('/kr_profiles')){if(m==='POST'){assert.equal(body.user_id,uid);users.set(uid,body)}return reply(users.has(uid)?[users.get(uid)]:[])}
  if(path.endsWith('/kr_service_listings')){
   assert.equal(uid,firm);
   if(m==='POST'||m==='PATCH'){assert.equal(body.public_contact_consent,true);assert.ok(!('approved' in body));listing={...listing,...body,id:listingId,user_id:firm,approved:false,subscription_until:null}}
   return reply(listing?[{...listing,approved,subscription_until:approved?'2099-12-01T00:00:00Z':null}]:[]);
  }
  if(path.endsWith('/kr_publish_job_v1')){
   assert.equal(uid,customer);assert.equal(body.p_allow_verified_company_contact,true);assert.ok(!body.customer_id);
   const id=body.p_request_id;jobs.set(id,{id,title:body.p_title,description:body.p_description,city:body.p_city,industry:body.p_industry,status:'published',created_at:'2026-12-29T10:00:00Z'});return reply(id);
  }
  if(path.endsWith('/kr_my_jobs_v1'))return reply(uid===customer?[...jobs.values()]:[]);
  if(path.endsWith('/kr_company_dashboard_v1'))return reply(uid===firm?[{listing_id:listing?.id??null,company_name:listing?.company_name??null,approved,active:approved,access_until:approved?'2099-12-01T00:00:00Z':null,relevant_jobs:approved?[...jobs.values()].filter(j=>j.status==='published').length:0}]:[]);
  if(path.endsWith('/kr_relevant_jobs_v1'))return reply(uid===firm&&approved?[...jobs.values()].filter(j=>j.status==='published'):[]);
  if(path.endsWith('/kr_relevant_tenders_v1'))return reply(uid===firm&&approved?[{id:'40000000-0000-4000-8000-000000000001',title:'Fiktivt godkendt testudbud',description:'En fiktiv TED-test',authority:'Fiktiv myndighed',geography:'Danmark',deadline:'2099-12-01T00:00:00Z',source_url:'https://ted.europa.eu/en/notice/-/detail/000000-2026'}]:[]);
  if(path.endsWith('/kr_delete_closed_job_v1')){assert.equal(uid,customer);const j=jobs.get(body.p_job_id);if(j?.status==='closed'){jobs.delete(body.p_job_id);return reply(true)}return reply(false)}
  if(path.endsWith('/kr_job_contact_v1')){contactReads++;return reply(uid===firm&&approved&&jobs.get(body.p_job_id)?.status==='published'?[{phone:'11111111',email:'test@example.invalid'}]:[])}
  if(path.endsWith('/kr_close_job_v1')){assert.equal(uid,customer);const j=jobs.get(body.p_job_id);if(j)j.status='closed';return reply(!!j)}
  return reply({},404);
 });
 async function login(email){
  await page.getByRole('heading',{name:'Log ind på KundeRadar'}).waitFor();
  await page.locator('#auth-form [name=email]').fill(email);
  await page.locator('#auth-form [name=password]').fill('fictional-test-password');
  await page.locator('#auth-form button[type=submit]').click();
 }
 async function profile(account,name){
  await page.getByRole('heading',{name:'Hvilken konto vil du oprette?'}).waitFor();
  await page.locator('#profile-form [name=display_name]').fill(name);
  await page.locator('#profile-form [value='+account+']').check();
  await page.getByRole('button',{name:'Opret profil'}).click();
  await page.getByRole('heading',{name:'Hej '+name+'!'}).waitFor();
 }
 const overflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');
 await page.goto(base+'pilot.html');await login('kunde@example.invalid');await profile('person','Fiktiv kunde');
 await page.locator('#publish-form [name=title]').fill('Fiktiv terrassetest');
 await page.locator('#publish-form [name=area]').fill('7500');
 await page.locator('#publish-form [name=description]').fill('En fiktiv test af kundeopgave.');
 await page.locator('#publish-form [name=phone]').fill('11111111');
 await page.locator('#publish-form [name=consent]').check();
 await page.getByRole('button',{name:'Offentliggør prøveopgave'}).click();
 await page.getByRole('heading',{name:'Fiktiv terrassetest'}).waitFor();
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-customer.png',fullPage:true});
 assert.equal(jobs.size,1);assert.equal(contactReads,0);
 await page.getByRole('button',{name:'Log ud'}).click();
 await login('firma@example.invalid');await profile('company','Fiktiv virksomhed');
 await page.getByRole('heading',{name:'Virksomhedsprofil'}).waitFor();
 const values={company_name:'Fiktiv virksomhed',cvr:'00000000',work_type:'Tømrerarbejde',description:'Fiktiv profil',city:'Testby',postal_code:'7500',hourly_price_dkk_incl_vat:'475',phone:'11111111',contact_email:'test@example.invalid'};
 for(const [k,v] of Object.entries(values))await page.locator('#company-form [name='+k+']').fill(v);
 await page.locator('#company-form [name=public_contact_consent]').check();
 await page.getByRole('button',{name:'Gem virksomhedsprofil'}).click();
 await page.getByText('Virksomhedsprofilen er gemt.',{exact:true}).waitFor();
 assert.equal(listing.company_name,'Fiktiv virksomhed');assert.equal(await page.getByRole('button',{name:'Vis kontakt'}).count(),0);
 approved=true;await page.getByRole('button',{name:'Opdater'}).click();
 await page.getByRole('heading',{name:'Fiktiv terrassetest'}).waitFor();await page.getByRole('heading',{name:'Fiktivt godkendt testudbud'}).waitFor();assert.equal(contactReads,0);
 await page.getByRole('button',{name:'Vis kontakt'}).click();await page.getByText('Kontaktoplysninger',{exact:true}).waitFor();assert.equal(contactReads,1);
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-company.png',fullPage:true});
 // These are in-memory mock accounts, no real Auth or data calls; verify no storage.
 const storage=await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length,url:location.href}));assert.equal(storage.local,0);assert.equal(storage.session,0);assert.ok(!storage.url.includes('token'));
 await page.getByRole('button',{name:'Log ud'}).click();await login('kunde@example.invalid');
 await page.getByRole('heading',{name:'Fiktiv terrassetest'}).waitFor();await page.getByRole('button',{name:'Luk opgaven'}).click();
 await page.getByText('Lukket',{exact:true}).waitFor();await page.getByRole('button',{name:'Slet lukket opgave'}).click();await page.getByRole('button',{name:'Fortryd'}).click();assert.equal(jobs.size,1);await page.getByRole('button',{name:'Slet lukket opgave'}).click();await page.getByRole('button',{name:'Bekræft sletning'}).click();await page.getByText('Du har endnu ingen prøveopgaver.').waitFor();assert.equal(jobs.size,0);await page.getByRole('button',{name:'Log ud'}).click();
 await login('firma@example.invalid');
 await page.getByText('Ingen åbne prøveopgaver matcher din branche endnu.').waitFor();
 assert.equal(await page.getByRole('button',{name:'Vis kontakt'}).count(),0);
 await page.reload();await page.getByRole('heading',{name:'Log ind på KundeRadar'}).waitFor();
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:900});await overflow()}
 assert.deepEqual(errors,[]);
 console.log('Pilot browser flows: verified login, separate profiles, atomic job, pending/approved firm, relevant jobs, contact on demand, close, logout and no token storage. Mock API only.');
 await context.close();
}finally{await browser.close()}
