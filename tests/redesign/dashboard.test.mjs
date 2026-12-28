import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchCompanyDashboard,normalizeCompanyDashboard} from '../../redesign/dashboard-data.mjs';
test('dashboard reads own aggregate via RPC; no fabricated metrics',async()=>{
 const row={listing_id:'fixture',company_name:'Fictional company',approved:true,active:true,access_until:'2099-12-01T00:00:00Z',relevant_jobs:3,profile_views:900,rating:5};
 const firm=await fetchCompanyDashboard({rpc:async(...a)=>{assert.deepEqual(a,['kr_company_dashboard_v1']);return {data:[row],error:null}}});
 assert.equal(firm.relevantJobs,3);assert.equal(firm.profileViews,null);assert.equal(firm.customerInquiries,null);assert.equal(firm.rating,null);
 assert.equal(normalizeCompanyDashboard([{...row,access_until:'2000-01-01T00:00:00Z'}]).relevantJobs,0);
 assert.equal(normalizeCompanyDashboard([{...row,approved:false}]).relevantJobs,0);
 assert.equal(normalizeCompanyDashboard([]),null);assert.equal(normalizeCompanyDashboard([row,row]),null);
 await assert.rejects(fetchCompanyDashboard({rpc:async()=>({data:null,error:{message:'untrusted'}})}),/kunne ikke/);
});
