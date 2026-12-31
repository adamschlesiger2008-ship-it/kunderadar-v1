import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeLeadStages,normalizeCompanySubscription,filterCompanyLeads,filterCompanyTenders,validateLeadStage,leadKey} from '../../redesign/company-model.mjs';
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
const row={kind:'job',source_id:a,stage:'contacted',updated_at:'2026-12-29T10:00:00Z'};
test('company stages are strict, separate source ID namespaces and filter real rows',()=>{
 const stages=normalizeLeadStages([row,{...row,kind:'inquiry',stage:'quote_sent'}]);
 assert.equal(stages.get(leadKey('job',a)),'contacted');assert.equal(stages.get(leadKey('inquiry',a)),'quote_sent');
 assert.throws(()=>normalizeLeadStages([row,row]),/Dublet/);
 assert.throws(()=>normalizeLeadStages([{...row,stage:'new'}]),/Ugyldig/);
 assert.throws(()=>validateLeadStage('job',a,'administrator'),/Ugyldig/);
 const items=[{id:a,title:'Terrasse',city:'Holstebro'},{id:b,title:'Tag',city:'Aarhus'}];
 assert.deepEqual(filterCompanyLeads(items,'job',stages,{search:'holsteBRO',stage:'contacted'}),[items[0]]);
 assert.deepEqual(filterCompanyLeads(items,'job',stages,{stage:'new'}),[items[1]]);
 assert.deepEqual(filterCompanyTenders([{title:'Reparation',authority:'Fiktiv kommune'}],'kommune'),[{title:'Reparation',authority:'Fiktiv kommune'}]);
});
const trial={billing_status:'trial',plan_code:null,plan_name:null,monthly_amount_ore:null,paid_until:null,processor_connected:false,customer_mode:false,launch_price_ore:29900};
test('company subscription carries only approved live public fields, validates plan and amounts',()=>{
 assert.deepEqual(normalizeCompanySubscription({...trial,provider_subscription_ref:'hidden'}),trial);
 assert.throws(()=>normalizeCompanySubscription({...trial,billing_status:'paying'}),/Ugyldig/);
 assert.throws(()=>normalizeCompanySubscription({...trial,launch_price_ore:-1}),/Ugyldig/);
 const paid={...trial,billing_status:'paying',plan_code:'intro',plan_name:'Introduktion',monthly_amount_ore:29900,paid_until:'2099-12-01T00:00:00Z'};
 assert.deepEqual(normalizeCompanySubscription(paid),paid);
});
