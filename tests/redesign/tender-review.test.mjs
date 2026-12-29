import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareTenderReview,localDate} from '../../scripts/prepare-pilot-tenders.mjs';
const fixture=(id,change={})=>({id:'ted-'+id,title:'Fiktivt testudbud',description:'Fiktiv beskrivelse',issuer:'Fiktiv myndighed',region:'Danmark',category:'Anlæg og vejarbejde',deadline:'2027-01-03',sourceName:'TED',sourceUrl:'https://ted.europa.eu/da/notice/-/detail/'+id,isDemo:false,...change});
test('TED review rejects demo, expired, wrong links, conflicting duplicates and never approves or invents time',()=>{
 const rows=[fixture('111111-2026'),fixture('111111-2026'),fixture('222222-2026',{deadline:'2026-12-28'}),fixture('333333-2026',{isDemo:true}),fixture('444444-2026',{sourceUrl:'https://ted.europa.eu.evil.invalid/da/notice/-/detail/444444-2026'}),fixture('555555-2026'),fixture('555555-2026',{title:'Fiktiv ændring'}),fixture('666666-2026',{deadline:'2026-12-29',category:'Ukendt'}),fixture('777777-2026',{deadline:'2027-02-31'})];
 const r=prepareTenderReview(rows,{today:'2026-12-29'});assert.equal(r.pending_review,2);assert.equal(r.same_day,1);assert.equal(r.no_branch_suggestion,1);
 assert.equal(r.rejected.conflicting_duplicate,2);assert.equal(r.rejected.identical_duplicate,1);assert.equal(r.rejected.past_deadline_date,1);assert.equal(r.rejected.invalid_deadline_date,1);
 for(const item of r.records){assert.equal(item.review_status,'pending');assert.equal(item.deadline_verified,false);assert.ok(!('deadline' in item));assert.ok(item.review_flags.includes('verify_official_deadline_time'))}
 assert.equal(localDate(new Date('2026-12-28T23:15:00Z')),'2026-12-29');
});
