// Actual one-off public read against the approved isolated pilot project.
// No credentials except the browser publishable key; no signups/writes.
import {PILOT_URL,PILOT_KEY} from '../../redesign/pilot-config.mjs';
import {fetchPublicDirectory} from '../../redesign/model.mjs';
const result=await fetchPublicDirectory(PILOT_URL,PILOT_KEY,{enriched:true,signal:AbortSignal.timeout(15000)});
console.log('Live pilot directory REST read succeeded; visible profiles:',result.firms.length);
const settings=await fetch(PILOT_URL+'/auth/v1/settings',{method:'GET',headers:{apikey:PILOT_KEY,Accept:'application/json'},cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
if(!settings.ok)throw new Error('Public Auth settings endpoint failed: HTTP '+settings.status);
const data=await settings.json();
console.log('Live pilot Auth settings endpoint: OK; email provider:',data?.external?.email===true,'signup disabled:',data?.disable_signup===true,'email autoconfirm:',data?.mailer_autoconfirm===true);
// Auth-level signup is a release gate, not inferred from the hidden UI.
if(data?.disable_signup!==true){
 console.warn('RELEASE BLOCKER: Auth-level public signup is still enabled. Database profile gate blocks uninvited accounts; owner must disable Auth signup before external pilot.');
 if(process.env.KR_REQUIRE_AUTH_SIGNUP_DISABLED==='true')throw new Error('Public Auth signup must be disabled before external pilot.');
}
// Negative tests against the isolated project's real REST gateway. Only reads
// and read-only RPCs; no attempt to insert/update any row.
const denied=[
 ['/rest/v1/kr_service_listings?select=user_id&limit=1','GET'],
 ['/rest/v1/kr_jobs?select=id&limit=1','GET'],
 ['/rest/v1/kr_job_contacts?select=phone&limit=1','GET'],
 ['/rest/v1/kr_tender_opportunities?select=id&limit=1','GET'],
 ['/rest/v1/rpc/kr_relevant_jobs_v1','POST'],
 ['/rest/v1/rpc/kr_relevant_tenders_v1','POST'],
 ['/rest/v1/kr_direct_inquiries?select=id&limit=1','GET'],
 ['/rest/v1/kr_inquiry_contacts?select=phone&limit=1','GET'],
 ['/rest/v1/rpc/kr_my_inquiries_v1','POST'],
 ['/rest/v1/rpc/kr_company_inquiries_v1','POST'],
 ['/rest/v1/rpc/kr_company_inquiry_count_v1','POST'],
 ['/rest/v1/rpc/kr_company_lead_stages_v1','POST'],
 ['/rest/v1/rpc/kr_company_subscription_v1','POST'],
 ['/rest/v1/rpc/kr_company_quotes_v1','POST'],
 ['/rest/v1/rpc/kr_customer_quotes_v1','POST'],
 ['/rest/v1/rpc/kr_message_inbox_v1','POST'],
 ['/rest/v1/rpc/kr_message_thread_v1','POST','{"p_thread_id":"c2202000-0000-4000-8000-000000000001","p_before_id":null}'],
 ['/rest/v1/rpc/kr_billing_settings_v1','POST'],
 ['/rest/v1/rpc/kr_billing_summary_v1','POST','{"p_mode":"live"}'],
 ['/rest/v1/rpc/kr_billing_plans_v1','POST','{"p_mode":"live"}'],
 ['/rest/v1/rpc/kr_billing_history_v1','POST','{"p_mode":"live"}'],
 ['/rest/v1/rpc/kr_billing_rows_v1','POST','{"p_mode":"live","p_status":"all","p_plan":null,"p_search":"","p_offset":0}'],
 ['/rest/v1/rpc/kr_pilot_account_route_v1','POST'],
 ['/rest/v1/rpc/kr_is_operator_v1','POST'],
 ['/rest/v1/rpc/kr_operator_security_v1','POST'],
 ['/rest/v1/rpc/kr_operator_invites_v1','POST'],
 ['/rest/v1/rpc/kr_operator_invites_v2','POST'],
 ['/rest/v1/rpc/kr_legacy_private_profile_allowed_v1','POST'],
 ['/rest/v1/rpc/kr_operator_queue_v1','POST'],
 ['/rest/v1/rpc/kr_operator_counts_v1','POST'],
 ['/rest/v1/rpc/kr_operator_activity_v1','POST'],
 ['/rest/v1/rpc/kr_feedback_mine_v1','POST'],
 ['/rest/v1/rpc/kr_operator_feedback_v1','POST','{"p_status":"all"}'],
 ['/rest/v1/rpc/kr_my_listing_review_v1','POST'],
 ['/rest/v1/rpc/kr_inquiry_contact_v1','POST','{"p_inquiry_id":"c1720000-0000-4000-8000-000000000001"}']
];
for(const [path,method,body] of denied){
 const headers={apikey:PILOT_KEY,Accept:'application/json'};
 if(method==='POST')headers['Content-Type']='application/json';
 const response=await fetch(PILOT_URL+path,{method,headers,body:method==='POST'?(body||'{}'):undefined,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(![401,403,404].includes(response.status))throw new Error('Expected anonymous permission denial on '+path.split('?')[0]+', got HTTP '+response.status);
 console.log('Live anonymous access denied:',path.split('?')[0],response.status);
}

// An unissued synthetic code exercises the deployed Edge gateway and the
// service-only reservation lookup without any Auth account creation or mail.
const mockCode='KR-'+Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
const inviteCheck=await fetch(PILOT_URL+'/functions/v1/kr-pilot-invite',{
 method:'POST',headers:{apikey:PILOT_KEY,Origin:'https://kunderadar-redesign-v1.kunderadar-v1.pages.dev','Content-Type':'application/json'},
 body:JSON.stringify({email:'unissued-pilot-smoke@example.invalid',code:mockCode,password:'synthetic-nonaccount-password'}),
 cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(20000)
});
if(inviteCheck.status!==400||(await inviteCheck.json())?.status!=='invalid')throw Error('Live invitation should deny an unissued code: HTTP '+inviteCheck.status);
console.log('Live invitation Edge rejects an unissued code, without creating an account.');
