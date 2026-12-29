import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBillingSettings,normalizeBillingSummary,normalizeBillingPlans,normalizeBillingRows,validateTestBillingAction,formatMoney,billingLabel} from '../../redesign/billing-model.mjs';
import {billingView,freshBilling} from '../../redesign/billing-ui.mjs';
const listing='c1910000-0000-4000-8000-000000000002',identity='c1920000-0000-4000-8000-000000000001',req='c1930000-0000-4000-8000-000000000001';
const row={listing_id:listing,identity_version:identity,company_name:'Fiktiv',cvr:'00000000',current_identity:true,subscription_id:null,plan_code:null,plan_name:null,monthly_amount_ore:null,subscription_status:null,paid_until:null,billing_status:'not_paying',has_paid:false,total_filtered:1,customer_contact:'must not retain'};
const summary={paying_count:0,former_count:0,past_due_count:0,trial_count:0,not_paying_count:1,unconfirmed_count:0,total_records:1,mrr_ore:0,received_month_ore:0,month_start:'2026-12-01'};
const plan={code:'intro',name:'Introduktion',monthly_price_ore:29900,launch_available:true,paying_count:0,former_count:0,mrr_ore:0,received_month_ore:0};
test('billing data uses integer minor units, explicit statuses, and validated counts',()=>{
 assert.equal(normalizeBillingSummary(summary).mrr_ore,0);
 assert.throws(()=>normalizeBillingSummary({...summary,total_records:2}));assert.throws(()=>normalizeBillingSummary({...summary,mrr_ore:-50}));
 assert.equal(normalizeBillingSummary({...summary,received_month_ore:-5000}).received_month_ore,-5000);
 assert.equal(normalizeBillingPlans([plan])[0].monthly_price_ore,29900);assert.throws(()=>normalizeBillingPlans([plan,plan]));
 assert.equal(normalizeBillingRows([row]).length,1);assert.ok(!('customer_contact' in normalizeBillingRows([row])[0]));
 assert.throws(()=>normalizeBillingRows([{...row,billing_status:'made_up'}]));
 assert.equal(validateTestBillingAction(row,'start','intro',req),true);assert.throws(()=>validateTestBillingAction({...row,current_identity:false},'start','intro',req));
 assert.match(formatMoney(29900),/299/);assert.equal(billingLabel('former'),'Tidligere betalende');
});
test('customer-mode configuration suppresses simulation controls; test data labeled; live no false earnings',()=>{
 const live={...freshBilling(),settings:{customer_mode:false,processor_connected:false,test_enabled:true},summary,plans:[plan],rows:[row]};
 assert.match(billingView(live),/Betalingsløsning ikke tilkoblet/);assert.ok(!billingView(live).includes('Start testabonnement'));
 const simulated={...live,mode:'test'};assert.match(billingView(simulated),/TESTDATA/);assert.match(billingView(simulated),/Start testabonnement/);
 assert.equal(normalizeBillingSettings({customer_mode:true,processor_connected:false,test_enabled:false}).test_enabled,false);
 assert.throws(()=>normalizeBillingSettings({customer_mode:true,processor_connected:true,test_enabled:true}));
 const launched={...live,mode:'live',settings:{customer_mode:true,processor_connected:false,test_enabled:false}};
 assert.ok(!billingView(launched).includes('Simulerede betalinger'));assert.ok(!billingView(launched).includes('Start testabonnement'));
});
