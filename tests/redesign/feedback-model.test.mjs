import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFeedback,normalizeFeedback,validateFeedbackStatus} from '../../redesign/feedback-model.mjs';
import {feedbackView,operatorFeedbackView} from '../../redesign/feedback-ui.mjs';
const row={id:'a1000000-0000-4000-8000-000000000001',account_type:'company',category:'bug',status:'new',body:'<script>Fiktiv fejl</script>',created_at:'2027-01-01T10:00:00Z',updated_at:'2027-01-01T10:00:00Z'};
test('feedback validates bounded text and category',()=>{
 assert.deepEqual(validateFeedback('idea','  Fiktiv god idé  '),{category:'idea',body:'Fiktiv god idé'});
 for(const [c,b] of [['toString','Langt nok forslag'],['bug','kort'],['bug','x'.repeat(1001)],['bug',null]])assert.throws(()=>validateFeedback(c,b));
});
test('rows reject malformed responses; private extra fields never enter UI',()=>{
 const clean=normalizeFeedback([{...row,user_id:'SECRET',email:'SECRET'}]);assert.deepEqual(clean,[row]);
 assert.throws(()=>normalizeFeedback([row,row]));assert.throws(()=>normalizeFeedback([{...row,status:'unknown'}]));assert.throws(()=>normalizeFeedback([row],0));assert.throws(()=>validateFeedbackStatus(row,'bad'));
 assert.doesNotThrow(()=>validateFeedbackStatus(row,'resolved'));
 const admin=operatorFeedbackView({rows:clean,open:true,filter:'all'});assert.ok(admin.includes('&lt;script&gt;'));assert.ok(!admin.includes('<script>'));assert.ok(!admin.includes('SECRET'));
 const own=feedbackView(clean,{body:'<img onerror=alert(1)>',category:'bug'});assert.ok(own.includes('&lt;img'));assert.ok(!own.includes('<img'));assert.ok(!own.includes('data-feedback-id'));
 assert.ok(!operatorFeedbackView({rows:clean,open:false,filter:'all'}).includes('Fiktiv fejl'));
});
