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
 ['/rest/v1/rpc/kr_billing_settings_v1','POST'],
 ['/rest/v1/rpc/kr_billing_summary_v1','POST','{"p_mode":"live"}'],
 ['/rest/v1/rpc/kr_billing_plans_v1','POST','{"p_mode":"live"}'],
 ['/rest/v1/rpc/kr_billing_history_v1','POST','{"p_mode":"live"}'],
 ['/rest/v1/rpc/kr_billing_rows_v1','POST','{"p_mode":"live","p_status":"all","p_plan":null,"p_search":"","p_offset":0}'],
 ['/rest/v1/rpc/kr_pilot_account_route_v1','POST'],
 ['/rest/v1/rpc/kr_is_operator_v1','POST'],
 ['/rest/v1/rpc/kr_operator_security_v1','POST'],
 ['/rest/v1/rpc/kr_operator_queue_v1','POST'],
 ['/rest/v1/rpc/kr_operator_counts_v1','POST'],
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
