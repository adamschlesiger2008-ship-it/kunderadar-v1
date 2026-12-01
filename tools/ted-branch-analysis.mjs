const groups = {
'VVS':['4533','5072'],'El':['4531','5071'],'Bygge og anlæg':['45'],'Tømrer murer maler gulv':['452625','4542','4543','4544'],'Rengøring facility':['909','79993'],'Grønne områder':['773','451127'],'Vej belægning vinter':['45233','9062','9063'],'Transport':['60','631'],'Affald miljø':['905','907'],'Vagt sikkerhed':['797'],'Fødevarer catering':['15','555'],'Kontor inventar':['301','391'],'Køretøjer værksted':['34','501'],'Sundhed pleje':['33','85'],'IT software':['48','72'],'Ingeniører arkitekter':['712','713'],'Konsulent analyse':['794','7931'],'Kommunikation design':['7934','798','7993'],'Uddannelse':['80'],'Bemanding':['796']
};
const end=new Date();const start=new Date(end);start.setUTCFullYear(start.getUTCFullYear()-1);
const fmt=d=>d.toISOString().slice(0,10).replaceAll('-','');
const notices=new Map();
for(let from=new Date(start);from<end;){
 const to=new Date(Math.min(+end,+from+30*86400000));
 const query='place-of-performance = DNK AND form-type = competition AND publication-date >= '+fmt(from)+' AND publication-date < '+fmt(to);
 const batch=new Map();let total;
 for(let page=1;page<=100;page++){
 const r=await fetch('https://api.ted.europa.eu/v3/notices/search',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,fields:['publication-number','publication-date','classification-cpv','deadline'],page,limit:100,scope:'ALL',paginationMode:'PAGE_NUMBER'}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('TED HTTP '+r.status);
 const d=await r.json();if(!Array.isArray(d.notices)||!Number.isInteger(d.totalNoticeCount))throw Error('Invalid response');
 if(total!==undefined&&total!==d.totalNoticeCount)throw Error('Changing result count');
 total=d.totalNoticeCount;
 for(const n of d.notices){if(!/^\d+-\d{4}$/.test(n['publication-number']||''))throw Error('Invalid ID');batch.set(n['publication-number'],n);}
 if(batch.size>=total||!d.notices.length)break;
 }
 if(batch.size!==total)throw Error('Incomplete period '+fmt(from));
 for(const [id,n] of batch)notices.set(id,n);
 console.log('Period '+fmt(from)+' to '+fmt(to)+': '+total);
 from=to;
}
const rows=[...notices.values()];
const future=n=>Array.isArray(n.deadline)&&n.deadline.some(d=>typeof d==='string'&&Date.parse(d)>Date.now());
const matches=(n,p)=>Array.isArray(n['classification-cpv'])&&n['classification-cpv'].some(c=>typeof c==='string'&&p.some(x=>c.startsWith(x)));
console.log(JSON.stringify({from:fmt(start),toExclusive:fmt(end),total:rows.length,futureDeadline:rows.filter(future).length,unclassified:rows.filter(n=>!Object.values(groups).some(p=>matches(n,p))).length,groups:Object.entries(groups).map(([name,p])=>({name,notices:rows.filter(n=>matches(n,p)).length,futureDeadline:rows.filter(n=>matches(n,p)&&future(n)).length})).sort((a,b)=>b.notices-a.notices),limitations:'Provisional overlapping CPV groups; notice-level counts, not unique contracts, verified open lots or SME suitability.'},null,2));
