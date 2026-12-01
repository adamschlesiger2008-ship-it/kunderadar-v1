// Diagnostic only. No database writes, customer data or email.
const endpoint = 'https://api.ted.europa.eu/v3/notices/search';
const body = {query:'place-of-performance = DNK AND form-type = competition AND publication-date >= '+new Date(Date.now()-30*86400000).toISOString().slice(0,10).replaceAll('-',''),fields:['publication-number','notice-title','buyer-name','form-type','publication-date','deadline-receipt-tender-date','classification-cpv'],page:1,limit:5,scope:'ACTIVE',paginationMode:'PAGE_NUMBER'};
try {
 const response = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 if (!response.ok) throw new Error('TED HTTP '+response.status+' '+(await response.text()).slice(0,1000));
 const result = await response.json();
 if (!Array.isArray(result.notices)) throw new Error('Unexpected TED response schema: '+Object.keys(result).join(','));
 console.log(JSON.stringify({total:result.totalNoticeCount??null,returned:result.notices.length,sample:result.notices.map(n=>({'publication-number':n['publication-number'],'notice-title':n['notice-title']?.dan??n['notice-title']?.eng??null,'form-type':n['form-type'],'publication-date':n['publication-date'],'deadline':n['deadline-receipt-tender-date'],'cpv':n['classification-cpv']}))},null,2));
 if (!result.notices.length) throw new Error('No matches; verify query and scope before ingestion');
} catch(error){console.error(error.message);process.exitCode=1;}
