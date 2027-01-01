import {createRequire} from 'node:module';
import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.KR_PREVIEW_BASE||'http://127.0.0.1:8765/redesign/';
const origin='https://vnsjcvjmrjzgyxnwauxk.supabase.co';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox']});
const customer='10000000-0000-4000-8000-000000000001', firm='10000000-0000-4000-8000-000000000002', listingId='20000000-0000-4000-8000-000000000001';
const recovery='10000000-0000-4000-8000-000000000003',inviteCode='KR-'+'A'.repeat(48),recoveryCode='KR-'+'B'.repeat(48),personCode='KR-'+'C'.repeat(48);
const tokens={[recovery]:'test-only-existing-token-1234567',[customer]:'test-only-customer-token-1234567',[firm]:'test-only-company-token-1234567'};
const users=new Map(),jobs=new Map(),inquiries=new Map(),stages=new Map(),quotes=new Map(),threads=new Map();let competitorQuote=null,messageRetryOnce=true,activated=false,personActivated=false,listing=null,approved=false,contactReads=0,inquiryReads=0,inquiryRetryOnce=true;const calls=[],feedbackRows=[];let feedbackRetry=true;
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
  if(path==='/functions/v1/kr-pilot-invite'){
   assert.equal(uid,undefined);assert.equal(auth,undefined);assert.equal(m,'POST');assert.equal(Object.keys(body).sort().join(','),'code,email,password');
   if(body.email==='existing@example.invalid'&&body.code===recoveryCode)return reply({status:'existing'});
   if(body.email==='kunde@example.invalid'&&body.code===personCode&&!personActivated){personActivated=true;users.set(customer,{user_id:customer,account_type:'person',display_name:'Fiktiv kunde'});return reply({status:'created'})}
   if(body.email!=='firma@example.invalid'||body.code!==inviteCode||activated)return reply({status:'invalid'},400);
   activated=true;users.set(firm,{user_id:firm,account_type:'company',display_name:'Fiktiv virksomhed'});return reply({status:'created'});
  }
  if(path==='/auth/v1/token'){
   const id=body.email.startsWith('kunde')?customer:body.email.startsWith('existing')?recovery:firm;
   if(id===firm&&!activated||id===customer&&!personActivated)return reply({},400);
   return reply({access_token:tokens[id],expires_in:3600});
  }
  if(path.endsWith('/kr_directory_v1')){
   assert.equal(uid,undefined);assert.equal(auth,undefined);assert.equal(m,'GET');
   const target=u.searchParams.get('id');assert.equal(target,target?'eq.'+listingId:null);
   return reply(listing&&approved?[{id:listingId,company_name:listing.company_name,industry:listing.industry,city:listing.city,region:listing.region,description:listing.description,work_type:listing.work_type,approved:true,subscription_until:'2099-12-01T00:00:00Z'}]:[]);
  }
  if(!uid)return reply({},401);
  if(path==='/auth/v1/user')return reply({id:uid,email:uid===customer?'kunde@example.invalid':uid===recovery?'existing@example.invalid':'firma@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  if(path==='/auth/v1/logout')return reply(null,204);
  if(path.endsWith('/kr_feedback_mine_v1'))return reply(feedbackRows.filter(r=>r.owner===uid).map(({owner,requestId,...row})=>row));
  if(path.endsWith('/kr_feedback_submit_v1')){
   assert.ok(users.has(uid));assert.deepEqual(Object.keys(body).sort(),['p_body','p_category','p_request_id']);
   const existing=feedbackRows.find(r=>r.owner===uid&&r.requestId===body.p_request_id);
   if(existing)return reply(existing.id);
   const id=randomUUID();feedbackRows.push({id,owner:uid,requestId:body.p_request_id,account_type:users.get(uid).account_type,category:body.p_category,body:body.p_body,status:'new',created_at:'2027-01-01T10:00:00Z',updated_at:'2027-01-01T10:00:00Z'});
   if(feedbackRetry){feedbackRetry=false;return reply({},503)}
   return reply(id);
  }
  if(path.endsWith('/kr_profiles')){if(m==='POST'){assert.equal(body.user_id,uid);assert.equal(body.account_type,'person');users.set(uid,body)}return reply(users.has(uid)?[users.get(uid)]:[])}
  if(path.endsWith('/kr_service_listings')){
   if(uid===recovery){assert.equal(m,'GET');return reply([])}
   assert.equal(uid,firm);
   if(m==='POST'||m==='PATCH'){assert.equal(body.public_contact_consent,true);assert.ok(!('approved' in body));listing={...listing,...body,id:listingId,user_id:firm,approved:false,subscription_until:null}}
   return reply(listing?[{...listing,approved,subscription_until:approved?'2099-12-01T00:00:00Z':null}]:[]);
  }
  if(path.endsWith('/kr_publish_job_v1')){
   assert.equal(uid,customer);assert.equal(body.p_allow_verified_company_contact,true);assert.ok(!body.customer_id);
   const id=body.p_request_id;jobs.set(id,{id,title:body.p_title,description:body.p_description,city:body.p_city,industry:body.p_industry,status:'published',created_at:'2026-12-29T10:00:00Z'});return reply(id);
  }
  if(path.endsWith('/kr_my_jobs_v1'))return reply(uid===customer?[...jobs.values()]:[]);
  if(path.endsWith('/kr_create_inquiry_v1')){
   assert.equal(uid,customer);assert.equal(body.p_listing_id,listingId);assert.equal(body.p_allow_contact,true);
   assert.ok(!('recipient_name' in body));assert.ok(!('customer_id' in body));
   const id=body.p_request_id;inquiries.set(id,{id,listing_id:listingId,recipient_name:listing.company_name,title:body.p_title,description:body.p_description,city:body.p_city,status:'open',created_at:'2026-12-29T10:00:00Z'});
   if(inquiryRetryOnce){inquiryRetryOnce=false;return route.abort('failed')}return reply(id);
  }
  if(path.endsWith('/kr_my_inquiries_v1'))return reply(uid===customer?[...inquiries.values()]:[]);
  if(path.endsWith('/kr_company_inquiries_v1'))return reply(uid===firm&&approved?[...inquiries.values()].filter(i=>i.status==='open'):[]);
  if(path.endsWith('/kr_company_inquiry_count_v1'))return reply(uid===firm&&approved?[...inquiries.values()].filter(i=>i.status==='open').length:0);
  if(path.endsWith('/kr_inquiry_contact_v1')){inquiryReads++;return reply(uid===firm&&approved&&inquiries.get(body.p_inquiry_id)?.status==='open'?[{phone:'11111111',email:'test@example.invalid'}]:[])}
  if(path.endsWith('/kr_close_inquiry_v1')){assert.equal(uid,customer);const i=inquiries.get(body.p_inquiry_id);if(i)i.status='closed';return reply(!!i)}
  if(path.endsWith('/kr_delete_closed_inquiry_v1')){assert.equal(uid,customer);const i=inquiries.get(body.p_inquiry_id);if(i?.status==='closed'){inquiries.delete(body.p_inquiry_id);return reply(true)}return reply(false)}
  if(path.endsWith('/kr_pilot_account_route_v1'))return reply('account');
  if(path.endsWith('/kr_is_operator_v1'))return reply(false);
  if(path.endsWith('/kr_my_listing_review_v1'))return reply(uid===firm&&listing?[{review_status:approved?'active':'pending',reason_code:approved?'verified':null,reviewed_at:null}]:[]);
  if(path.endsWith('/kr_legacy_private_profile_allowed_v1'))return reply(false);
  if(path.endsWith('/kr_pilot_redeem_invite_v1')){assert.equal(uid,recovery);if(body.p_code_hash!==createHash('sha256').update(recoveryCode).digest('hex'))return reply(false);users.set(recovery,{user_id:recovery,account_type:'company',display_name:'Fiktiv eksisterende'});return reply(true)}
  if(path.endsWith('/kr_company_subscription_v1')){
   assert.ok(uid===firm||uid===recovery);assert.deepEqual(body,{});
   return reply([{billing_status:uid===firm&&approved?'trial':'not_paying',plan_code:null,plan_name:null,monthly_amount_ore:null,paid_until:null,processor_connected:false,customer_mode:false,launch_price_ore:29900}]);
  }
  const visibleThread=t=>approved&&(uid===customer||uid===firm)&&(t.kind==='job'?jobs.get(t.source_id)?.status==='published':inquiries.get(t.source_id)?.status==='open');
  const role=uid===customer?'person':'company';
  if(path.endsWith('/kr_message_inbox_v1')){
   assert.deepEqual(body,{});
   return reply([...threads.values()].filter(visibleThread).map(t=>({thread_id:t.id,kind:t.kind,source_id:t.source_id,source_title:(t.kind==='job'?jobs:inquiries).get(t.source_id).title,counterpart:uid===customer?listing.company_name:'Privatkunde',updated_at:t.updated_at,unread_count:t.messages.filter(m=>m.sender!==role&&!m.read).length})).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)));
  }
  if(path.endsWith('/kr_message_start_v1')){
   assert.ok(uid===customer||uid===firm);assert.equal(approved,true);
   const {p_kind:kind,p_source_id:source_id,p_quote_id:qid}=body;
   if(kind==='job')assert.equal(quotes.get('job:'+source_id)?.quote_id,qid);else assert.equal(qid,null);
   assert.ok(kind==='job'?jobs.get(source_id)?.status==='published':inquiries.get(source_id)?.status==='open');
   let t=[...threads.values()].find(x=>x.kind===kind&&x.source_id===source_id);
   if(!t){t={id:randomUUID(),kind,source_id,updated_at:new Date().toISOString(),messages:[]};threads.set(t.id,t)}
   return reply(t.id);
  }
  if(path.endsWith('/kr_message_thread_v1')){
   const t=threads.get(body.p_thread_id);if(!t||!visibleThread(t))return reply({},403);
   let rows=[...t.messages].reverse();if(body.p_before_id)rows=rows.slice(rows.findIndex(m=>m.id===body.p_before_id)+1);
   return reply(rows.slice(0,50).map(m=>({message_id:m.id,direction:m.sender===role?'mine':'theirs',body:m.body,created_at:m.created_at,unread:m.sender!==role&&!m.read})));
  }
  if(path.endsWith('/kr_message_send_v1')){
   const t=threads.get(body.p_thread_id);if(!t||!visibleThread(t))return reply({},403);
   const previous=t.messages.find(m=>m.sender===role&&m.request===body.p_request_id);
   if(previous){assert.equal(previous.body,body.p_body);return reply(previous.id)}
   const msg={id:randomUUID(),body:body.p_body,sender:role,request:body.p_request_id,created_at:new Date().toISOString(),read:false};
   t.messages.push(msg);t.updated_at=msg.created_at;
   if(messageRetryOnce){messageRetryOnce=false;return route.abort('failed')}return reply(msg.id);
  }
  if(path.endsWith('/kr_message_mark_read_v1')){
   const t=threads.get(body.p_thread_id);if(!t||!visibleThread(t))return reply({},403);
   let count=0;for(const m of t.messages)if(m.sender!==role&&!m.read&&body.p_message_ids.includes(m.id)){m.read=true;count++}
   return reply(count);
  }
  if(path.endsWith('/kr_customer_quotes_v1')||path.endsWith('/kr_company_quotes_v1')){
   assert.deepEqual(body,{});const customerRead=path.endsWith('/kr_customer_quotes_v1');
   assert.ok(customerRead?uid===customer:uid===firm||uid===recovery);
   const own=[...quotes.values()],all=customerRead&&competitorQuote?[...own,competitorQuote]:own;
   return reply(approved&&(customerRead?uid===customer:uid===firm)?all.filter(q=>q.kind==='job'?jobs.get(q.source_id)?.status==='published':inquiries.get(q.source_id)?.status==='open'):[]);
  }
  if(path.endsWith('/kr_company_save_quote_v1')){
   assert.equal(uid,firm);assert.equal(approved,true);
   const {p_kind:kind,p_source_id:source_id,p_price_dkk:price_dkk,p_note:note,p_version:version}=body;
   assert.ok(kind==='job'?jobs.get(source_id)?.status==='published':kind==='inquiry'&&inquiries.get(source_id)?.status==='open');
   const key=kind+':'+source_id,prev=quotes.get(key);assert.equal(version,prev?.version||null);
   const q={quote_id:prev?.quote_id||randomUUID(),version:randomUUID(),kind,source_id,company_name:listing.company_name,price_dkk,note,interested:false,updated_at:'2026-12-29T10:00:00Z'};
   quotes.set(key,q);return reply(q.version);
  }
  if(path.endsWith('/kr_customer_choose_quote_v1')){
   assert.equal(uid,customer);const all=[...quotes.values(),...(competitorQuote?[competitorQuote]:[])];
   const q=all.find(x=>x.quote_id===body.p_quote_id&&x.version===body.p_version);
   assert.ok(q);
   if(body.p_interested)for(const other of all)if(other.kind===q.kind&&other.source_id===q.source_id)other.interested=false;
   q.interested=body.p_interested;return reply(true);
  }
  if(path.endsWith('/kr_company_withdraw_quote_v1')){
   assert.equal(uid,firm);const entry=[...quotes.entries()].find(([k,q])=>q.quote_id===body.p_quote_id&&q.version===body.p_version);
   assert.ok(entry);quotes.delete(entry[0]);return reply(true);
  }
  if(path.endsWith('/kr_company_lead_stages_v1')){
   assert.ok(uid===firm||uid===recovery);return reply(uid===firm&&approved?[...stages.values()].filter(r=>r.kind==='job'?jobs.get(r.source_id)?.status==='published':inquiries.get(r.source_id)?.status==='open'):[]);
  }
  if(path.endsWith('/kr_company_set_lead_stage_v1')){
   assert.equal(uid,firm);assert.equal(approved,true);const {p_kind:kind,p_source_id:source_id,p_stage:stage}=body;
   assert.ok(kind==='job'?jobs.get(source_id)?.status==='published':kind==='inquiry'&&inquiries.get(source_id)?.status==='open');
   const key=kind+':'+source_id; if(stage==='new')stages.delete(key);else stages.set(key,{kind,source_id,stage,updated_at:'2026-12-29T10:00:00Z'});return reply(stage);
  }
  if(path.endsWith('/kr_company_dashboard_v1'))return reply(uid===recovery?[{listing_id:null,company_name:null,approved:false,active:false,access_until:null,relevant_jobs:0}]:uid===firm?[{listing_id:listing?.id??null,company_name:listing?.company_name??null,approved,active:approved,access_until:approved?'2099-12-01T00:00:00Z':null,relevant_jobs:approved?[...jobs.values()].filter(j=>j.status==='published').length:0}]:[]);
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
 const companyTab=async tab=>{
  await page.locator('.company-nav [data-company-tab='+tab+']').click();
  await page.locator('.company-nav [data-company-tab='+tab+'][aria-current=page]').waitFor();
  await page.waitForFunction(()=>!document.querySelector('.company-nav button:disabled'));
 };
 const overflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');
 const fillInvite=async(email,code)=>{
  await page.locator('#invite-activate-form [name=email]').fill(email);await page.locator('#invite-activate-form [name=code]').fill(code);
  await page.locator('#invite-activate-form [name=password]').fill('fictional-test-password');await page.locator('#invite-activate-form [name=passwordConfirm]').fill('fictional-test-password');
  await page.getByRole('button',{name:'Aktivér invitation'}).click();
 };
 await page.goto(base+'pilot.html');await page.getByRole('button',{name:'Brug invitation'}).click();
 await fillInvite('kunde@example.invalid',inviteCode);await page.getByText('Kontrollér invitationskoden',{exact:false}).waitFor();assert.equal(personActivated,false);
 await fillInvite('kunde@example.invalid',personCode);await page.getByText('Pilotkontoen er oprettet.',{exact:false}).waitFor();assert.equal(personActivated,true);
 await login('kunde@example.invalid');await page.getByRole('heading',{name:'Hej Fiktiv kunde!'}).waitFor();
 assert.equal(users.get(customer).account_type,'person');assert.equal(await page.locator('#profile-form').count(),0);
 await page.locator('[data-person-tab=feedback]').click();await page.getByText('Ingen feedback endnu.',{exact:true}).waitFor();
 await page.locator('#feedback-form [name=category]').selectOption('idea');
 const privateFeedback='Fiktivt forslag til bedre filtrering';
 await page.locator('#feedback-form [name=body]').fill(privateFeedback);
 await page.getByRole('button',{name:'Send feedback'}).click();await page.getByText('Handlingen kunne ikke gennemføres.',{exact:false}).waitFor();
 assert.equal(await page.locator('#feedback-form [name=body]').inputValue(),privateFeedback);
 await page.getByRole('button',{name:'Send feedback'}).click();await page.getByText('Tak! Din feedback er sendt til administrationen.',{exact:true}).waitFor();
 assert.equal(feedbackRows.length,1);await page.locator('.feedback-item').getByText(privateFeedback,{exact:true}).waitFor();await overflow();
 await page.screenshot({path:'kr-screens/390-pilot-feedback.png',fullPage:true});
 await page.locator('[data-person-tab=overview]').click();await page.locator('#publish-form').waitFor();
 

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
 await page.getByRole('button',{name:'Brug invitation'}).click();

 await fillInvite('firma@example.invalid','KR-'+'F'.repeat(48));await page.getByText('Kontrollér invitationskoden',{exact:false}).waitFor();assert.equal(activated,false);
 await fillInvite('firma@example.invalid',inviteCode);await page.getByText('Pilotkontoen er oprettet.',{exact:false}).waitFor();assert.equal(activated,true);
 assert.equal(await page.locator('#invite-activate-form').count(),0);assert.ok(!page.url().includes(inviteCode));
 await login('firma@example.invalid');await page.getByRole('heading',{name:'Hej Fiktiv virksomhed!'}).waitFor();
 await companyTab('feedback');await page.getByText('Ingen feedback endnu.',{exact:true}).waitFor();assert.equal(await page.getByText(privateFeedback,{exact:true}).count(),0);
 await page.locator('#feedback-form [name=category]').selectOption('bug');await page.locator('#feedback-form [name=body]').fill('Fiktivt problem med virksomhedsprofil');
 await page.getByRole('button',{name:'Send feedback'}).click();await page.getByText('Tak! Din feedback er sendt til administrationen.',{exact:true}).waitFor();
 assert.equal(feedbackRows.length,2);assert.equal(feedbackRows[1].account_type,'company');assert.equal(await page.locator('.feedback-item').count(),1);await overflow();
 
 await companyTab('profile');await page.getByRole('heading',{name:'Virksomhedsprofil'}).waitFor();
 const values={company_name:'Fiktiv virksomhed',cvr:'00000000',work_type:'Tømrerarbejde',description:'Fiktiv profil',city:'Testby',postal_code:'7500',hourly_price_dkk_incl_vat:'475',phone:'11111111',contact_email:'test@example.invalid'};
 for(const [k,v] of Object.entries(values))await page.locator('#company-form [name='+k+']').fill(v);
 await page.locator('#company-form [name=public_contact_consent]').check();
 // Unsaved profile edits survive tab navigation, without persistent browser storage.
 await companyTab('overview');await companyTab('profile');
 assert.equal(await page.locator('#company-form [name=company_name]').inputValue(),values.company_name);
 assert.equal(await page.locator('#company-form [name=public_contact_consent]').isChecked(),true);
 await page.getByRole('button',{name:'Gem virksomhedsprofil'}).click();
 await page.getByText('Virksomhedsprofilen er gemt.',{exact:true}).waitFor();
 assert.equal(listing.company_name,'Fiktiv virksomhed');assert.equal(await page.getByRole('button',{name:'Vis kontakt'}).count(),0);
 approved=true;await page.getByRole('button',{name:'Opdater'}).click();await page.getByText('Opdateret.',{exact:true}).waitFor();
 await companyTab('subscription');await page.getByText('Intet betalt abonnement').waitFor();
 await page.getByText('Betalingsløsning ikke tilkoblet').waitFor();assert.match(await page.locator('.company-launch strong').innerText(),/299/);
 assert.equal(await page.getByRole('button',{name:'Betal nu'}).count(),0);
 await companyTab('tenders');await page.getByRole('heading',{name:'Fiktivt godkendt testudbud'}).waitFor();
 await page.locator('[data-company-filter=tenders] [name=search]').fill('ingen match');
 await page.getByRole('button',{name:'Søg',exact:true}).click();await page.getByText('Ingen udbud matcher din søgning.').waitFor();
 await page.getByRole('button',{name:'Nulstil',exact:true}).click();
 await page.getByRole('heading',{name:'Fiktivt godkendt testudbud'}).waitFor();
 await companyTab('jobs');await page.getByRole('heading',{name:'Fiktiv terrassetest'}).waitFor();assert.equal(contactReads,0);
 await page.locator('[data-lead-stage=job] [name=stage]').selectOption('contacted');
 await page.getByRole('button',{name:'Gem status'}).click();await page.getByText('Arbejdsstatus er gemt.',{exact:true}).waitFor();
 assert.equal(await page.locator('.company-lead .lead-stage').innerText(),'Kontaktet');assert.equal(contactReads,0);
 await page.locator('[data-quote-form=job] [name=price]').fill('2500');
 await page.locator('[data-quote-form=job] [name=note]').fill('Inklusive materialer');
 await page.getByRole('button',{name:'Send prisforslag',exact:true}).click();
 await page.getByText('Prisforslaget er gemt og sendt til kunden i piloten.',{exact:true}).waitFor();
 assert.equal(quotes.size,1);assert.match(await page.locator('.quote-price').innerText(),/2.500 kr./);
 await page.getByRole('button',{name:'Skriv til kunden',exact:true}).click();
 await page.locator('#message-form [name=body]').fill('Fiktivt svar om terrassen');
 await page.getByRole('button',{name:'Send besked',exact:true}).click();
 await page.getByText('Beskeden kunne ikke bekræftes.',{exact:false}).waitFor();
 assert.equal([...threads.values()][0].messages.length,1);
 assert.equal(await page.locator('#message-form [name=body]').inputValue(),'Fiktivt svar om terrassen');
 await page.getByRole('button',{name:'Send besked',exact:true}).click();
 await page.getByText('Beskeden er sendt i KundeRadar.',{exact:true}).waitFor();
 assert.equal([...threads.values()][0].messages.length,1);
 const attempts=calls.filter(c=>c.path.endsWith('/kr_message_send_v1'));assert.equal(attempts.length,2);assert.equal(attempts[0].body.p_request_id,attempts[1].body.p_request_id);
 await page.locator('.message-bubble').getByText('Fiktivt svar om terrassen',{exact:true}).waitFor();
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-company-inbox.png',fullPage:true});
 await companyTab('jobs');


 await page.locator('[data-company-filter=jobs] [name=stage]').selectOption('new');
 await page.getByRole('button',{name:'Søg',exact:true}).click();await page.getByText('Ingen resultater matcher din søgning.').waitFor();
 await page.getByRole('button',{name:'Nulstil',exact:true}).click();await page.getByRole('heading',{name:'Fiktiv terrassetest'}).waitFor();
 await page.getByRole('button',{name:'Vis kontakt'}).click();await page.getByText('Kontaktoplysninger',{exact:true}).waitFor();assert.equal(contactReads,1);
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-company.png',fullPage:true});
 await page.getByRole('button',{name:'Skjul kontakt'}).click();assert.equal(await page.getByText('Kontaktoplysninger',{exact:true}).count(),0);
 await companyTab('overview');await page.getByRole('heading',{name:'Din opfølgning'}).waitFor();
 await overflow();await page.screenshot({path:'kr-screens/390-company-workspace.png',fullPage:true});
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:900});await overflow()}
 await page.setViewportSize({width:390,height:900});
 // Direct link works before login and preserves the exact recipient across login.
 await page.getByRole('button',{name:'Log ud'}).click();
 await page.goto(base+'?catalog=pilot#find-virksomhed');
 await page.getByText('1 godkendte pilotvirksomheder matcher.',{exact:false}).waitFor();
 await page.getByRole('link',{name:'Se profil'}).click();
 await page.getByRole('heading',{name:'Fiktiv virksomhed',exact:true}).waitFor();
 await page.reload();await page.getByRole('heading',{name:'Fiktiv virksomhed',exact:true}).waitFor();
 await page.getByRole('link',{name:'Anmod om et tilbud'}).click();
 assert.equal(new URL(page.url()).searchParams.get('firm'),listingId);
 await login('kunde@example.invalid');
 await page.getByRole('heading',{name:'Få et tilbud fra Fiktiv virksomhed'}).waitFor();
 for(const [k,v] of Object.entries({title:'Fiktiv direkte forespørgsel',area:'7500',description:'En fiktiv direkte opgave til en virksomhed.',phone:'11111111',email:'test@example.invalid'}))await page.locator('#inquiry-form [name='+k+']').fill(v);
 await page.locator('#inquiry-form [name=consent]').check();
 await page.getByRole('button',{name:'Send direkte forespørgsel'}).click();
 await page.getByText('Kunne ikke bekræfte forespørgslen.',{exact:false}).waitFor();
 assert.equal(inquiries.size,1);
 await page.getByRole('button',{name:'Send direkte forespørgsel'}).click();
 await page.getByRole('heading',{name:'Fiktiv direkte forespørgsel'}).waitFor();
 const sent=calls.filter(c=>c.path.endsWith('/kr_create_inquiry_v1'));assert.equal(sent.length,2);assert.equal(sent[0].body.p_request_id,sent[1].body.p_request_id);
 assert.equal(inquiries.size,1);assert.equal(new URL(page.url()).searchParams.get('firm'),null);
 // Customer sees unread badge before opening a specific conversation.
 await page.locator('[data-person-tab=messages] [data-unread-badge]').filter({hasText:/^1$/}).waitFor();
 await page.locator('[data-person-tab=messages]').click();
 await page.locator('.message-thread').filter({hasText:'Fiktiv terrassetest'}).click();
 await page.locator('.message-bubble').getByText('Fiktivt svar om terrassen',{exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('[data-person-tab=messages] [data-unread-badge]').hidden);
 await page.locator('#message-form [name=body]').fill('Fiktivt svar fra kunden');
 await page.getByRole('button',{name:'Send besked',exact:true}).click();await page.getByText('Beskeden er sendt i KundeRadar.',{exact:true}).waitFor();
 // Open direct inquiry conversation even before a company quote exists.
 await page.locator('[data-person-tab=overview]').click();
 const inquiryForChat=page.locator('article.card').filter({has:page.getByRole('heading',{name:'Fiktiv direkte forespørgsel',exact:true})});
 await inquiryForChat.getByRole('button',{name:'Skriv til virksomheden',exact:true}).click();
 await page.locator('#message-form [name=body]').fill('Fiktivt spørgsmål om den direkte opgave');
 await page.getByRole('button',{name:'Send besked',exact:true}).click();await page.getByText('Beskeden er sendt i KundeRadar.',{exact:true}).waitFor();
 assert.equal(threads.size,2);
 await page.locator('[data-person-tab=overview]').click();
 await page.getByRole('heading',{name:'Fiktiv direkte forespørgsel',exact:true}).waitFor();

 await overflow();await page.screenshot({path:'kr-screens/390-pilot-direct-customer.png',fullPage:true});
 await page.getByRole('button',{name:'Log ud'}).click();await login('firma@example.invalid');
 await page.locator('[data-company-tab=messages] [data-unread-badge]').filter({hasText:/^2$/}).waitFor();
 await companyTab('messages');
 await page.locator('.message-thread').filter({hasText:'Fiktiv terrassetest'}).click();
 await page.locator('.message-bubble').getByText('Fiktivt svar fra kunden',{exact:true}).waitFor();
 await page.locator('[data-company-tab=messages] [data-unread-badge]').filter({hasText:/^1$/}).waitFor();
 await page.locator('.message-thread').filter({hasText:'Fiktiv direkte forespørgsel'}).click();
 await page.locator('.message-bubble').getByText('Fiktivt spørgsmål om den direkte opgave',{exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('[data-company-tab=messages] [data-unread-badge]').hidden);
 await page.locator('#message-form [name=body]').fill('Fiktivt svar på direkte opgave');
 await page.getByRole('button',{name:'Send besked',exact:true}).click();await page.getByText('Beskeden er sendt i KundeRadar.',{exact:true}).waitFor();
 await companyTab('jobs');assert.equal(await page.locator('.company-lead .lead-stage').innerText(),'Kontaktet','stage survives login');
 await companyTab('inquiries');await page.getByRole('heading',{name:'Fiktiv direkte forespørgsel'}).waitFor();
 assert.equal(await page.locator('.pilot-metrics article').first().locator('strong').innerText(),'1');assert.equal(inquiryReads,0);
 await page.getByRole('button',{name:'Vis kontakt til forespørgsel'}).click();await page.getByText('Kontakt til forespørgsel',{exact:true}).waitFor();assert.equal(inquiryReads,1);
 await page.locator('[data-lead-stage=inquiry] [name=stage]').selectOption('quote_sent');
 await page.getByRole('button',{name:'Gem status'}).click();await page.getByText('Arbejdsstatus er gemt.',{exact:true}).waitFor();
 assert.equal(await page.locator('.company-lead .lead-stage').innerText(),'Tilbud sendt');assert.equal(await page.getByText('Kontakt til forespørgsel',{exact:true}).count(),0);
 await page.locator('[data-quote-form=inquiry] [name=price]').fill('900');
 await page.locator('[data-quote-form=inquiry] [name=note]').fill('Inklusive kørsel');
 await page.getByRole('button',{name:'Send prisforslag',exact:true}).click();
 await page.getByText('Prisforslaget er gemt og sendt til kunden i piloten.',{exact:true}).waitFor();
 assert.equal(quotes.size,2);
 const currentJob=[...jobs.values()][0];
 competitorQuote={quote_id:randomUUID(),version:randomUUID(),kind:'job',source_id:currentJob.id,company_name:'Fiktiv konkurrent',price_dkk:1800,note:'Fiktivt konkurrerende prisforslag',interested:false,updated_at:'2026-12-29T10:00:00Z'};

 await overflow();await page.screenshot({path:'kr-screens/390-pilot-direct-company.png',fullPage:true});
 // These are in-memory mock accounts, no real Auth or data calls; verify no storage.
 const storage=await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length,url:location.href}));assert.equal(storage.local,0);assert.equal(storage.session,0);assert.ok(!storage.url.includes('token'));
 await page.getByRole('button',{name:'Log ud'}).click();await login('kunde@example.invalid');
 await page.getByRole('heading',{name:'Fiktiv direkte forespørgsel'}).waitFor();
 // Focus-based background update uses the same polling routine as the timer.
 await page.locator('[data-person-tab=messages] [data-unread-badge]').filter({hasText:/^1$/}).waitFor();
 await page.locator('[data-person-tab=messages]').click();
 await page.locator('.message-thread').filter({hasText:'Fiktiv direkte forespørgsel'}).click();
 await page.locator('.message-bubble').getByText('Fiktivt svar på direkte opgave',{exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('[data-person-tab=messages] [data-unread-badge]').hidden);
 await page.locator('#message-form [name=body]').fill('Kladde som ikke må forsvinde');
 const directThread=[...threads.values()].find(t=>t.kind==='inquiry');
 directThread.messages.push({id:randomUUID(),body:'Ny fiktiv besked',sender:'company',request:randomUUID(),created_at:new Date().toISOString(),read:false});
 directThread.updated_at=new Date().toISOString();
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.locator('[data-person-tab=messages] [data-unread-badge]').filter({hasText:/^1$/}).waitFor();
 assert.equal(await page.locator('#message-form [name=body]').inputValue(),'Kladde som ikke må forsvinde');
 await page.getByRole('button',{name:'Opdater samtale',exact:true}).click();
 await page.locator('.message-bubble').getByText('Ny fiktiv besked',{exact:true}).waitFor();
 assert.equal(await page.locator('#message-form [name=body]').inputValue(),'Kladde som ikke må forsvinde');
 await page.waitForFunction(()=>document.querySelector('[data-person-tab=messages] [data-unread-badge]').hidden);
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-customer-inbox.png',fullPage:true});
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:900});await overflow()}
 await page.setViewportSize({width:390,height:900});
 await page.locator('[data-person-tab=overview]').click();
 const jobCard=page.locator('article.card').filter({has:page.getByRole('heading',{name:'Fiktiv terrassetest',exact:true})});
 const inquiryCard=page.locator('article.card').filter({has:page.getByRole('heading',{name:'Fiktiv direkte forespørgsel',exact:true})});
 await jobCard.getByText('2.500 kr.',{exact:true}).waitFor();await inquiryCard.getByText('900 kr.',{exact:true}).waitFor();
 assert.deepEqual(await jobCard.locator('.quote-company').allTextContents(),['Fiktiv konkurrent','Fiktiv virksomhed']);
 assert.deepEqual(await jobCard.locator('.quote-price').allTextContents(),['1.800 kr.','2.500 kr.']);
 const competingCard=jobCard.locator('.quote-option').filter({hasText:'Fiktiv konkurrent'});
 const ownCard=jobCard.locator('.quote-option').filter({hasText:'Fiktiv virksomhed'});
 await competingCard.getByRole('button',{name:'Jeg er interesseret'}).click();await page.getByText('Interesse markeret. Ingen aftale er indgået.',{exact:true}).waitFor();
 await competingCard.getByText('Du har markeret interesse').waitFor();assert.equal(competitorQuote.interested,true);
 await ownCard.getByRole('button',{name:'Jeg er interesseret'}).click();await page.getByText('Interesse markeret. Ingen aftale er indgået.',{exact:true}).waitFor();
 await ownCard.getByText('Du har markeret interesse').waitFor();
 assert.equal(competitorQuote.interested,false);assert.equal(await jobCard.locator('.quote-selected').count(),1);
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-price-comparison.png',fullPage:true});
 await page.getByRole('button',{name:'Log ud'}).click();await login('firma@example.invalid');await companyTab('jobs');
 await page.getByText('Kunden er interesseret',{exact:true}).waitFor();
 assert.equal(await page.getByText('Fiktiv konkurrent',{exact:true}).count(),0);
 await page.locator('[data-quote-form=job] [name=price]').fill('2600');
 await page.getByRole('button',{name:'Opdater prisforslag',exact:true}).click();
 await page.getByText('Prisforslaget er gemt og sendt til kunden i piloten.',{exact:true}).waitFor();
 assert.equal(await page.getByText('Kunden er interesseret',{exact:true}).count(),0);
 await companyTab('inquiries');
 await page.getByRole('button',{name:'Træk prisforslag tilbage',exact:true}).click();
 await page.getByText('Prisforslaget er trukket tilbage.',{exact:true}).waitFor();
 assert.equal(quotes.size,1);
 await page.getByRole('button',{name:'Log ud'}).click();await login('kunde@example.invalid');
 await jobCard.getByText('2.600 kr.',{exact:true}).waitFor();
 await ownCard.getByRole('button',{name:'Jeg er interesseret'}).waitFor();
 await inquiryCard.getByText('Ingen prisforslag endnu.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Luk forespørgslen'}).click();
 await page.getByRole('button',{name:'Slet lukket forespørgsel'}).click();
 await page.getByRole('button',{name:'Fortryd'}).click();assert.equal(inquiries.size,1);
 await page.getByRole('button',{name:'Slet lukket forespørgsel'}).click();
 await page.getByRole('button',{name:'Bekræft sletning'}).click();await page.getByText('Du har endnu ingen direkte forespørgsler.').waitFor();assert.equal(inquiries.size,0);
 await page.getByRole('heading',{name:'Fiktiv terrassetest'}).waitFor();await page.getByRole('button',{name:'Luk opgaven'}).click();
 await page.getByText('Lukket',{exact:true}).waitFor();await page.getByRole('button',{name:'Slet lukket opgave'}).click();await page.getByRole('button',{name:'Fortryd'}).click();assert.equal(jobs.size,1);await page.getByRole('button',{name:'Slet lukket opgave'}).click();await page.getByRole('button',{name:'Bekræft sletning'}).click();await page.getByText('Du har endnu ingen prøveopgaver.').waitFor();assert.equal(jobs.size,0);await page.getByRole('button',{name:'Log ud'}).click();
 await login('firma@example.invalid');await companyTab('jobs');
 await page.getByText('Ingen åbne prøveopgaver matcher din branche endnu.').waitFor();
 await companyTab('messages');await page.getByText('Ingen samtaler endnu.',{exact:false}).waitFor();
 await companyTab('jobs');

 assert.equal(await page.getByRole('button',{name:'Vis kontakt'}).count(),0);
 await companyTab('inquiries');await page.getByText('Ingen direkte kundehenvendelser endnu.').waitFor();assert.equal(await page.locator('.pilot-metrics article').first().locator('strong').innerText(),'0');
 await page.reload();await page.getByRole('heading',{name:'Log ind på KundeRadar'}).waitFor();
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:900});await overflow()}
 // A previously confirmed no-profile account can enroll, but may
 // not change its password or self-assign the company role.
 await page.getByRole('button',{name:'Brug invitation'}).click();await fillInvite('existing@example.invalid',recoveryCode);
 await page.getByText('Der findes allerede en konto til invitationen.',{exact:false}).waitFor();
 await login('existing@example.invalid');await page.getByRole('heading',{name:'Aktivér din pilotkonto'}).waitFor();
 assert.equal(await page.locator('#profile-form').count(),0);
 await page.locator('#invite-redeem-form [name=code]').fill(inviteCode);
 await page.getByRole('button',{name:'Indløs invitation'}).click();await page.getByText('Koden er ugyldig eller udløbet',{exact:false}).waitFor();
 await page.locator('#invite-redeem-form [name=code]').fill(recoveryCode);
 await page.getByRole('button',{name:'Indløs invitation'}).click();await page.getByRole('heading',{name:'Hej Fiktiv eksisterende!'}).waitFor();
 assert.equal(users.get(recovery).account_type,'company');assert.equal(await page.locator('#invite-redeem-form').count(),0);
 assert.deepEqual(errors,[]);
 console.log('Pilot browser flows: private and company invitation activation, verified login, separate profiles, atomic job, pending/approved firm, relevant jobs, direct profile deep link, inquiry idempotency, exact recipient count, contact on demand, price proposal, interest, revision, withdrawal, private chat, unread badges, message retry, close/delete, logout and no token storage. Mock API only.');
 await context.close();
}finally{await browser.close()}
