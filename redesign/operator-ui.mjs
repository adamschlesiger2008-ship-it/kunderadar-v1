import {createPilotClient,PilotError} from './pilot-client.mjs';
import {escapeHTML as e,fullNumber,safeWebsite,safeReviewLink} from './model.mjs';
import {freshBilling,billingView} from './billing-ui.mjs';
import {billingLabel} from './billing-model.mjs';
import {REVIEW_LABELS,CHANGE_REASONS,REVOKE_REASONS,reviewLabel,reasonLabel} from './operator-model.mjs';

// The existing verified in-memory client is transferred after ordinary login.
// Direct entry uses its own client. No password, token or user ID is passed via URL/storage.
export function mountOperator({main,client=createPilotClient(),user=null}){
 if(!main||main.id!=='operator-main')throw new Error('Missing operator portal.');
const fresh=()=>({user:null,rows:[],counts:null,billing:freshBilling(),filter:'all',search:'',busy:false,message:'',isError:false});
let state=fresh(),epoch=0;
function reset(message='',isError=false){epoch++;state=fresh();state.message=message;state.isError=isError}
function status(message='',error=false){state.message=message;state.isError=error;const el=document.getElementById('operator-status');if(el){el.textContent=message;el.classList.toggle('operator-error',error)}}
const outputStatus=()=>'<p role="status" aria-live="polite" id="operator-status" class="status '+(state.isError?'operator-error':'')+'">'+e(state.message)+'</p>';
const date=value=>{const time=Date.parse(value);return Number.isFinite(time)?new Intl.DateTimeFormat('da-DK',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Copenhagen'}).format(time):'Ikke angivet'};
const value=v=>e(v===null||v===undefined||v===''?'Ikke angivet':String(v));
const field=(label,v)=>'<div><dt>'+e(label)+'</dt><dd>'+value(v)+'</dd></div>';
const link=(v,verify)=>{const u=verify(v);return u?'<a href="'+e(u)+'" target="_blank" rel="noopener noreferrer">'+e(v)+'</a>':value(v)};
const linkField=(label,v,verify)=>'<div><dt>'+e(label)+'</dt><dd>'+link(v,verify)+'</dd></div>';
const reasonOptions=items=>'<option value="">Vælg konkret grund</option>'+items.map(x=>'<option value="'+e(x)+'">'+e(reasonLabel(x))+'</option>').join('');
const check=(name,label)=>'<label class="pilot-choice"><input type="checkbox" name="'+name+'" required><span>'+e(label)+'</span></label>';
function loginView(){
 return '<div class="content operator-content"><div class="section-heading"><h1>Pilotadministration</h1><p>Gennemgå virksomhedsprofiler og deres prøveadgang.</p></div>'+
 '<section class="card pilot-auth"><h2>Administratorlogin</h2><p>Kun en særskilt autoriseret operatørkonto har adgang. En normal virksomhedskonto kan ikke godkende profiler.</p>'+
 '<form class="job-form" id="operator-login"><label class="field"><span>E-mail</span><input name="email" type="email" required maxlength="254" autocomplete="email"></label><label class="field"><span>Adgangskode</span><input name="password" type="password" required maxlength="200" autocomplete="current-password"></label><button class="button full" type="submit">Log ind som administrator</button></form>'+outputStatus()+'</section>'+
 '<div class="notice">Kun særskilt autoriserede administratorer har adgang til økonomi og virksomhedsgodkendelser.</div></div>';
}
function actionForms(row){
 const attr=' data-id="'+e(row.id)+'" ';
 let html='';
 if(row.review_status==='pending'){
  html+='<form class="job-form operator-decision" data-action="approve"'+attr+'><h3>Godkend profil</h3><p>Godkendelse gør profilen synlig og starter eller genoptager CVR’ets eksisterende 14-dages prøveperiode.</p>'+
   check('cvr','Jeg har kontrolleret CVR og virksomhedsnavn.')+
   check('contact','Jeg har gennemgået kontaktoplysninger og bekræftet profilen.')+
   check('branch','Jeg har gennemgået branche og profilens indhold.')+
   check('confirm','Jeg godkender den viste profilversion til pilotkataloget.')+
   '<button class="button full" type="submit">Godkend virksomhed</button></form>';
 }
 if(['pending','trial_unavailable'].includes(row.review_status)){
  html+='<form class="job-form operator-decision" data-action="request_changes"'+attr+'><h3>Bed om ændringer</h3><label class="field"><span>Begrundelse</span><select name="reason" required>'+reasonOptions(CHANGE_REASONS)+'</select></label><p class="small">Begrundelsen vises på virksomhedens pilotkonto. Ingen e-mail sendes.</p><button class="button button-outline full" type="submit">Registrér ændringsønske</button></form>';
 }
 if(row.approved===true){
  html+='<form class="job-form operator-decision" data-action="revoke"'+attr+'><h3>Træk godkendelse tilbage</h3><label class="field"><span>Begrundelse</span><select name="reason" required>'+reasonOptions(REVOKE_REASONS)+'</select></label>'+
   check('confirm','Jeg bekræfter, at profilen skjules, og virksomhedens adgang til opgaver og henvendelser stoppes.')+
   '<button class="button danger full" type="submit">Træk godkendelse tilbage</button></form>';
 }
 if(row.review_status==='trial_unavailable')html+='<p class="notice">CVR har allerede brugt prøveadgangen, eller prøveperioden er udløbet. Ingen gratis periode forlænges her.</p>';
 if(['changes_requested','revoked'].includes(row.review_status))html+='<p class="notice">Profilen skal opdateres af virksomheden, før en ny gennemgang kan foretages.</p>';
 if(row.review_status==='withdrawn')html+='<p class="notice">Virksomheden har fjernet sit samtykke til offentlig profilvisning. Der kan ikke godkendes nu.</p>';
 return html;
}
function card(row){
 const reason=reasonLabel(row.reason_code);
 return '<details class="card operator-profile"><summary><div class="operator-summary"><div><h3>'+e(row.company_name)+'</h3><small>'+e(row.cvr)+' · '+e(row.industry)+' · '+e(row.city)+'</small></div><span class="pill operator-pill" data-review-status="'+e(row.review_status)+'">'+e(reviewLabel(row.review_status))+'</span></div></summary>'+
 '<div class="operator-detail"><dl class="operator-facts">'+field('Kompetencer',row.work_type)+field('By og postnummer',[row.postal_code,row.city].filter(Boolean).join(' '))+field('Region',row.region)+field('E-mail',row.contact_email)+field('Telefon',row.phone)+linkField('Hjemmeside',row.website,safeWebsite)+field('Vejledende timepris inkl. moms',Number.isInteger(row.hourly_price_dkk_incl_vat)?fullNumber(row.hourly_price_dkk_incl_vat)+' kr.':null)+field('Prisnote',row.price_note)+linkField('Trustpilot-link',row.review_profile_url,safeReviewLink)+field('Offentlig kontaktaccept',row.public_contact_consent===true?'Ja':'Nej')+field('Prøveadgang til',row.subscription_until?date(row.subscription_until):null)+field('Oprettet',date(row.created_at))+'</dl>'+
 '<h3>Profilbeskrivelse</h3><p class="pilot-description">'+value(row.description)+'</p>'+
 (reason?'<div class="notice"><strong>Seneste gennemgang</strong><p>'+e(reason)+' · '+e(date(row.reviewed_at))+'</p></div>':'')+actionForms(row)+'</div></details>';
}
function updateList(){
 const el=document.getElementById('operator-list'),count=document.getElementById('operator-list-status');if(!el||!count)return;
 if(!state.counts){el.innerHTML='<div class="card empty">Køen er ikke hentet. Prøv at opdatere.</div>';count.textContent='';return}
 const q=state.search.trim().toLocaleLowerCase('da-DK');
 const rows=state.rows.filter(r=>(state.filter==='all'||r.review_status===state.filter)&&(!q||[r.company_name,r.cvr,r.industry,r.city].some(x=>String(x??'').toLocaleLowerCase('da-DK').includes(q))));
 count.textContent=rows.length+' viste profiler'+(state.rows.length>=100?' · Højst 100 profiler i køen.':'');
 el.innerHTML=rows.length?rows.map(card).join(''):'<div class="card empty"><h3>Ingen profiler matcher</h3><p>Virksomhedsprofiler vises, når de er oprettet i piloten.</p></div>';
}
function dashboard(){
 const total=state.counts?Object.values(state.counts).reduce((a,b)=>a+b,0):null;
 const metric=(label,key)=>'<article class="card metric"><small>'+label+'</small><strong>'+ (state.counts?fullNumber(state.counts[key]):'—')+'</strong></article>';
 return '<div class="content operator-content"><div class="operator-heading"><div class="section-heading"><h1>Administratoroverblik</h1><p>Abonnementer, omsætning og godkendelser samlet ét sted.</p></div><div class="operator-session"><small>'+e(state.user.email)+'</small><button type="button" class="button button-outline" data-logout>Log ud</button></div></div>'+outputStatus()+billingView(state.billing)+'<h2>Godkendelseskø</h2>'+
 '<p>Gennemgå profilerne, før de får synlighed og prøveadgang.</p>'+
 '<div class="metrics pilot-metrics">'+metric('Afventer','pending')+metric('Aktiv prøveadgang','active')+metric('Ændringer ønsket','changes_requested')+'</div>'+
 '<div class="row"><small>'+(total===null?'Status ikke hentet':fullNumber(total)+' virksomhedsprofiler (egne profiler undtaget)')+'</small><button type="button" class="button button-outline" data-refresh>Opdater</button></div>'+
 '<div class="field-grid"><label class="field"><span>Status</span><select id="operator-filter"><option value="all">Alle statusser</option>'+Object.entries(REVIEW_LABELS).map(([k,v])=>'<option value="'+k+'" '+(state.filter===k?'selected':'')+'>'+e(v)+'</option>').join('')+'</select></label>'+
 '<label class="field"><span>Søg i køen</span><input id="operator-search" maxlength="160" placeholder="Virksomhedsnavn, CVR eller by" value="'+e(state.search)+'"></label></div>'+
 '<p class="status" id="operator-list-status"></p><div id="operator-list"></div>'+
 '</div>';
}
function render(){main.innerHTML=state.user?dashboard():loginView();if(state.user)updateList()}
async function refreshBilling(){
 const ticket=epoch,b=state.billing;
 b.settings=null;b.summary=null;b.plans=[];b.rows=[];b.history=[];b.error='';
 if(!await client.isOperator())throw new PilotError('Kontoen har ikke administratoradgang. Kontakt ejeren.','OPERATOR');
 try{
  b.settings=await client.billingSettings();
  if(!b.settings.test_enabled&&b.mode==='test'){b.mode='live';b.filter='all';b.plan='all';b.search='';b.offset=0;b.pending=null;b.historyMonth=null}
  const mode=b.mode;
  const [summary,plans,rows,history]=await Promise.all([client.billingSummary(mode),client.billingPlans(mode),client.billingRows(mode,{status:b.filter,plan:b.plan==='all'?null:b.plan,search:b.search,offset:b.offset}),client.billingHistory(mode)]);
  if(epoch!==ticket)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
  b.summary=summary;b.plans=plans;b.rows=rows;b.history=history;
  if(!history.some(m=>m.month_start===b.historyMonth))b.historyMonth=history[0]?.month_start??null;
  if(!rows.length&&b.offset>0){b.offset=0;b.rows=await client.billingRows(mode,{status:b.filter,plan:b.plan==='all'?null:b.plan,search:b.search,offset:0})}
 }catch(err){
  if(err.code==='AUTH'||epoch!==ticket)throw err;
  if(!await client.isOperator())throw new PilotError('Kontoen har ikke administratoradgang. Kontakt ejeren.','OPERATOR');
  // If the launch switch changed during a request, immediately discard test
  // content and re-load only live data. Otherwise never show stale money.
  if(b.mode==='test'){
   const settings=await client.billingSettings().catch(()=>null);
   if(settings&&!settings.test_enabled){b.mode='live';b.filter='all';b.plan='all';b.search='';b.offset=0;b.pending=null;b.historyMonth=null;return refreshBilling()}
  }
  b.summary=null;b.plans=[];b.rows=[];b.history=[];b.error='Betalingsoverblikket kunne ikke hentes. Opdatér siden for at prøve igen.';
 }
}
async function refresh(){
 const ticket=epoch;state.rows=[];state.counts=null;
 if(!await client.isOperator())throw new PilotError('Kontoen har ikke administratoradgang. Kontakt ejeren.','OPERATOR');
 const [rows,counts]=await Promise.all([client.operatorQueue(),client.operatorCounts()]);
 if(epoch!==ticket)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
 state.rows=rows;state.counts=counts;await refreshBilling();
}
async function run(action){
 if(state.busy)return;state.busy=true;const ticket=epoch;status('Arbejder…');
 const controls=[...main.querySelectorAll('button,input,select')];controls.forEach(c=>c.disabled=true);
 try{await action();if(ticket===epoch&&state.message==='Arbejder…')status('')}
 catch(err){
  if(ticket!==epoch)return;
  if(err.code==='OPERATOR'||err.code==='AUTH'){await client.signOut();reset(err.message,true);render();return}
  status(err?.name==='PilotError'?err.message:'Handlingen kunne ikke gennemføres. Opdatér køen, og prøv igen.',true);
 }
 finally{if(ticket===epoch){state.busy=false;render()}}
}
main.addEventListener('submit',ev=>{
 ev.preventDefault();const form=ev.target;if(!(form instanceof HTMLFormElement)||state.busy)return;
 const data=Object.fromEntries(new FormData(form));
 if(form.id==='operator-login'){
  form.elements.password.value='';
  void run(async()=>{
   try{state.user=await client.signIn(data.email,data.password);await refresh();status('Administratoradgang bekræftet.')}
   catch(err){await client.signOut();reset(err?.name==='PilotError'?err.message:'Login kunne ikke gennemføres.',true);render()}
  });
  return;
 }
 if(!state.user)return;
 if(form.id==='billing-filter'){
  const b=state.billing;b.filter=data.status;b.plan=data.plan;b.search=data.search;b.offset=0;
  void run(async()=>{await refreshBilling();status('Abonnementsoversigten er opdateret.')});return;
 }
 if(form.dataset.billingAction){
  const b=state.billing;if(b.mode!=='test'||!b.settings?.test_enabled||data.confirm!=='on')return;
  const row=b.rows.find(r=>r.listing_id===form.dataset.listing&&r.identity_version===form.dataset.identity);if(!row)return;
  const action=form.dataset.billingAction==='start'?'start':data.event,plan=action==='start'?data.plan:null;
  const fingerprint=JSON.stringify([row.listing_id,row.identity_version,action,plan]);
  if(b.pending?.fingerprint!==fingerprint)b.pending={fingerprint,id:crypto.randomUUID()};
  void run(async()=>{
   try{const result=await client.billingTestAction(row,action,plan,b.pending.id);b.pending=null;await refreshBilling();status('Simulering registreret: '+billingLabel(result)+'. Ingen rigtige penge.')}
   catch(err){
    if(['AUTH','VALIDATION'].includes(err.code))throw err;
    await refreshBilling();
    status(b.mode==='live'?'Kundepiloten er aktiv. Testbetalinger er låst.':'Simuleringen kunne ikke bekræftes. Kontrollér status; samme handling kan forsøges igen uden dublet.',true);
   }
  });return;
 }
 if(!form.dataset.action)return;
 const row=state.rows.find(r=>r.id===form.dataset.id);if(!row)return;
 const action=form.dataset.action,reason=action==='approve'?'verified':data.reason;
 const checked=action==='approve'?[data.cvr,data.contact,data.branch,data.confirm].every(v=>v==='on'):data.confirm==='on';
 void run(async()=>{
  try{
   const result=await client.decideReview(row,action,reason,checked);
   await refresh();
   status('Beslutning registreret: '+reviewLabel(result)+'.');
  }catch(err){
   if(['OPERATOR','AUTH','VALIDATION'].includes(err.code))throw err;
   try{await refresh()}catch(refreshError){throw refreshError}
   status('Beslutningen kunne ikke bekræftes. Køen er opdateret; kontrollér status før et nyt forsøg.',true);
  }
 });
});
main.addEventListener('input',ev=>{if(ev.target.id==='operator-search'){state.search=ev.target.value;updateList()}});
main.addEventListener('change',ev=>{
 if(ev.target.id==='operator-filter'){state.filter=ev.target.value;updateList()}
 if(ev.target.id==='billing-history-month'&&!state.busy&&state.billing.history.some(m=>m.month_start===ev.target.value)){
  state.billing.historyMonth=ev.target.value;void run(async()=>{await refreshBilling();status('Månedshistorikken er opdateret.')});
 }
});
main.addEventListener('click',ev=>{
 const btn=ev.target.closest('button');if(!btn||state.busy)return;
 if(btn.dataset.billingMode){
  const b=state.billing;if(btn.dataset.billingMode===b.mode||!['live','test'].includes(btn.dataset.billingMode))return;
  if(btn.dataset.billingMode==='test'&&!b.settings?.test_enabled)return;
  b.mode=btn.dataset.billingMode;b.filter='all';b.plan='all';b.search='';b.offset=0;b.historyMonth=null;
  void run(async()=>{await refreshBilling();status('Betalingsoverblikket er opdateret.')});return;
 }
 if('billingPrev' in btn.dataset||'billingNext' in btn.dataset){
  const b=state.billing;b.offset=Math.max(0,b.offset+('billingPrev' in btn.dataset?-100:100));
  void run(async()=>{await refreshBilling();status('Abonnementsoversigten er opdateret.')});return;
 }
 if('refresh' in btn.dataset){void run(async()=>{await refresh();status('Køen er opdateret.')});return}
 if('logout' in btn.dataset){void run(async()=>{const ok=await client.signOut();reset(ok?'Du er logget ud.':'Du er logget ud på siden; serverens logout kunne ikke bekræftes.');render()});return}
});
document.querySelector('.skip')?.addEventListener('click',ev=>{ev.preventDefault();main.focus();main.scrollIntoView()});
window.addEventListener('pagehide',()=>{client.clear();reset();render()});
window.addEventListener('pageshow',ev=>{if(ev.persisted){client.clear();reset();render()}});
if(user){
 // Render no authenticated data before server authorization succeeds.
 main.innerHTML='<div class="content operator-content"><p role="status" id="operator-status" class="status">Kontrollerer administratoradgang…</p></div>';
 return run(async()=>{
  try{state.user=user;await refresh();status('Administratoradgang bekræftet.')}
  catch(err){await client.signOut();reset(err?.name==='PilotError'?err.message:'Login kunne ikke gennemføres.',true);render()}
 });
}
render();
}

// Move within the same document, replacing its customer-facing shell. The
// verified Auth session remains in memory and is checked by every privileged RPC.
export function enterOperator({client,user}){
 const shell=document.querySelector('.shell'),oldMain=document.getElementById('pilot-main'),skip=document.querySelector('.skip');
 if(!shell||!oldMain||!skip)throw new Error('Pilot portal unavailable.');
 const header=document.createElement('header');header.className='topbar operator-topbar';
 header.innerHTML='<div class="topbar-main"><span class="brand"><span class="brand-icon" aria-hidden="true">◎</span><span>KundeRadar</span></span><span class="operator-brand-label">Administration</span></div>';
 const strip=document.createElement('div');strip.className='preview-strip';strip.setAttribute('role','note');strip.textContent='Isoleret pilot · Kun godkendte administratorer · Ingen betalinger';
 const main=document.createElement('main');main.id='operator-main';main.tabIndex=-1;
 const footer=document.createElement('footer');footer.className='footer';footer.innerHTML='<span class="brand footer-brand">KundeRadar</span><small>Testmiljø · Administration</small>';
 // A new main and skip link detach the ordinary portal's event listeners.
 const newSkip=skip.cloneNode(false);newSkip.href='#operator-main';newSkip.textContent='Gå til indhold';skip.replaceWith(newSkip);
 shell.replaceChildren(header,strip,main,footer);
 document.title='Pilotadministration | KundeRadar';
 history.replaceState(null,'','./operator.html');
 window.scrollTo(0,0);
 return mountOperator({main,client,user});
}
const direct=document.getElementById('operator-main');
if(direct)mountOperator({main:direct});
