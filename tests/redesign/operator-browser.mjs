import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.KR_PREVIEW_BASE||'http://127.0.0.1:8765/redesign/';
const origin='https://vnsjcvjmrjzgyxnwauxk.supabase.co';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox']});
const admin='10000000-0000-4000-8000-000000000088',ordinary='10000000-0000-4000-8000-000000000089';
const item={id:'20000000-0000-4000-8000-000000000088',review_version:'30000000-0000-4000-8000-000000000088',company_name:'Fiktiv Tømrer',cvr:'00000000',industry:'Tømrer',work_type:'Montering',description:'En fiktiv virksomhed',city:'Testby',region:'Midtjylland',contact_email:'test@example.invalid',phone:'11111111',website:'',postal_code:'7500',hourly_price_dkk_incl_vat:475,public_contact_consent:true,approved:false,subscription_until:null,created_at:'2026-12-29T00:00:00Z',review_status:'pending',reason_code:null,reviewed_at:null};
let enabled=true,queueReads=0,tokenCalls=0,profileReads=0,staleOnce=true,customerMode=false,simStatus='not_paying',simPlan=null,simReceived=0;const decisions=[],billingActions=[],inviteRows=[],inviteWrites=[];let inviteReads=0,activityReads=0,activityFails=false;
const billingPlans=[{code:'intro',name:'Introduktion',monthly_price_ore:29900,launch_available:true},{code:'basis',name:'Basis',monthly_price_ore:19900,launch_available:false},{code:'pro',name:'Pro',monthly_price_ore:39900,launch_available:false},{code:'business',name:'Business',monthly_price_ore:79900,launch_available:false}];
let mfaRequired=false,verifiedFactor=false,pendingFactor=false;
const feedbackRows=[{id:'a1000000-0000-4000-8000-000000000001',account_type:'company',category:'bug',status:'new',body:'Fiktiv feedback om <script>tag</script>',created_at:'2027-01-01T10:00:00Z',updated_at:'2027-01-01T10:00:00Z'},{id:'a1000000-0000-4000-8000-000000000002',account_type:'person',category:'idea',status:'resolved',body:'Fiktiv afsluttet feedback',created_at:'2027-01-01T10:00:00Z',updated_at:'2027-01-01T10:00:00Z'}];let feedbackReads=0,feedbackFails=false;

const factorId='32000000-0000-4000-8000-000000000088',challengeId='33000000-0000-4000-8000-000000000088',setupSecret='JBSWY3DPEHPK3PXP';
const identity='31000000-0000-4000-8000-000000000088';

await mkdir('kr-screens',{recursive:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:900}});const page=await context.newPage();const errors=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('request',req=>{if(req.url().includes('supabase.co'))assert.ok(req.url().startsWith(origin),'no production network')});
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,DELETE,OPTIONS','access-control-allow-headers':'apikey,authorization,content-type,prefer'};
 await page.route(origin+'/**',async route=>{
  const req=route.request(),u=new URL(req.url()),m=req.method(),path=u.pathname;
  if(m==='OPTIONS')return route.fulfill({status:200,headers});
  const body=req.postDataJSON?.()||null,auth=req.headers().authorization,aal2=auth==='Bearer synthetic-admin-aal2-token-123456789',uid=aal2||auth==='Bearer synthetic-admin-token-123456789'?admin:auth==='Bearer synthetic-company-token-123456789'?ordinary:null;
  const allowed=uid===admin&&enabled&&((!mfaRequired&&!verifiedFactor)||(verifiedFactor&&aal2));
  const reply=(data,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:status===204?'':JSON.stringify(data)});
  if(path==='/auth/v1/token'){tokenCalls++;return reply({access_token:body.email.startsWith('admin')?'synthetic-admin-token-123456789':'synthetic-company-token-123456789',expires_in:3600})}
  if(path==='/auth/v1/user')return reply({id:uid,email:uid===admin?'admin@example.invalid':'firma@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z',factors:uid===admin&&(verifiedFactor||pendingFactor)?[{id:factorId,factor_type:'totp',status:verifiedFactor?'verified':'unverified',friendly_name:'KundeRadar test'}]:[]});
  if(path==='/auth/v1/factors'&&m==='POST'&&uid===admin&&!verifiedFactor){assert.equal(body.factor_type,'totp');pendingFactor=true;return reply({id:factorId,type:'totp',totp:{secret:setupSecret}})}
  if(path==='/auth/v1/factors/'+factorId&&m==='DELETE'&&uid===admin&&pendingFactor&&!verifiedFactor){pendingFactor=false;return reply(null,204)}
  if(path==='/auth/v1/factors/'+factorId+'/challenge'&&uid===admin&&(pendingFactor||verifiedFactor))return reply({id:challengeId});
  if(path==='/auth/v1/factors/'+factorId+'/verify'&&uid===admin&&(pendingFactor||verifiedFactor)){
   assert.equal(body.challenge_id,challengeId);if(body.code!=='123456')return reply({},422);
   pendingFactor=false;verifiedFactor=true;return reply({access_token:'synthetic-admin-aal2-token-123456789',expires_in:3600,refresh_token:'ignored'});
  }
  if(path==='/auth/v1/logout')return reply(null,204);
  if(path.endsWith('/kr_pilot_account_route_v1'))return reply(uid===admin?'operator':'account');
  if(path.endsWith('/kr_profiles')){profileReads++;return reply([])}
  if(path.endsWith('/kr_operator_security_v1'))return reply(uid===admin?[{enabled,mfa_required:mfaRequired,verified_totp:verifiedFactor,aal2,access_allowed:allowed}]:[]);
  if(path.endsWith('/kr_operator_require_mfa_v1')){if(!allowed||!aal2||!verifiedFactor)return reply({},403);mfaRequired=true;return reply(true)}
  if(path.endsWith('/kr_is_operator_v1'))return reply(allowed);
  if(!allowed)return reply({},403);
  if(path.endsWith('/kr_operator_feedback_v1')){feedbackReads++;if(feedbackFails)return reply({},503);return reply(feedbackRows.filter(r=>body.p_status==='all'||r.status===body.p_status))}
  if(path.endsWith('/kr_operator_feedback_status_v1')){
   assert.deepEqual(Object.keys(body).sort(),['p_expected','p_id','p_status']);
   const row=feedbackRows.find(r=>r.id===body.p_id);if(!row||row.status!==body.p_expected)return reply({},409);
   row.status=body.p_status;return reply(row.status);
  }
  if(path.endsWith('/kr_operator_invites_v2')){inviteReads++;return reply(inviteRows)}
  if(path.endsWith('/kr_operator_create_invite_v2')){
   assert.equal(body.p_delivery_confirmed,true);assert.match(body.p_code_hash,/^[0-9a-f]{64}$/);assert.equal(Object.keys(body).sort().join(','),'p_account_type,p_code_hash,p_delivery_confirmed,p_email,p_id,p_recipient_name');
   inviteWrites.push(body);const row={id:body.p_id,email:body.p_email,recipient_name:body.p_recipient_name,account_type:body.p_account_type,invite_status:'pending',created_at:'2026-12-29T00:00:00Z',expires_at:'2099-12-01T00:00:00Z',redeemed_at:null};
   if(!inviteRows.some(r=>r.id===row.id))inviteRows.push(row);return reply(row.id);
  }
  if(path.endsWith('/kr_operator_revoke_invite_v1')){const row=inviteRows.find(r=>r.id===body.p_id);if(!row||row.invite_status==='accepted')return reply(false);row.invite_status='revoked';return reply(true)}
  if(path.endsWith('/kr_billing_settings_v1'))return reply([{customer_mode:customerMode,processor_connected:false,test_enabled:!customerMode}]);
  if(path.includes('/kr_billing_')&&body?.p_mode==='test'&&customerMode)throw Error('Client called test billing after customer-mode lock');
  if(path.endsWith('/kr_billing_summary_v1')){
   const test=body.p_mode==='test',s=test?simStatus:'not_paying',mrr=s==='paying'?19900:0;
   return reply([{paying_count:s==='paying'?1:0,former_count:s==='former'?1:0,past_due_count:s==='past_due'?1:0,trial_count:0,not_paying_count:s==='not_paying'?1:0,unconfirmed_count:0,total_records:1,mrr_ore:mrr,received_month_ore:test?simReceived:0,month_start:'2026-12-01'}]);
  }
  if(path.endsWith('/kr_billing_plans_v1')){
   const test=body.p_mode==='test';return reply(billingPlans.map(p=>({...p,paying_count:test&&simStatus==='paying'&&p.code===simPlan?1:0,former_count:test&&simStatus==='former'&&p.code===simPlan?1:0,mrr_ore:test&&simStatus==='paying'&&p.code===simPlan?19900:0,received_month_ore:test&&p.code===simPlan?simReceived:0})));
  }
  if(path.endsWith('/kr_billing_history_v1')){
   const test=body.p_mode==='test',months=Array.from({length:12},(_,i)=>'2026-'+String(12-i).padStart(2,'0')+'-01');
   return reply(months.flatMap((month,i)=>billingPlans.map(p=>{
    const paid=test&&i===0&&p.code===simPlan?simReceived:test&&i===1&&p.code==='pro'?39900:0;
    const refunded=test&&i===1&&p.code==='pro'?5000:0;
    return {month_start:month,plan_code:p.code,plan_name:p.name,paid_ore:paid,refunded_ore:refunded,net_ore:paid-refunded};
   })));
  }
  if(path.endsWith('/kr_billing_rows_v1')){
   const test=body.p_mode==='test',s=test?simStatus:'not_paying',plan=test?simPlan:null;
   return reply([{listing_id:item.id,identity_version:identity,company_name:item.company_name,cvr:item.cvr,current_identity:true,subscription_id:plan?'40000000-0000-4000-8000-000000000088':null,plan_code:plan,plan_name:plan?'Basis':null,monthly_amount_ore:plan?19900:null,subscription_status:plan?(s==='paying'?'active':s==='former'?'canceled':'past_due'):null,paid_until:plan?'2099-12-01T00:00:00Z':null,billing_status:s,has_paid:!!plan,total_filtered:1}]);
  }
  if(path.endsWith('/kr_billing_test_action_v1')){
   assert.equal(customerMode,false);assert.equal(body.p_listing_id,item.id);assert.equal(body.p_identity_version,identity);assert.ok(!('p_mode' in body));billingActions.push(body);
   if(body.p_action==='start'){assert.equal(body.p_plan,'basis');simStatus='paying';simPlan='basis';simReceived=19900;return reply('paying')}
   if(body.p_action==='cancel'){assert.equal(body.p_plan,null);simStatus='former';return reply('former')}
   throw Error('Unexpected billing action');
  }
  if(path.endsWith('/kr_operator_queue_v1')){queueReads++;return reply([item])}
  if(path.endsWith('/kr_operator_counts_v1'))return reply([{review_status:item.review_status,total:1}]);
  if(path.endsWith('/kr_operator_activity_v1')){activityReads++;assert.deepEqual(body,{});if(activityFails)return reply({},503);return reply([{snapshot_at:'2026-12-31T12:00:00Z',private_customers:4,visible_companies:item.approved?1:0,open_invites:inviteRows.filter(r=>r.invite_status==='pending').length,activated_invites:0,open_jobs:4,jobs_without_quotes:1,open_inquiries:2,inquiries_without_quotes:1,visible_quotes:8,visible_threads:5}])}
  if(path.endsWith('/kr_operator_decide_v1')){
   decisions.push(body);assert.equal(body.p_listing_id,item.id);assert.equal(body.p_review_version,item.review_version);
   if(body.p_action==='request_changes'){
    assert.equal(body.p_reason_code,'profile_incomplete');item.review_status='changes_requested';item.reason_code='profile_incomplete';return reply('changes_requested');
   }
   if(body.p_action==='approve'){
    assert.equal(body.p_checks_completed,true);assert.equal(body.p_reason_code,'verified');
    if(staleOnce){staleOnce=false;item.review_version='30000000-0000-4000-8000-000000000090';return reply({},409)}
    item.review_status='active';item.approved=true;item.reason_code='verified';item.subscription_until='2099-12-01T00:00:00Z';return reply('active');
   }
   if(body.p_action==='revoke'){assert.equal(body.p_checks_completed,true);item.review_status='revoked';item.approved=false;item.reason_code=body.p_reason_code;item.subscription_until=null;return reply('revoked')}
  }
  return reply({},404);
 });
 async function login(email){
  await page.getByRole('heading',{name:'Administratorlogin'}).waitFor();
  await page.locator('#operator-login [name=email]').fill(email);await page.locator('#operator-login [name=password]').fill('fictional-test-password');
  await page.getByRole('button',{name:'Log ind som administrator'}).click();
 }
 const overflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');
 const open=async()=>{await page.locator('.operator-profile summary').click();await page.locator('.operator-detail').waitFor()};
 const attest=async()=>{for(const n of ['cvr','contact','branch','confirm'])await page.locator('form[data-action=approve] [name='+n+']').check()};
 await page.goto(base+'operator.html');await login('firma@example.invalid');
 await page.getByText('Kontoen har ikke administratoradgang.',{exact:false}).waitFor();assert.equal(queueReads,0);assert.equal(activityReads,0);
 // The ordinary login must transfer the verified session, even on an inquiry URL.
 const commonLogin=async()=>{
  await page.goto(base+'pilot.html?firm='+item.id);
  await page.getByRole('heading',{name:'Log ind på KundeRadar'}).waitFor();
  await page.locator('#auth-form [name=email]').fill('admin@example.invalid');
  await page.locator('#auth-form [name=password]').fill('fictional-test-password');
  await page.locator('#auth-form button[type=submit]').click();
 };
 const beforeTokenCalls=tokenCalls;
 await commonLogin();await page.getByRole('heading',{name:'Administratoroverblik'}).waitFor();
 assert.equal(tokenCalls,beforeTokenCalls+1,'only one login');assert.equal(profileReads,0,'no ordinary profile lookup');
 assert.equal(page.url(),base+'operator.html');assert.equal(await page.locator('#pilot-main').count(),0);
 assert.equal(await page.locator('.navigation, .footer-admin, a[href*="index.html"], a[href*="pilot.html"]').count(),0,'no customer navigation');
 assert.equal(await page.getByRole('button',{name:'Log ud'}).count(),1);
 await page.getByRole('button',{name:'Aktivitet',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement.id),'operator-activity');
 assert.deepEqual(await page.locator('.activity-metrics .metric strong').allTextContents(),['4','0','4','2','8','5']);
 assert.equal(await page.locator('.activity-metrics').getByText('1 uden prisforslag',{exact:true}).count(),2);
 assert.equal(page.url(),base+'operator.html');
 activityFails=true;await page.getByRole('button',{name:'Opdater',exact:true}).click();await page.getByText('Driftstal kunne ikke hentes.',{exact:false}).waitFor();assert.equal(await page.locator('.activity-metrics').count(),0);
 activityFails=false;await page.getByRole('button',{name:'Opdater',exact:true}).click();await page.locator('.activity-metrics').waitFor();
 assert.equal(feedbackReads,0);await page.getByRole('button',{name:'Feedback',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement.id),'operator-feedback');
 await page.getByRole('button',{name:'Vis feedback'}).click();await page.getByText(feedbackRows[0].body,{exact:true}).waitFor();
 assert.equal(await page.locator('#operator-feedback script').count(),0);assert.equal(await page.locator('#operator-feedback .feedback-item').count(),2);
 const feedback=page.locator('#operator-feedback .feedback-item').filter({hasText:feedbackRows[0].body});
 await feedback.locator('[name=status]').selectOption('in_review');await feedback.getByRole('button',{name:'Gem status'}).click();
 await page.getByText('Feedbackstatus er gemt.',{exact:true}).waitFor();assert.equal(feedbackRows[0].status,'in_review');
 await page.locator('#feedback-filter').selectOption('in_review');await page.waitForFunction(()=>document.querySelectorAll('#operator-feedback .feedback-item').length===1);
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-operator-feedback.png',fullPage:true});
 feedbackFails=true;await page.locator('#operator-feedback').getByRole('button',{name:'Opdater feedback'}).click();await page.getByText('Feedback kunne ikke hentes.',{exact:false}).first().waitFor();assert.equal(await page.locator('#operator-feedback .feedback-item').count(),0);
 feedbackFails=false;await page.getByRole('button',{name:'Skjul feedback'}).click();assert.equal(await page.locator('#operator-feedback .feedback-item').count(),0);
  await page.getByRole('button',{name:'Økonomi',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement.id),'operator-billing');
 await page.screenshot({path:'kr-screens/390-pilot-operator-activity.png',fullPage:true});
 assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});

 await page.getByRole('button',{name:'Administrér invitationer'}).click();await page.locator('#operator-invite-create').waitFor();
 await page.locator('#operator-invite-create [name=account_type]').selectOption('company');
 await page.locator('#operator-invite-create [name=recipient_name]').fill('Fiktivt inviteret firma');
 await page.locator('#operator-invite-create [name=email]').fill('pilot-firma@example.invalid');
 await page.locator('#operator-invite-create [name=confirmed]').check();
 await page.getByRole('button',{name:'Opret engangsinvitation'}).click();await page.getByText('Invitationen er oprettet. Ingen e-mail er sendt.',{exact:true}).waitFor();
 const invitationCode=await page.locator('#issued-invite-code').inputValue();
 assert.match(invitationCode,/^KR-[0-9A-F]{48}$/);assert.equal(inviteWrites[0].p_code_hash,createHash('sha256').update(invitationCode).digest('hex'));
 assert.ok(!JSON.stringify(inviteWrites).includes(invitationCode),'no raw code sent to create endpoint');
 assert.equal(inviteRows.length,1);assert.equal(inviteWrites[0].p_account_type,'company');await page.getByText('1 afventer · 0 aktiveret',{exact:true}).waitFor();assert.equal(page.url(),base+'operator.html');
 assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});
 await page.getByRole('button',{name:'Skjul koden'}).click();assert.equal(await page.locator('#issued-invite-code').count(),0);
 await page.getByRole('button',{name:'Tilbagekald',exact:true}).click();await page.getByRole('button',{name:'Fortryd',exact:true}).click();assert.equal(inviteRows[0].invite_status,'pending');
 await page.getByRole('button',{name:'Tilbagekald',exact:true}).click();await page.getByRole('button',{name:'Bekræft tilbagekaldelse'}).click();await page.getByText('Invitationen er tilbagekaldt.',{exact:true}).waitFor();
 assert.equal(inviteRows[0].invite_status,'revoked');await page.getByText('0 afventer · 0 aktiveret',{exact:true}).waitFor();await overflow();
 await page.locator('#operator-invite-create [name=account_type]').selectOption('person');
 await page.locator('#operator-invite-create [name=recipient_name]').fill('Fiktiv privatkunde');
 await page.locator('#operator-invite-create [name=email]').fill('pilot-kunde@example.invalid');
 await page.locator('#operator-invite-create [name=confirmed]').check();
 await page.getByRole('button',{name:'Opret engangsinvitation'}).click();await page.getByText('Invitationen er oprettet. Ingen e-mail er sendt.',{exact:true}).waitFor();
 assert.equal(inviteWrites[1].p_account_type,'person');assert.equal(inviteWrites[1].p_recipient_name,'Fiktiv privatkunde');
 const privateCode=await page.locator('#issued-invite-code').inputValue();assert.notEqual(privateCode,invitationCode);assert.equal(inviteWrites[1].p_code_hash,createHash('sha256').update(privateCode).digest('hex'));
 assert.ok(!JSON.stringify(inviteWrites).includes(privateCode));
 await page.getByText('Kontotype: Privatkunde.',{exact:false}).waitFor();
 await page.getByRole('button',{name:'Skjul koden'}).click();
 await page.getByText('Privatkunde · pilot-kunde@example.invalid',{exact:true}).waitFor();
 await page.screenshot({path:'kr-screens/390-pilot-invites.png',fullPage:true});
 await page.getByRole('button',{name:'Skjul invitationer'}).click();
 assert.equal(await page.locator('.pilot-metrics .metric').first().locator('strong').innerText(),'1');
 assert.equal(await page.locator('.billing-metrics .metric').first().locator('strong').innerText(),'0');
 await page.getByRole('button',{name:'Simulerede betalinger'}).click();await page.getByText('TESTDATA · Ingen rigtige penge',{exact:true}).waitFor();
 assert.equal(await page.locator('#billing-history-month option').count(),12);
 await page.locator('#billing-history-month').selectOption('2026-11-01');await page.getByText('Månedshistorikken er opdateret.',{exact:true}).waitFor();
 assert.match(await page.locator('.history-net strong').innerText(),/349/);
 assert.match(await page.locator('.history-plan').filter({hasText:'Pro'}).locator('.history-plan-net').innerText(),/349/);
 await page.locator('#billing-history-month').selectOption('2026-12-01');await page.getByText('Månedshistorikken er opdateret.',{exact:true}).waitFor();
 await page.locator('form[data-billing-action=start] [name=plan]').selectOption('basis');
 await page.locator('form[data-billing-action=start] [name=confirm]').check();
 await page.getByRole('button',{name:'Start testabonnement'}).click();await page.getByText('Simulering registreret: Betaler. Ingen rigtige penge.',{exact:true}).waitFor();
 assert.equal(await page.locator('.billing-metrics .metric').first().locator('strong').innerText(),'1');
 assert.match(await page.locator('.billing-metrics .metric').nth(2).locator('strong').innerText(),/199/);
 await page.locator('form[data-billing-action=change] [name=event]').selectOption('cancel');await page.locator('form[data-billing-action=change] [name=confirm]').check();
 await page.getByRole('button',{name:'Anvend simulering'}).click();await page.getByText('Simulering registreret: Tidligere betalende. Ingen rigtige penge.',{exact:true}).waitFor();
 assert.equal(await page.locator('.billing-metrics .metric').nth(1).locator('strong').innerText(),'1');
 assert.equal(billingActions.length,2);
 await page.getByRole('button',{name:'Rigtige betalinger'}).click();await page.getByText('Betalingsløsning ikke tilkoblet',{exact:true}).waitFor();
 assert.equal(await page.locator('.billing-metrics .metric').nth(1).locator('strong').innerText(),'0');
 await page.getByRole('button',{name:'Simulerede betalinger'}).click();await page.getByText('TESTDATA · Ingen rigtige penge',{exact:true}).waitFor();
 await overflow();await page.screenshot({path:'kr-screens/390-pilot-billing-test.png',fullPage:true});
 customerMode=true;await page.locator('#billing-history-month').selectOption('2026-11-01');await page.getByText('Betalingsløsning ikke tilkoblet',{exact:true}).waitFor();
 assert.match(await page.locator('.history-net strong').innerText(),/^0/);assert.equal(await page.locator('#billing-history-month').inputValue(),'2026-12-01');
 assert.equal(await page.getByRole('button',{name:'Simulerede betalinger'}).count(),0);
 assert.equal(await page.locator('.billing-metrics .metric').nth(1).locator('strong').innerText(),'0');
 await page.locator('#operator-search').fill('Ingen match');await page.getByText('Ingen profiler matcher').waitFor();await page.locator('#operator-search').fill('Fiktiv');
 await open();await overflow();await page.screenshot({path:'kr-screens/390-pilot-operator-review.png',fullPage:true});
 // Native required checkboxes prevent accidental approval.
 await page.getByRole('button',{name:'Godkend virksomhed'}).click();assert.equal(decisions.length,0);
 await page.locator('form[data-action=request_changes] [name=reason]').selectOption('profile_incomplete');
 await page.getByRole('button',{name:'Registrér ændringsønske'}).click();await page.getByText('Beslutning registreret: Ændringer ønsket.',{exact:true}).waitFor();
 assert.equal(item.review_status,'changes_requested');
 // Mimic company editing after review; stale version must require new review.
 item.review_status='pending';item.reason_code=null;item.review_version='30000000-0000-4000-8000-000000000089';
 await page.getByRole('button',{name:'Opdater'}).click();await page.getByText('Køen er opdateret.',{exact:true}).waitFor();
 await open();await attest();await page.getByRole('button',{name:'Godkend virksomhed'}).click();
 await page.getByText('Beslutningen kunne ikke bekræftes.',{exact:false}).waitFor();
 await open();await attest();await page.getByRole('button',{name:'Godkend virksomhed'}).click();
 await page.getByText('Beslutning registreret: Godkendt · aktiv prøve.',{exact:true}).waitFor();
 assert.notEqual(decisions[1].p_review_version,decisions[2].p_review_version);assert.equal(item.review_status,'active');assert.equal(await page.locator('.activity-metrics .metric strong').nth(1).innerText(),'1');
 await open();await page.locator('form[data-action=revoke] [name=reason]').selectOption('verification_invalid');await page.locator('form[data-action=revoke] [name=confirm]').check();
 await page.getByRole('button',{name:'Træk godkendelse tilbage'}).click();await page.getByText('Beslutning registreret: Godkendelse trukket tilbage.',{exact:true}).waitFor();assert.equal(await page.locator('.activity-metrics .metric strong').nth(1).innerText(),'0');
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:900});await overflow()}
 const stored=await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length}));assert.deepEqual(stored,{local:0,session:0});
 // Logout and reload both remove the authenticated dashboard.
 await page.getByRole('button',{name:'Log ud'}).click();await page.getByRole('heading',{name:'Administratorlogin'}).waitFor();
 assert.equal(await page.locator('.billing-section').count(),0);assert.equal(await page.locator('.operator-activity').count(),0);
 await login('admin@example.invalid');await page.getByRole('heading',{name:'Administratoroverblik'}).waitFor();
 await page.reload();await page.getByRole('heading',{name:'Administratorlogin'}).waitFor();assert.equal(await page.locator('.billing-section').count(),0);assert.equal(await page.locator('.operator-activity').count(),0);
 await login('admin@example.invalid');await page.getByRole('heading',{name:'Administratoroverblik'}).waitFor();
 // The real dashboard must be hidden until the extra factor is verified.
 const beforeMfa=queueReads;
 await page.getByRole('button',{name:'Opsæt totrinsbekræftelse'}).click();
 await page.getByRole('heading',{name:'Opsæt totrinsbekræftelse'}).waitFor();
 assert.equal(await page.locator('.billing-section').count(),0);assert.equal(await page.locator('.operator-activity').count(),0);
 await page.getByText('Vis den private opsætningsnøgle').click();assert.equal(await page.locator('.mfa-key code').innerText(),setupSecret);
 await page.getByRole('button',{name:'Afbryd opsætning'}).click();
 await page.getByText('Opsætning afbrudt.').waitFor();assert.equal(pendingFactor,false);
 await page.getByRole('button',{name:'Opsæt totrinsbekræftelse'}).click();
 await page.getByRole('heading',{name:'Opsæt totrinsbekræftelse'}).waitFor();
 await page.locator('#operator-mfa [name=code]').fill('000000');await page.getByRole('button',{name:'Bekræft og slå til'}).click();
 await page.getByText('Koden kunne ikke bekræftes.',{exact:false}).waitFor();assert.equal(mfaRequired,false);
 await page.locator('#operator-mfa [name=code]').fill('123456');await page.getByRole('button',{name:'Bekræft og slå til'}).click();
 await page.getByText('Totrinslogin aktiv',{exact:true}).waitFor();assert.equal(mfaRequired,true);assert.equal(await page.locator('.mfa-key').count(),0);
 await page.getByRole('button',{name:'Log ud'}).click();const afterEnrollment=queueReads;
 await login('admin@example.invalid');await page.getByRole('heading',{name:'Bekræft dit login med to trin'}).waitFor();
 assert.equal(queueReads,afterEnrollment);assert.equal(await page.locator('.billing-section').count(),0);assert.equal(await page.locator('.operator-activity').count(),0);
 await page.locator('#operator-mfa [name=code]').fill('123456');await page.getByRole('button',{name:'Bekræft login'}).click();
 await page.getByRole('heading',{name:'Administratoroverblik'}).waitFor();assert.ok(queueReads>beforeMfa);
 await page.clock.install();await page.clock.fastForward(16*60*1000);
 await page.getByText('Du er automatisk logget ud efter 15 minutters inaktivitet.').waitFor();assert.equal(await page.locator('.billing-section').count(),0);assert.equal(await page.locator('.operator-activity').count(),0);
 assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});
 await login('admin@example.invalid');await page.getByRole('heading',{name:'Bekræft dit login med to trin'}).waitFor();
 await page.locator('#operator-mfa [name=code]').fill('123456');await page.getByRole('button',{name:'Bekræft login'}).click();
 await page.getByRole('heading',{name:'Administratoroverblik'}).waitFor();
 enabled=false;await page.getByRole('button',{name:'Opdater'}).click();await page.getByText('Kontoen har ikke administratoradgang.',{exact:false}).waitFor();
 assert.equal(await page.locator('.operator-profile').count(),0);
 // Disabled administrator remains an admin-only account: no customer onboarding, no privileged data.
 const beforeQueue=queueReads;await commonLogin();await page.getByText('Kontoen har ikke administratoradgang.',{exact:false}).waitFor();
 assert.equal(page.url(),base+'operator.html');assert.equal(queueReads,beforeQueue);assert.equal(profileReads,0);
 assert.equal(await page.locator('#profile-form, .billing-section, .navigation').count(),0);
 assert.deepEqual(errors,[]);
 console.log('Operator browser flow: single common login, admin-only shell, no profile, logout and reload, disabled reserved role, denied ordinary account, monthly receipt history, launch gate on month change, one-page billing, simulation, cancellation, live isolation, customer-mode lock, queue/counts, checks, changes, stale revision, approval, revoke, membership disabled. Mock API only.');
 await context.close();
}finally{await browser.close()}
