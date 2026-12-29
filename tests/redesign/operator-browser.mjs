import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.KR_PREVIEW_BASE||'http://127.0.0.1:8765/redesign/';
const origin='https://vnsjcvjmrjzgyxnwauxk.supabase.co';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox']});
const admin='10000000-0000-4000-8000-000000000088',ordinary='10000000-0000-4000-8000-000000000089';
const item={id:'20000000-0000-4000-8000-000000000088',review_version:'30000000-0000-4000-8000-000000000088',company_name:'Fiktiv Tømrer',cvr:'00000000',industry:'Tømrer',work_type:'Montering',description:'En fiktiv virksomhed',city:'Testby',region:'Midtjylland',contact_email:'test@example.invalid',phone:'11111111',website:'',postal_code:'7500',hourly_price_dkk_incl_vat:475,public_contact_consent:true,approved:false,subscription_until:null,created_at:'2026-12-29T00:00:00Z',review_status:'pending',reason_code:null,reviewed_at:null};
let enabled=true,queueReads=0,staleOnce=true;const decisions=[];
await mkdir('kr-screens',{recursive:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:900}});const page=await context.newPage();const errors=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('request',req=>{if(req.url().includes('supabase.co'))assert.ok(req.url().startsWith(origin),'no production network')});
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'apikey,authorization,content-type,prefer'};
 await page.route(origin+'/**',async route=>{
  const req=route.request(),u=new URL(req.url()),m=req.method(),path=u.pathname;
  if(m==='OPTIONS')return route.fulfill({status:200,headers});
  const body=req.postDataJSON?.()||null,auth=req.headers().authorization,uid=auth==='Bearer synthetic-admin-token-123456789'?admin:auth==='Bearer synthetic-company-token-123456789'?ordinary:null;
  const reply=(data,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:status===204?'':JSON.stringify(data)});
  if(path==='/auth/v1/token')return reply({access_token:body.email.startsWith('admin')?'synthetic-admin-token-123456789':'synthetic-company-token-123456789',expires_in:3600});
  if(path==='/auth/v1/user')return reply({id:uid,email:uid===admin?'admin@example.invalid':'firma@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  if(path==='/auth/v1/logout')return reply(null,204);
  if(path.endsWith('/kr_is_operator_v1'))return reply(uid===admin&&enabled);
  if(uid!==admin||!enabled)return reply({},403);
  if(path.endsWith('/kr_operator_queue_v1')){queueReads++;return reply([item])}
  if(path.endsWith('/kr_operator_counts_v1'))return reply([{review_status:item.review_status,total:1}]);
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
 await page.getByText('Kontoen har ikke administratoradgang.',{exact:false}).waitFor();assert.equal(queueReads,0);
 await login('admin@example.invalid');await page.getByRole('heading',{name:'Godkendelseskø'}).waitFor();
 assert.equal(await page.locator('.operator-content .metric').first().locator('strong').innerText(),'1');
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
 assert.notEqual(decisions[1].p_review_version,decisions[2].p_review_version);assert.equal(item.review_status,'active');
 await open();await page.locator('form[data-action=revoke] [name=reason]').selectOption('verification_invalid');await page.locator('form[data-action=revoke] [name=confirm]').check();
 await page.getByRole('button',{name:'Træk godkendelse tilbage'}).click();await page.getByText('Beslutning registreret: Godkendelse trukket tilbage.',{exact:true}).waitFor();
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:900});await overflow()}
 const stored=await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length}));assert.deepEqual(stored,{local:0,session:0});
 enabled=false;await page.getByRole('button',{name:'Opdater'}).click();await page.getByText('Kontoen har ikke administratoradgang.',{exact:false}).waitFor();
 assert.equal(await page.locator('.operator-profile').count(),0);assert.deepEqual(errors,[]);
 console.log('Operator browser flow: denied ordinary account, queue/counts, checks, changes, stale revision, approval, revoke, membership disabled. Mock API only.');
 await context.close();
}finally{await browser.close()}
