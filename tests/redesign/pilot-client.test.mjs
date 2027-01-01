import test from 'node:test';
import assert from 'node:assert/strict';
import {createPilotClient,validateCompany,validateJob,validateInquiry} from '../../redesign/pilot-client.mjs';
import {PILOT_URL,PILOT_KEY} from '../../redesign/pilot-config.mjs';
const id='10000000-0000-4000-8000-000000000001', jobId='20000000-0000-4000-8000-000000000001';
const token='synthetic-test-access-token-never-persist';
const response=(body,status=200)=>({ok:status<400,status,json:async()=>body});
const company={company_name:'Fiktiv firma',cvr:'00000000',industry:'Tømrer',work_type:'Montering',description:'Fiktiv beskrivelse',city:'Testby',region:'Midtjylland',contact_email:'test@example.invalid',phone:'11111111',website:'',public_contact_consent:true,postal_code:'7500',hourly_price_dkk_incl_vat:'475',price_note:'',review_profile_url:'https://dk.trustpilot.com/review/example.invalid'};
const job={title:'Fiktiv opgave',description:'En fiktiv prøveopgave',area:'7500',branch:'Tømrer',phone:'11111111',email:'',consent:true};
test('pilot enforces input, real scope and consent',()=>{
 assert.equal(validateCompany(company).hourly_price_dkk_incl_vat,475);
 assert.throws(()=>validateCompany({...company,public_contact_consent:false}),/kontaktoplysninger/);
 assert.throws(()=>validateCompany({...company,cvr:'abc'}),/CVR/);
 assert.throws(()=>validateCompany({...company,review_profile_url:'https://trustpilot.com.attacker.invalid/review/a'}),/Trustpilot/);
 assert.throws(()=>validateCompany({...company,hourly_price_dkk_incl_vat:'-1'}),/timepris/);
 assert.equal(validateJob(job).consent,true);assert.throws(()=>validateJob({...job,consent:false}),/samtykke/);
 assert.throws(()=>validateJob({...job,phone:'no'}),/telefonnummer/);
 assert.throws(()=>validateInquiry({...job,consent:false}),/samtykke/);assert.equal(validateInquiry(job).consent,true);assert.ok(!('branch' in validateInquiry(job)));
});
test('pilot client verifies Auth, uses only pilot URL, fixed scoped API and local logout',async()=>{
 const calls=[];let clock=1000;
 const cli=createPilotClient({now:()=>clock,fetcher:async(url,params)=>{
  const u=new URL(url);assert.equal(u.origin,PILOT_URL);assert.equal(params.headers.apikey,PILOT_KEY);assert.equal(params.credentials,'omit');assert.equal(params.cache,'no-store');assert.equal(params.redirect,'error');
  const body=params.body?JSON.parse(params.body):null;calls.push({path:u.pathname,method:params.method,body,auth:params.headers.Authorization});
  if(u.pathname.endsWith('/token'))return response({access_token:token,expires_in:60,refresh_token:'ignored'});
  if(u.pathname.endsWith('/user'))return response({id,email:'test@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  if(u.pathname.endsWith('/kr_profiles'))return response([{user_id:id,account_type:'person',display_name:'Fiktiv'}]);
  if(u.pathname.endsWith('/kr_publish_job_v1'))return response(jobId);
  if(u.pathname.endsWith('/kr_my_jobs_v1'))return response([]);
  if(u.pathname.endsWith('/kr_create_inquiry_v1'))return response(jobId);
  if(u.pathname.endsWith('/kr_my_inquiries_v1'))return response([]);
  if(u.pathname.endsWith('/kr_company_inquiry_count_v1'))return response(0);
  if(u.pathname.endsWith('/kr_close_inquiry_v1'))return response(true);
  if(u.pathname.endsWith('/logout'))return response(null,204);
  throw Error('unhandled');
 }});
 await assert.rejects(cli.getProfile(),/Log ind igen/);
 const u=await cli.signIn('test@example.invalid','synthetic-password');assert.equal(u.id,id);assert.deepEqual(Object.keys(cli.session()).sort(),['email','id']);
 assert.equal(calls[0].auth,undefined);assert.equal(calls[1].auth,'Bearer '+token);
 assert.equal((await cli.getProfile()).account_type,'person');
 await cli.publishJob(job,jobId);const post=calls.find(x=>x.path.endsWith('kr_publish_job_v1'));
 assert.equal(post.body.p_request_id,jobId);assert.equal(post.body.p_allow_verified_company_contact,true);assert.equal(post.body.p_email,null);assert.ok(!('customer_id' in post.body));
 assert.equal((await cli.myJobs()).length,0);
 const firmId='30000000-0000-4000-8000-000000000001';
 await cli.createInquiry(job,firmId,jobId);const inquiry=calls.find(x=>x.path.endsWith('kr_create_inquiry_v1'));
 assert.equal(inquiry.body.p_listing_id,firmId);assert.equal(inquiry.body.p_request_id,jobId);assert.equal(inquiry.body.p_allow_contact,true);
 assert.ok(!('customer_id' in inquiry.body));assert.ok(!('recipient_name' in inquiry.body));assert.equal(inquiry.body.p_email,null);
 assert.equal((await cli.myInquiries()).length,0);assert.equal(await cli.inquiryCount(),0);assert.equal(await cli.closeInquiry(jobId),true);
 clock+=61000;await assert.rejects(cli.myJobs(),/udløbet/);assert.equal(cli.session(),null);
 await cli.signIn('test@example.invalid','synthetic-password');assert.equal(await cli.signOut(),true);assert.equal(cli.session(),null);
 await assert.rejects(cli.myJobs(),/Log ind igen/);
});
test('verified identity is required and failed login never keeps a token',async()=>{
 let num=0;const cli=createPilotClient({fetcher:async()=>++num===1?response({access_token:token,expires_in:60}):response({id,email:'test@example.invalid'})});
 await assert.rejects(cli.signIn('test@example.invalid','synthetic-password'),/Bekræft/);assert.equal(cli.session(),null);await assert.rejects(cli.getProfile());
});

test('email signup is gated until exact redirect configuration is verified',async()=>{let calls=0;const cli=createPilotClient({fetcher:async()=>{calls++;return response({})}});await assert.rejects(cli.signUp('test@example.invalid','synthetic-password'),/afventer/);assert.equal(calls,0)});

test('account destination is authenticated and fails closed on unknown server response',async()=>{
 let route='operator';const cli=createPilotClient({fetcher:async(url,params)=>{
  const u=new URL(url);
  if(u.pathname.endsWith('/token'))return response({access_token:token,expires_in:60});
  if(u.pathname.endsWith('/user'))return response({id,email:'test@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  assert.equal(u.pathname,'/rest/v1/rpc/kr_pilot_account_route_v1');assert.equal(params.headers.Authorization,'Bearer '+token);assert.equal(params.body,'{}');return response(route);
 }});
 await assert.rejects(cli.accountRoute(),/Log ind igen/);
 await cli.signIn('test@example.invalid','synthetic-password');assert.equal(await cli.accountRoute(),'operator');
 route='account';assert.equal(await cli.accountRoute(),'account');route=null;
 await assert.rejects(cli.accountRoute(),/Kontotypen/);
});

test('operator MFA verifies the factor and upgrades the in-memory session before latching',async()=>{
 const factor='30000000-0000-4000-8000-000000000001',challenge='30000000-0000-4000-8000-000000000002',aal2Token='synthetic-aal2-token-never-persist';
 let pending=false,verified=false,required=false;const calls=[];
 const cli=createPilotClient({now:()=>1000,fetcher:async(url,params)=>{
  const path=new URL(url).pathname,body=params.body?JSON.parse(params.body):null,aal2=params.headers.Authorization==='Bearer '+aal2Token;
  calls.push({path,aal2,body});
  if(path.endsWith('/token'))return response({access_token:token,expires_in:3600});
  if(path.endsWith('/user'))return response({id,email:'admin@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z',factors:pending||verified?[{id:factor,factor_type:'totp',status:verified?'verified':'unverified',friendly_name:'Test'}]:[]});
  if(path.endsWith('/kr_operator_security_v1'))return response([{enabled:true,mfa_required:required,verified_totp:verified,aal2,access_allowed:!required&&!verified||verified&&aal2}]);
  if(path.endsWith('/factors')){pending=true;return response({type:'totp',id:factor,totp:{secret:'JBSWY3DPEHPK3PXP'}})}
  if(path.endsWith('/challenge'))return response({id:challenge});
  if(path.endsWith('/verify')){assert.equal(body.challenge_id,challenge);if(body.code!=='123456')return response({},422);verified=true;pending=false;return response({access_token:aal2Token,expires_in:3600,refresh_token:'ignored'})}
  if(path.endsWith('/kr_operator_require_mfa_v1')){assert.ok(aal2&&verified);required=true;return response(true)}
  throw Error(path);
 }});
 await cli.signIn('admin@example.invalid','synthetic-password');assert.equal((await cli.operatorSecurity()).access_allowed,true);
 const setup=await cli.enrollTotp();assert.equal(setup.id,factor);
 await assert.rejects(cli.verifyTotp(factor,'000000'),/Koden kunne ikke bekræftes/);
 assert.equal(required,false);await cli.verifyTotp(factor,'123456');
 assert.equal((await cli.operatorSecurity()).aal2,true);await cli.requireOperatorMfa();assert.equal((await cli.operatorSecurity()).mfa_required,true);
 assert.equal(cli.sessionExpiresAt(),3601000);
 assert.equal(calls.filter(c=>c.path.endsWith('/kr_operator_require_mfa_v1')).length,1);
});

test('company workspace sends only own scoped stage and live subscription requests',async()=>{
 const calls=[];const cli=createPilotClient({fetcher:async(url,params)=>{
  const path=new URL(url).pathname,body=params.body?JSON.parse(params.body):null;calls.push({path,body});
  if(path.endsWith('/token'))return response({access_token:token,expires_in:3600});
  if(path.endsWith('/user'))return response({id,email:'firma@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  if(path.endsWith('/kr_company_lead_stages_v1'))return response([{kind:'job',source_id:jobId,stage:'contacted',updated_at:'2026-12-29T00:00:00Z'}]);
  if(path.endsWith('/kr_company_subscription_v1'))return response([{billing_status:'trial',plan_code:null,plan_name:null,monthly_amount_ore:null,paid_until:null,processor_connected:false,customer_mode:false,launch_price_ore:29900}]);
  if(path.endsWith('/kr_company_set_lead_stage_v1'))return response(body.p_stage);
  throw Error(path);
 }});
 await cli.signIn('firma@example.invalid','synthetic-password');
 assert.equal((await cli.companyLeadStages()).get('job:'+jobId),'contacted');
 assert.equal((await cli.companySubscription()).launch_price_ore,29900);
 await assert.rejects(cli.setLeadStage('job',jobId,'administrator'),/Ugyldig/);
 assert.equal(await cli.setLeadStage('job',jobId,'quote_sent'),'quote_sent');
 assert.deepEqual(calls.filter(c=>c.path.includes('/rest/v1')).map(c=>c.body),[{},{},{p_kind:'job',p_source_id:jobId,p_stage:'quote_sent'}]);
});

test('invitation client only sends code to fixed activation endpoint, hash to authenticated RPC and never keeps a session',async()=>{
 const code='KR-'+'A'.repeat(48),hash='c'.repeat(64),inviteId='40000000-0000-4000-8000-000000000001';const calls=[];
 const cli=createPilotClient({fetcher:async(url,params)=>{
  const path=new URL(url).pathname,body=params.body?JSON.parse(params.body):null;calls.push({path,body,auth:params.headers.Authorization});
  if(path.endsWith('/kr-pilot-invite'))return response({status:'created'});
  if(path.endsWith('/token'))return response({access_token:token,expires_in:3600});
  if(path.endsWith('/user'))return response({id,email:'admin@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  if(path.endsWith('/kr_operator_create_invite_v2'))return response(inviteId);
  if(path.endsWith('/kr_operator_invites_v2'))return response([]);
  if(path.endsWith('/kr_operator_revoke_invite_v1'))return response(true);
  if(path.endsWith('/kr_pilot_redeem_invite_v1'))return response(true);
  if(path.endsWith('/kr_legacy_private_profile_allowed_v1'))return response(false);
  throw Error(path);
 }});
 assert.equal(await cli.activatePilotInvite({email:'firma@example.invalid',code,password:'synthetic-passphrase'}),'created');
 assert.equal(cli.session(),null);assert.equal(calls[0].auth,undefined);assert.deepEqual(calls[0].body,{email:'firma@example.invalid',code,password:'synthetic-passphrase'});
 await cli.signIn('admin@example.invalid','synthetic-password');
 await assert.rejects(cli.createProfile('company','Fiktiv'),/invitation/);
 assert.equal(await cli.createOperatorInvite({id:inviteId,hash,code,email:'firma@example.invalid',recipientName:'Fiktiv',accountType:'person',deliveryConfirmed:true}),inviteId);
 assert.deepEqual(await cli.operatorInvites(),[]);assert.equal(await cli.revokeOperatorInvite(inviteId),true);assert.equal(await cli.redeemPilotInvite(code),true);
 assert.deepEqual(calls.filter(c=>c.path.endsWith('/kr_operator_create_invite_v2'))[0].body,{p_id:inviteId,p_email:'firma@example.invalid',p_recipient_name:'Fiktiv',p_code_hash:hash,p_delivery_confirmed:true,p_account_type:'person'});
 assert.equal(await cli.legacyPrivateProfileAllowed(),false);
 assert.ok(!JSON.stringify(calls.filter(c=>c.path.includes('/rest/v1'))).includes(code));
});

test('estimate API forwards only source, price, version and choice; scoped reads and auth required',async()=>{
 const ver='30000000-0000-4000-8000-000000000001',qid='30000000-0000-4000-8000-000000000002';
 const q={quote_id:qid,version:ver,kind:'job',source_id:jobId,company_name:'Fiktiv A',price_dkk:2500,note:'Test',interested:false,updated_at:'2026-12-29T10:00:00Z'};
 const calls=[];const cli=createPilotClient({fetcher:async(url,params)=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/token'))return response({access_token:token,expires_in:3600});
  if(path.endsWith('/user'))return response({id,email:'test@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  calls.push({path,body:JSON.parse(params.body),auth:params.headers.Authorization});
  if(path.endsWith('/kr_company_quotes_v1')||path.endsWith('/kr_customer_quotes_v1'))return response([q]);
  if(path.endsWith('/kr_company_save_quote_v1'))return response(ver);
  return response(true);
 }});
 await assert.rejects(cli.customerQuotes(),/Log ind igen/);
 await cli.signIn('test@example.invalid','synthetic-password');
 assert.deepEqual(await cli.customerQuotes(),[q]);assert.deepEqual(await cli.companyQuotes(),[q]);
 await cli.saveQuote('job',jobId,2500,'Test',null);
 await cli.chooseQuote(q,true);await cli.withdrawQuote(q);
 assert.deepEqual(calls.map(x=>x.body),[{},{},{p_kind:'job',p_source_id:jobId,p_price_dkk:2500,p_note:'Test',p_version:null},{p_quote_id:qid,p_version:ver,p_interested:true},{p_quote_id:qid,p_version:ver}]);
 assert.ok(calls.every(x=>x.auth==='Bearer '+token));
 await assert.rejects(cli.saveQuote('job',jobId,-1,''),/samlet pris/);assert.equal(calls.length,5);
});

test('messaging client uses only authorized thread and request IDs, exact read receipts and scoped inbox',async()=>{
 const threadId='30000000-0000-4000-8000-000000000001',messageId='30000000-0000-4000-8000-000000000002',requestId='30000000-0000-4000-8000-000000000003',time='2026-12-29T10:00:00Z';
 const thread={thread_id:threadId,kind:'job',source_id:jobId,source_title:'Fiktiv opgave',counterpart:'Firma',updated_at:time,unread_count:1};
 const row={message_id:messageId,direction:'theirs',body:'Fiktiv besked',created_at:time,unread:true};
 const calls=[];const cli=createPilotClient({fetcher:async(url,params)=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/token'))return response({access_token:token,expires_in:3600});
  if(path.endsWith('/user'))return response({id,email:'test@example.invalid',email_confirmed_at:time});
  calls.push({path,body:JSON.parse(params.body),auth:params.headers.Authorization});
  if(path.endsWith('/kr_message_inbox_v1'))return response([thread]);
  if(path.endsWith('/kr_message_start_v1'))return response(threadId);
  if(path.endsWith('/kr_message_thread_v1'))return response([row]);
  if(path.endsWith('/kr_message_send_v1'))return response(messageId);
  if(path.endsWith('/kr_message_mark_read_v1'))return response(1);
  throw Error(path);
 }});
 await assert.rejects(cli.messageInbox(),/Log ind igen/);
 await cli.signIn('test@example.invalid','synthetic-password');
 assert.deepEqual(await cli.messageInbox(),[thread]);
 assert.equal(await cli.startMessageThread('job',jobId,messageId),threadId);
 assert.deepEqual(await cli.messagePage(threadId),[row]);assert.deepEqual(await cli.messagePage(threadId,messageId),[row]);
 assert.equal(await cli.sendMessage(threadId,requestId,' Fiktivt svar '),messageId);
 assert.equal(await cli.markMessagesRead(threadId,[messageId,messageId]),1);
 assert.deepEqual(calls.map(x=>x.body),[{},{p_kind:'job',p_source_id:jobId,p_quote_id:messageId},{p_thread_id:threadId,p_before_id:null},{p_thread_id:threadId,p_before_id:messageId},{p_thread_id:threadId,p_request_id:requestId,p_body:'Fiktivt svar'},{p_thread_id:threadId,p_message_ids:[messageId]}]);
 assert.ok(calls.every(x=>x.auth==='Bearer '+token));
 await assert.rejects(cli.startMessageThread('job',jobId),/Ugyldig/);assert.equal(calls.length,6);
});
