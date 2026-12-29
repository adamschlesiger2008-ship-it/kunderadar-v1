// Offline, read-only review of the existing public TED snapshot. This does not
// import to Supabase, publish a notice, send messages, or infer a deadline time.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const txt=v=>typeof v==='string'?v.normalize('NFC').trim():'';
const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
function validDate(s){if(!dayPattern.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s}
export function localDate(now=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Copenhagen',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}
const suggestions=Object.freeze({
 'Anlæg og vejarbejde':['Entreprenør'],
 'Byggeri og anlæg':['Entreprenør'],
 'Byggeri og renovering':['Tømrer','Maler','Murer','Gulvlægger','Tagdækker','Entreprenør'],
 'Elinstallation':['Elektriker'],
 'Anlægsgartner og grøn pleje':['Gartner'],
 'Transport og logistik':['Transport','Flytning'],
 'Software og webudvikling':['IT og teknik'],
 'Vinduespolering':['Rengøring'],
 'VVS og ventilation':['VVS'],
 'Rengøring':['Rengøring'],
 'Ejendomsservice':['Ejendomsservice'],
 'Transport':['Transport'],
 'IT':['IT og teknik'],
 'VVS':['VVS'],
 'Elektriker':['Elektriker'],
 'Maler':['Maler'],
 'Tømrer':['Tømrer'],
 'Gartner':['Gartner'],
 'Mekaniker':['Mekaniker']
});
function candidate(row,today){
 if(!row||row.sourceName!=='TED'||row.isDemo!==false)return {reason:'not_real_ted'};
 const reference=txt(row.id).match(/^ted-(\d{5,8}-\d{4})$/);
 let link;try{link=new URL(row.sourceUrl)}catch{return {reason:'invalid_source_url'}};
 if(!reference||link.protocol!=='https:'||link.hostname!=='ted.europa.eu'||link.port||link.username||link.password||link.search||link.hash||
   !new RegExp('^/[a-z]{2}/notice/-/detail/'+reference[1]+'$').test(link.pathname))return {reason:'source_reference_mismatch'};
 const due=txt(row.deadline);if(!validDate(due))return {reason:'invalid_deadline_date'};
 // Date-only deadline has no reliable deadline time. Same-day items require
 // immediate review, and all records remain unapproved.
 if(due<today)return {reason:'past_deadline_date'};
 const title=txt(row.title),description=txt(row.description),authority=txt(row.issuer),geography=txt(row.region)||txt(row.city),category=txt(row.category);
 if(title.length<2||title.length>300||description.length>3000||authority.length<2||authority.length>200||geography.length<2||geography.length>160)return {reason:'missing_or_oversized_review_fields'};
 return {record:{source_reference:reference[1],title,description,authority,geography,source_url:link.href,
  original_category:category,deadline_date:due,deadline_precision:'date_only',
  deadline_verified:false,suggested_branches:suggestions[category]||[],review_status:'pending',
  review_flags:['verify_official_deadline_time','verify_branch','verify_notice_status',...(due===today?['same_day_deadline']:[])]}};
}
export function prepareTenderReview(rows,{today=localDate()}={}){
 if(!Array.isArray(rows)||!validDate(today))throw new Error('Ugyldig TED-kilde eller dato.');
 const rejected={},groups=new Map();
 const reject=(r,n=1)=>rejected[r]=(rejected[r]||0)+n;
 for(const row of rows){const result=candidate(row,today);if(result.reason){reject(result.reason);continue}const c=result.record,a=groups.get(c.source_reference)||[];a.push(c);groups.set(c.source_reference,a)}
 const records=[];
 for(const a of groups.values()){
  const first=a[0];if(a.some(x=>JSON.stringify(x)!==JSON.stringify(first))){reject('conflicting_duplicate',a.length);continue}
  records.push(first);if(a.length>1)reject('identical_duplicate',a.length-1)
 }
 records.sort((a,b)=>a.deadline_date.localeCompare(b.deadline_date)||a.source_reference.localeCompare(b.source_reference));
 return {generated_for_date:today,total_input:rows.length,pending_review:records.length,
  same_day:records.filter(r=>r.deadline_date===today).length,
  no_branch_suggestion:records.filter(r=>r.suggested_branches.length===0).length,
  rejected,records};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
 const args=process.argv.slice(2);let input=resolve(root,'data/opportunities.json'),output=null;
 for(let i=0;i<args.length;i++){if(args[i]==='--input'&&args[i+1])input=resolve(args[++i]);else if(args[i]==='--output'&&args[i+1])output=resolve(args[++i]);else throw new Error('Brug --input <fil> og valgfrit --output <fil>.')}
 const rows=JSON.parse(await readFile(input,'utf8'));const result=prepareTenderReview(rows);const {records,...summary}=result;
 console.log(JSON.stringify(summary,null,2));
 if(output){await writeFile(output,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});console.log('Pending review file written; no database writes.')}
}
