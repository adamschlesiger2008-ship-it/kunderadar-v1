const endpoint='https://api.ted.europa.eu/v3/notices/search';
const base=['publication-number','notice-title','buyer-name','form-type'];
const date=new Date(Date.now()-30*86400000).toISOString().slice(0,10).replaceAll('-','');
async function probe(query,fields){
 const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,fields,page:1,limit:5,scope:'ACTIVE',paginationMode:'PAGE_NUMBER'}),signal:AbortSignal.timeout(20000)});
 const raw=await r.text();
 if(!r.ok){console.log(JSON.stringify({query,fields,http:r.status,error:raw.slice(0,400)}));return null;}
 const d=JSON.parse(raw);
 if(!Array.isArray(d.notices))throw Error('Unexpected response');
 console.log(JSON.stringify({query,fields,total:d.totalNoticeCount,returned:d.notices.length,sample:d.notices.slice(0,2).map(n=>({...n,'notice-title':n['notice-title']?.dan??n['notice-title']?.eng??null,'buyer-name':undefined}))},null,2));
 return d;
}
const original='place-of-performance = DNK';
const recent=original+' AND form-type = competition AND publication-date >= '+date;
const result=await probe(recent,base);
const query=result?recent:original;
if(!result && !await probe(original,base))throw Error('Baseline failed');
for(const field of ['publication-date','deadline-receipt-tender-date','classification-cpv','deadline','classification-cpv-code','BT-131(d)-Lot','BT-262-Lot']) await probe(query,[...base,field]);
if(!result)process.exitCode=1;
