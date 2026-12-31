import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBillingSettings,normalizeBillingSummary,normalizeBillingPlans,normalizeBillingRows,normalizeBillingHistory,validateTestBillingAction,formatMoney,billingLabel} from '../../redesign/billing-model.mjs';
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

test('monthly receipt history is complete, bounded and keeps signed net amounts separate from MRR',()=>{
 const rows=Array.from({length:12},(_,i)=>[{month_start:'2026-'+String(12-i).padStart(2,'0')+'-01',plan_code:'intro',plan_name:'Introduktion',paid_ore:i===1?29900:0,refunded_ore:i===0?3000:0,net_ore:i===1?29900:i===0?-3000:0,secret:'not retained'},{month_start:'2026-'+String(12-i).padStart(2,'0')+'-01',plan_code:'pro',plan_name:'Pro',paid_ore:i===0?39900:0,refunded_ore:0,net_ore:i===0?39900:0}]).flat();
 const history=normalizeBillingHistory(rows);
 assert.equal(history.length,12);assert.equal(history[0].net_ore,36900);assert.equal(history[0].refunded_ore,3000);assert.equal(history[0].plans[0].net_ore,-3000);assert.ok(!('secret' in history[0].plans[0]));
 assert.throws(()=>normalizeBillingHistory(rows.slice(1)));assert.throws(()=>normalizeBillingHistory([...rows,rows[0]]));assert.throws(()=>normalizeBillingHistory([{...rows[0],net_ore:1},...rows.slice(1)]));
 const b={...freshBilling(),settings:{customer_mode:false,processor_connected:false,test_enabled:true},summary,plans:[plan],rows:[row],history,historyMonth:'2026-11-01'};
 const html=billingView(b);assert.match(html,/Månedshistorik/);assert.match(html,/value="2026-11-01" selected/);assert.match(html,/Netto ekskl. moms/);assert.match(html,/299/);
});
