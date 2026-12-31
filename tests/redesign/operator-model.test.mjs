import test from 'node:test';
import assert from 'node:assert/strict';
import {validateReviewDecision,normalizeQueue,normalizeCounts,normalizeActivity,reviewLabel,reasonLabel} from '../../redesign/operator-model.mjs';
import {createPilotClient} from '../../redesign/pilot-client.mjs';
import {PILOT_URL} from '../../redesign/pilot-config.mjs';
const id='c1810000-0000-4000-8000-000000000001',version='c1820000-0000-4000-8000-000000000001',user='c1830000-0000-4000-8000-000000000001';
const row={id,review_version:version,company_name:'Fiktiv',cvr:'00000000',review_status:'pending',approved:false,user_id:'secret-owner-id',customer_contact:'must not retain'};
test('operator model rejects malformed queue/counts, drops extraneous fields, verifies action and current status',()=>{
 const list=normalizeQueue([row]);assert.equal(list.length,1);assert.equal(list[0].id,id);assert.ok(!('user_id' in list[0]));assert.ok(!('customer_contact' in list[0]));
 assert.throws(()=>normalizeQueue([row,row]),/Ugyldig/);assert.throws(()=>normalizeQueue([{...row,review_version:'abc'}]),/Ugyldig/);
 assert.equal(normalizeCounts([{review_status:'active',total:3}]).active,3);assert.equal(normalizeCounts([]).pending,0);
 assert.throws(()=>normalizeCounts([{review_status:'unknown',total:1}]),/Ugyldig/);assert.throws(()=>normalizeCounts([{review_status:'active',total:-1}]),/Ugyldig/);
 assert.equal(validateReviewDecision(row,'approve','verified',true),true);
 assert.throws(()=>validateReviewDecision(row,'approve','verified',false),/Kontrollér/);
 assert.throws(()=>validateReviewDecision({...row,review_status:'changes_requested'},'approve','verified',true));
 assert.equal(validateReviewDecision(row,'request_changes','profile_incomplete',false),true);
 assert.throws(()=>validateReviewDecision({...row,review_status:'active',approved:true},'revoke','other',false));
 assert.equal(validateReviewDecision({...row,review_status:'active',approved:true},'revoke','verification_invalid',true),true);
 assert.equal(reviewLabel('pending'),'Afventer godkendelse');assert.equal(reasonLabel('toString'),'');
});
const activity={snapshot_at:'2026-12-31T12:00:00Z',private_customers:4,visible_companies:8,open_invites:2,activated_invites:10,open_jobs:4,jobs_without_quotes:1,open_inquiries:4,inquiries_without_quotes:2,visible_quotes:12,visible_threads:10};
test('activity summary only retains valid aggregate counts and rejects inconsistent coverage',()=>{
 assert.deepEqual(normalizeActivity({...activity,email:'must not retain',message:'must not retain'}),activity);
 for(const invalid of [null,{...activity,snapshot_at:'invalid'},{...activity,private_customers:-1},{...activity,visible_threads:0.6},{...activity,open_invites:'2'},{...activity,jobs_without_quotes:5},{...activity,visible_quotes:4}])assert.throws(()=>normalizeActivity(invalid),/Ugyldigt driftsoverblik/);
});
test('operator client uses verified pilot session, narrow RPCs, explicit snapshot and confirmation',async()=>{
 const token='synthetic-operator-token-123456';const calls=[];
 const reply=(data,status=200)=>({ok:status<400,status,json:async()=>data});
 const cli=createPilotClient({fetcher:async(url,params)=>{
  const u=new URL(url);assert.equal(u.origin,PILOT_URL);assert.equal(params.credentials,'omit');assert.equal(params.redirect,'error');
  const body=params.body?JSON.parse(params.body):null;calls.push({path:u.pathname,body,auth:params.headers.Authorization});
  if(u.pathname.endsWith('/token'))return reply({access_token:token,expires_in:3600});
  if(u.pathname.endsWith('/user'))return reply({id:user,email:'operator@example.invalid',email_confirmed_at:'2026-12-29T00:00:00Z'});
  assert.equal(params.headers.Authorization,'Bearer '+token);
  if(u.pathname.endsWith('/kr_is_operator_v1'))return reply(true);
  if(u.pathname.endsWith('/kr_operator_queue_v1'))return reply([row]);
  if(u.pathname.endsWith('/kr_operator_counts_v1'))return reply([{review_status:'pending',total:1}]);
  if(u.pathname.endsWith('/kr_operator_activity_v1'))return reply([activity]);
  if(u.pathname.endsWith('/kr_operator_decide_v1'))return reply('active');
  throw new Error('Unexpected API');
 }});
 await assert.rejects(cli.operatorQueue(),/Log ind igen/);await assert.rejects(cli.operatorActivity(),/Log ind igen/);
 await cli.signIn('operator@example.invalid','synthetic-password');assert.equal(await cli.isOperator(),true);
 assert.equal((await cli.operatorQueue())[0].id,id);assert.equal((await cli.operatorCounts()).pending,1);assert.deepEqual(await cli.operatorActivity(),activity);assert.deepEqual(calls.find(x=>x.path.endsWith('kr_operator_activity_v1')).body,{});
 await assert.rejects(cli.decideReview(row,'approve','verified',false),/Kontrollér/);
 assert.equal(await cli.decideReview(row,'approve','verified',true),'active');
 assert.deepEqual(calls.find(x=>x.path.endsWith('kr_operator_decide_v1')).body,{p_listing_id:id,p_review_version:version,p_action:'approve',p_reason_code:'verified',p_checks_completed:true});
});
