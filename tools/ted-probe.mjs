const endpoint='https://api.ted.europa.eu/v3/notices/search';
const date=new Date(Date.now()-30*86400000).toISOString().slice(0,10).replaceAll('-','');
const query='place-of-performance = DNK AND form-type = competition AND publication-date >= '+date;
const fields=['publication-number','notice-title','buyer-name','form-type','publication-date','classification-cpv','deadline'];
const notices=new Map();let total=0;
for(let page=1;page<=20;page++){
 const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,fields,page,limit:100,scope:'ACTIVE',paginationMode:'PAGE_NUMBER'}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('TED HTTP '+r.status+' '+(await r.text()).slice(0,500));
 const d=await r.json();if(!Array.isArray(d.notices)||!Number.isInteger(d.totalNoticeCount))throw Error('Unexpected response');
 total=d.totalNoticeCount;
 for(const n of d.notices){if(!n['publication-number'])throw Error('Missing publication number');notices.set(n['publication-number'],n);}
 if(notices.size>=total||d.notices.length===0)break;
}
if(notices.size!==total)throw Error('Incomplete or changing results: '+notices.size+'/'+total);
const now=Date.now();const rows=[...notices.values()].map(n=>{
 const cpv=[...new Set((Array.isArray(n['classification-cpv'])?n['classification-cpv']:[]).filter(x=>typeof x==='string'&&/^\d{8}$/.test(x)))];
 const deadlines=(Array.isArray(n.deadline)?n.deadline:[]).filter(x=>typeof x==='string'&&Number.isFinite(Date.parse(x)));
 const future=deadlines.filter(x=>Date.parse(x)>now);
 return {id:n['publication-number'],title:n['notice-title']?.dan??n['notice-title']?.eng??null,cpv,deadlines,future,source:n.links?.html?.DAN??null};
});
const open=rows.filter(n=>n.future.length);
const groups={VVS:['4533','5072'],Have:['773','451127'],Transport:['60','601','631']};
console.log(JSON.stringify({total,unique:rows.length,withFutureDeadline:open.length,withoutValidDeadline:rows.filter(n=>!n.deadlines.length).length,withoutFutureDeadline:rows.filter(n=>n.deadlines.length&&!n.future.length).length,preview:Object.fromEntries(Object.entries(groups).map(([k,p])=>{const matches=open.filter(n=>n.cpv.some(c=>p.some(x=>c.startsWith(x))));return [k,{count:matches.length,sample:matches.slice(0,3)}]}))},null,2));
if(!open.length)throw Error('No future deadlines found');
