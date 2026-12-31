Deno.serve(async(req:Request)=>{
 const out=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(req.method!=='POST')return out({error:'POST required'},405);
 let key:string|undefined;
 try{key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').ted_import;}catch{return out({error:'Server configuration'},503);}
 if(typeof key!=='string'||!key.startsWith('sb_secret_')||req.headers.get('apikey')!==key)return out({error:'Forbidden'},403);
 try{
 const start=new Date().toISOString();
 const date=new Date(Date.now()-90*86400000).toISOString().slice(0,10).replaceAll('-','');
 const query='place-of-performance = DNK AND form-type = competition AND publication-date >= '+date;
 const fields=['publication-number','notice-title','buyer-name','form-type','publication-date','classification-cpv','deadline'];
 const rows=new Map<string,any>();let total=-1;
 for(let page=1;page<=30;page++){
 const r=await fetch('https://api.ted.europa.eu/v3/notices/search',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,fields,page,limit:100,scope:'ACTIVE',paginationMode:'PAGE_NUMBER'}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('TED HTTP '+r.status);
 const d=await r.json();
 if(!Array.isArray(d.notices)||!Number.isInteger(d.totalNoticeCount))throw Error('Invalid TED response');
 if(total!==-1&&total!==d.totalNoticeCount)throw Error('Changing result count');
 total=d.totalNoticeCount;
 for(const n of d.notices){
 const id=n['publication-number'];const pub=n['publication-date']?.slice(0,10);
 if(typeof id!=='string'||!/^\d+-\d{4}$/.test(id)||typeof pub!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(pub))throw Error('Invalid notice identity');
 const cpv=[...new Set((Array.isArray(n['classification-cpv'])?n['classification-cpv']:[]).filter((x:unknown)=>typeof x==='string'&&/^\d{8}$/.test(x)))];
 const deadlines=[...new Set((Array.isArray(n.deadline)?n.deadline:[]).filter((x:unknown)=>typeof x==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x))))];
 rows.set(id,{publication_number:id,title:n['notice-title']?.dan??n['notice-title']?.eng??null,publication_date:pub,cpv_codes:cpv,deadlines,source_url:'https://ted.europa.eu/da/notice/-/detail/'+id,raw_notice:n,last_seen_at:start,review_status:'pending'});
 }
 if(rows.size>=total||!d.notices.length)break;
 }
 if(rows.size!==total||total===0)throw Error('Incomplete or empty result set');
 const data=[...rows.values()];
 const url=Deno.env.get('SUPABASE_URL')+'/rest/v1/kr_ted_notices?on_conflict=publication_number';
 // One atomic request; never publish staging records or send mail.
 const res=await fetch(url,{method:'POST',headers:{apikey:key,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal,missing=default'},body:JSON.stringify(data),signal:AbortSignal.timeout(30000)});
 if(!res.ok)throw Error('Database HTTP '+res.status);
 return out({ok:true,imported:data.length,withFutureDeadline:data.filter(n=>n.deadlines.some((x:string)=>Date.parse(x)>Date.now())).length,mode:'internal staging'});
 }catch(e){console.error('TED import failed',e instanceof Error?e.message:'Unknown error');return out({error:'Import failed; see function logs'},502);}
});