import test from 'node:test';
import assert from 'node:assert/strict';
import {validateQuote,normalizeQuotes,quotesFor,quotePrice} from '../../redesign/quote-model.mjs';
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',j='20000000-0000-4000-8000-000000000001',v='30000000-0000-4000-8000-000000000001';
const row={quote_id:a,version:v,kind:'job',source_id:j,company_name:'Fiktiv A',price_dkk:1000,note:'Fiktiv note',interested:false,updated_at:'2026-12-29T10:00:00Z'};
test('price estimate validates whole kroner, source identity and optional bounded note',()=>{
 assert.deepEqual(validateQuote('job',j,'2500',' test ',v),{price:2500,note:'test',version:v});
 for(const price of ['',0,-1,'1.2','1e3','1,50','10000001','Infinity'])assert.throws(()=>validateQuote('job',j,price,''));
 assert.throws(()=>validateQuote('tender',j,1,''));assert.throws(()=>validateQuote('job','wrong',1,''));
 assert.throws(()=>validateQuote('job',j,1,'x'.repeat(801)));assert.throws(()=>validateQuote('inquiry',j,1,'','wrong'));
 assert.equal(quotePrice(2500),'2.500 kr.');
});
test('estimate parser rejects malformed/private fields and comparison orders relevant quotes',()=>{
 const rows=normalizeQuotes([{...row,phone:'do not retain'},{...row,quote_id:b,company_name:'Fiktiv B',price_dkk:700}]);
 assert.equal(rows[0].phone,undefined);assert.deepEqual(quotesFor(rows,'job',j).map(r=>r.quote_id),[b,a]);
 assert.deepEqual(quotesFor(rows,'inquiry',j),[]);
 for(const invalid of [{...row,price_dkk:-10},{...row,interested:'true'},{...row,version:null},{...row,updated_at:'oops'}])assert.throws(()=>normalizeQuotes([invalid]));
 assert.throws(()=>normalizeQuotes([row,row]));
});
