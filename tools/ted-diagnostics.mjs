import {mkdir,writeFile} from 'node:fs/promises';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function pacedFetch(url,options){
 await sleep(1500);
 for(let i=0;i<5;i++){
 const r=await fetch(url,options);
 if(r.status!==429)return r;
 if(i===4)return r;
 const h=r.headers.get('retry-after');
 const delay=h===null?30000*2**i:(/^\d+$/.test(h)?Number(h)*1000:Date.parse(h)-Date.now());
 const wait=Math.max(30000*2**i,Number.isFinite(delay)?delay:0);
 await r.body?.cancel();
 if(wait>300000)throw Error('TED retry-after exceeds diagnostic wait budget');
 console.log('TED rate limit; waiting '+wait+' ms');
 await sleep(wait);
 }
}
const now=new Date(), fmt=d=>d.toISOString().slice(0,10).replaceAll('-','');
const since=fmt(new Date(+now-90*86400000)), today=fmt(now);
const dir='ted-diagnostics';await mkdir(dir,{recursive:true});
const base='place-of-performance = DNK AND form-type = competition AND publication-date >= '+since;
const future=n=>Array.isArray(n.deadline)&&n.deadline.some(d=>typeof d==='string'&&Date.parse(d)>+now);
const results={asOf:now.toISOString(),since,today,comparisons:[]};
let samples=[];
for(const scope of ['ACTIVE','ALL']) for(const excludeToday of [false,true]){
 const query=base+(excludeToday?' AND publication-date < '+today:'');
 const rows=new Map();let total;
 for(let page=1;page<=100;page++){
 const r=await pacedFetch('https://api.ted.europa.eu/v3/notices/search',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,fields:['publication-number','publication-date','classification-cpv','deadline'],scope,page,limit:100,paginationMode:'PAGE_NUMBER'}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('TED HTTP '+r.status);
 const d=await r.json();if(!Array.isArray(d.notices)||!Number.isInteger(d.totalNoticeCount))throw Error('Invalid response');
 if(total!==undefined&&total!==d.totalNoticeCount)throw Error('Changing total');total=d.totalNoticeCount;
 for(const n of d.notices){const id=n['publication-number'];if(!/^\d+-\d{4}$/.test(id))throw Error('Invalid ID');rows.set(id,n);}
 if(rows.size>=total||!d.notices.length)break;
 }
 if(rows.size!==total)throw Error('Incomplete results');
 const a=[...rows.values()];
 results.comparisons.push({scope,excludeToday,query,total,futureDeadline:a.filter(future).length,missingDeadline:a.filter(n=>!Array.isArray(n.deadline)||!n.deadline.length).length,futureIds:a.filter(future).map(n=>n['publication-number'])});
 await writeFile(dir+'/report.json',JSON.stringify(results,null,2));
 if(scope==='ACTIVE'&&!excludeToday){
 const multi=a.filter(n=>future(n)&&n.deadline.length>1);
 samples=[...new Map([...multi.slice(0,3),...a.filter(future).slice(0,4),...a.filter(n=>!Array.isArray(n.deadline)||!n.deadline.length).slice(0,2),...a.filter(n=>!future(n)&&Array.isArray(n.deadline)&&n.deadline.length).slice(0,1)].map(n=>[n['publication-number'],n])).values()].slice(0,10);
 }
}
results.samples=[];
for(const n of samples){
 const id=n['publication-number'],url='https://ted.europa.eu/en/notice/'+id+'/xml';
 let downloaded=false, attempts=[];
 for(const candidate of [url,url.replace('/en/','/da/')]){
 try{
 const r=await fetch(candidate,{headers:{Accept:'application/xml,text/xml;q=0.9,*/*;q=0.1'},signal:AbortSignal.timeout(30000)});
 const xml=await r.text();
 const meta={status:r.status,contentType:r.headers.get('content-type'),bytes:Buffer.byteLength(xml),finalUrl:r.url};
 attempts.push(meta);
 if(!r.ok)continue;
 const root=xml.replace(/^\uFEFF/,'').replace(/^\s*<\?xml[^?]*\?>/,'').trimStart();
 if(!/^<(?:[\w.-]+:)?(?:ContractNotice|ContractAwardNotice|PriorInformationNotice|TED_EXPORT)\b/.test(root))continue;
 await writeFile(dir+'/'+id+'.xml',xml);results.samples.push({id,url:candidate,searchFields:n,downloaded:true,attempts});downloaded=true;break;
 }catch(e){attempts.push({error:e.message});}
 }
 if(!downloaded)results.samples.push({id,url,downloaded:false,attempts});

}
await writeFile(dir+'/report.json',JSON.stringify(results,null,2));
console.log(JSON.stringify({...results,comparisons:results.comparisons.map(({futureIds,...r})=>r),samples:results.samples.map(({searchFields,...r})=>r)},null,2));
if(results.samples.filter(s=>s.downloaded).length<5)throw Error('Fewer than five XML samples downloaded');
