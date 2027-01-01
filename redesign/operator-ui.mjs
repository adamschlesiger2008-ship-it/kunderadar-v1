import {operatorFeedbackView} from './feedback-ui.mjs';
import {FEEDBACK_STATUSES} from './feedback-model.mjs';
import {createPilotClient,PilotError} from './pilot-client.mjs';
import {escapeHTML as e,fullNumber,safeWebsite,safeReviewLink} from './model.mjs';
import {freshBilling,billingView} from './billing-ui.mjs';
import {billingLabel} from './billing-model.mjs';
import {INVITE_STATUS,INVITE_TYPES,generateInviteCode,hashInviteCode,normalizeInviteDraft} from './invite-model.mjs';
import {REVIEW_LABELS,CHANGE_REASONS,REVOKE_REASONS,reviewLabel,reasonLabel} from './operator-model.mjs';

// The existing verified in-memory client is transferred after ordinary login.
// Direct entry uses its own client. No password, token or user ID is passed via URL/storage.
export function mountOperator({main,client=createPilotClient(),user=null}){
 if(!main||main.id!=='operator-main')throw new Error('Missing operator portal.');
const fresh=()=>({user:null,security:null,mfa:null,ready:false,rows:[],counts:null,activity:null,feedback:null,feedbackOpen:false,feedbackFilter:'all',billing:freshBilling(),invites:null,inviteOpen:false,inviteDraft:{},invitePending:null,inviteIssued:null,inviteRevoke:null,filter:'all',search:'',busy:false,message:'',isError:false});
const IDLE_MS=15*60*1000;
let state=fresh(),epoch=0,lastActivity=Date.now();
function reset(message='',isError=false){epoch++;state=fresh();state.message=message;state.isError=isError}
function lockSession(message='Du er automatisk logget ud efter 15 minutters inaktivitet.',error=true){
 if(!state.user)return;const close=client.signOut();reset(message,error);render();const ticket=epoch;void close.then(ok=>{if(!ok&&ticket===epoch&&!state.user)status('Du er logget ud på denne side. Serverens logout kunne ikke bekræftes.',true)}).catch(()=>{});
}
function sessionOpen(){
 if(!state.user)return true;
 const expiry=client.sessionExpiresAt();
 if(!expiry||Date.now()>=expiry){lockSession('Din session er udløbet. Log ind igen.');return false}
 if(Date.now()-lastActivity>=IDLE_MS){lockSession();return false}
 return true;
}
function touchSession(){if(state.user&&sessionOpen())lastActivity=Date.now()}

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
function mfaView(){
 const m=state.mfa,setup=m.phase==='setup',recovery=m.phase==='recovery';
 const title=setup?'Opsæt totrinsbekræftelse':recovery?'Administratoradgang er låst':'Bekræft dit login med to trin';
 const logout='<button type="button" class="button button-outline" data-logout>Log ud</button>';
 const input='<label class="field"><span>6-cifret kode fra din authenticator</span><input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>';
 if(recovery)return '<div class="content operator-content"><section class="card pilot-auth"><h1>'+title+'</h1><p>Den krævede authenticator kan ikke bekræftes. Kontakt projektets ejer for sikker gendannelse. Der vises ingen virksomheds- eller betalingsdata.</p>'+outputStatus()+logout+'</section></div>';
 const select=setup?'':'<label class="field"><span>Authenticator</span><select name="factor" required>'+m.factors.map(f=>'<option value="'+e(f.id)+'">'+e(f.name)+'</option>').join('')+'</select></label>';
 const setupText=setup?'<p>Åbn en authenticator-app, tilføj en konto med opsætningsnøgle, og vælg tidsbaseret engangskode. Navngiv den KundeRadar.</p><details class="mfa-key"><summary>Vis den private opsætningsnøgle</summary><code>'+e(m.secret)+'</code><small>Hold nøglen privat. Del den ikke i chat eller med andre.</small></details>':'<p>Åbn din authenticator-app og indtast koden for KundeRadar. Administrationen bliver først synlig efter bekræftelsen.</p>';
 return '<div class="content operator-content"><section class="card pilot-auth mfa-panel"><h1>'+title+'</h1>'+setupText+'<form class="job-form" id="operator-mfa">'+select+input+'<button type="submit" class="button full">'+(setup?'Bekræft og slå til':'Bekræft login')+'</button></form>'+outputStatus()+'<div class="row">'+(setup?'<button type="button" class="button button-outline" data-mfa-cancel>Afbryd opsætning</button>':'')+logout+'</div></section></div>';
}
function securityCard(){
 const s=state.security;
 if(!s)return '';
 const protectedNow=s.verified_totp&&s.aal2&&s.mfa_required;
 return '<section class="card operator-security"><div><h3>Kontosikkerhed</h3><p>'+(protectedNow?'Totrinsbekræftelse er aktiv.':'Beskyt din administratorkonto med en authenticator-app.')+'</p><small>Automatisk log ud efter 15 minutters inaktivitet.</small></div>'+(protectedNow?'<span class="pill">Totrinslogin aktiv</span>':'<button type="button" class="button button-outline" data-mfa-start>Opsæt totrinsbekræftelse</button>')+'</section>';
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
function invitationPanel(){
 const rows=state.invites;
 const counts=state.activity?{pending:state.activity.open_invites,accepted:state.activity.activated_invites}:null;
 const d=state.inviteDraft,issued=state.inviteIssued;
 const heading='<div class="row"><div><h2>Invitationer til piloten</h2><p>'+ (counts?fullNumber(counts.pending)+' afventer · '+fullNumber(counts.accepted)+' aktiveret':'Samlet invitationsstatus er ikke hentet')+'</p></div><button type="button" class="button button-outline" data-invite-toggle aria-expanded="'+state.inviteOpen+'">'+(state.inviteOpen?'Skjul invitationer':'Administrér invitationer')+'</button></div>';
 if(!state.inviteOpen)return '<section class="card operator-invites" id="operator-invitations" tabindex="-1">'+heading+'</section>';
 const reveal=issued?'<div class="notice invite-secret"><h3>Engangskode til '+e(issued.recipientName)+'</h3><p>Send kun koden til <strong>'+e(issued.email)+'</strong>. Kontotype: '+e(INVITE_TYPES[issued.accountType])+'. Den vises kun i denne session og kan ikke hentes igen.</p><label class="field"><span>Privat invitationskode</span><input id="issued-invite-code" value="'+e(issued.code)+'" readonly autocomplete="off" spellcheck="false"></label><div class="row"><button type="button" class="button" data-invite-copy>Kopiér kode</button><button type="button" class="button button-outline" data-invite-copy-text>Kopiér invitationstekst</button><button type="button" class="button button-outline" data-invite-dismiss>Skjul koden</button></div><small>Del portaladressen separat: <span class="invite-share-url">'+e(location.origin+location.pathname.replace(/operator\.html$/,'pilot.html'))+'</span></small></div>':'';
 const form=!issued&&rows?'<form class="job-form invite-create" id="operator-invite-create"><h3>Opret invitation</h3><div class="field-grid"><label class="field"><span>Kontotype</span><select name="account_type" required><option value="">Vælg kontotype</option>'+Object.entries(INVITE_TYPES).map(([v,n])=>'<option value="'+v+'" '+(d.accountType===v?'selected':'')+'>'+e(n)+'</option>').join('')+'</select></label><label class="field"><span>Navn eller virksomhedsnavn</span><input name="recipient_name" required minlength="2" maxlength="160" value="'+e(d.recipientName||'')+'"></label><label class="field"><span>Inviteret e-mail</span><input type="email" name="email" required maxlength="254" value="'+e(d.email||'')+'"></label></div><label class="pilot-choice"><input type="checkbox" name="confirmed" required '+(d.deliveryConfirmed?'checked':'')+'><span>Jeg deler kun koden privat med den præcise e-mailadresse ovenfor. E-mailen og den valgte kontotype bestemmer, hvem der kan oprette kontoen.</span></label><small>Engangskoden udløber efter 7 dage. Der sendes ingen automatisk mail. Højst 20 åbne invitationer samlet for begge kontotyper.</small><button type="submit" class="button">Opret engangsinvitation</button></form>':'';
 const table=rows?rows.length?'<div class="invite-list">'+rows.map(r=>{
  const revocable=['pending','in_progress'].includes(r.invite_status);
  return '<article class="invite-row"><div><strong>'+e(r.recipient_name)+'</strong><small>'+e(INVITE_TYPES[r.account_type])+' · '+e(r.email)+'</small><small>'+ (r.invite_status==='accepted'?'Aktiveret '+e(date(r.redeemed_at)):'Udløber '+e(date(r.expires_at)))+'</small></div><span class="pill invite-pill" data-invite-status="'+e(r.invite_status)+'">'+e(INVITE_STATUS[r.invite_status])+'</span>'+
   (revocable?(state.inviteRevoke===r.id?'<div class="invite-confirm"><small>Spær koden? En allerede aktiveret konto påvirkes ikke.</small><button class="button button-outline" type="button" data-invite-revoke-cancel>Fortryd</button><button class="button danger" type="button" data-invite-revoke-confirm="'+e(r.id)+'">Bekræft tilbagekaldelse</button></div>':'<button class="button button-outline" type="button" data-invite-revoke="'+e(r.id)+'">Tilbagekald</button>'):'')+'</article>';
 }).join('')+'</div>':'<p>Ingen invitationer oprettet endnu.</p>':'<div class="notice">Invitationslisten kunne ikke hentes. Opdatér før du opretter nye invitationer.</div>';
 return '<section class="card operator-invites" id="operator-invitations" tabindex="-1">'+heading+reveal+form+'<div class="row"><h3>Seneste invitationer</h3><button type="button" class="button button-outline" data-invite-refresh>Opdater invitationer</button></div>'+table+'</section>';
}
function activityPanel(){
 const a=state.activity;
 const title='<div class="section-heading"><h2>Aktivitet i piloten</h2><p>Se om kunderne finder virksomheder og får prisforslag. Kun antal – ingen private samtaler eller kontaktoplysninger.</p></div>';
 if(!a)return '<section class="operator-activity" id="operator-activity" tabindex="-1">'+title+'<p class="notice">Driftstal kunne ikke hentes. Opdater overblikket for at prøve igen.</p></section>';
 const stat=(label,key,note='')=>'<article class="card metric"><small>'+e(label)+'</small><strong>'+fullNumber(a[key])+'</strong>'+(note?'<small>'+e(note)+'</small>':'')+'</article>';
 const needs=(total,missing)=>total===0?'Ingen åbne':missing===0?'Alle har prisforslag':fullNumber(missing)+' uden prisforslag';
 return '<section class="operator-activity" id="operator-activity" tabindex="-1">'+title+
 '<div class="metrics activity-metrics">'+stat('Privatkundeprofiler','private_customers')+stat('Synlige virksomheder','visible_companies')+
 stat('Åbne kundeopgaver','open_jobs',needs(a.open_jobs,a.jobs_without_quotes))+
 stat('Åbne direkte henvendelser','open_inquiries',needs(a.open_inquiries,a.inquiries_without_quotes))+
 stat('Aktuelle prisforslag','visible_quotes')+stat('Aktive samtaler','visible_threads')+'</div>'+
 '<small>Øjebliksbillede '+e(date(a.snapshot_at))+' · Direkte henvendelser tælles kun til aktive virksomheder; lukkede opgaver og skjulte tilbud tælles ikke. Antal er ikke indtægt.</small></section>';
}
function dashboard(){
 const total=state.counts?Object.values(state.counts).reduce((a,b)=>a+b,0):null;
 const metric=(label,key)=>'<article class="card metric"><small>'+label+'</small><strong>'+ (state.counts?fullNumber(state.counts[key]):'—')+'</strong></article>';
 return '<div class="content operator-content"><div class="operator-heading"><div class="section-heading"><h1>Administratoroverblik</h1><p>Abonnementer, omsætning og godkendelser samlet ét sted.</p></div><div class="operator-session"><small>'+e(state.user.email)+'</small><button type="button" class="button button-outline" data-logout>Log ud</button></div></div>'+outputStatus()+'<nav class="operator-jump" aria-label="Administrationens afsnit"><button type="button" class="button button-outline" data-jump="operator-billing">Økonomi</button><button type="button" class="button button-outline" data-jump="operator-activity">Aktivitet</button><button type="button" class="button button-outline" data-jump="operator-reviews">Godkendelser</button><button type="button" class="button button-outline" data-jump="operator-invitations">Invitationer</button><button type="button" class="button button-outline" data-jump="operator-feedback">Feedback</button><button type="button" class="button" data-refresh>Opdater</button></nav>'+securityCard()+invitationPanel()+'<section id="operator-billing" tabindex="-1">'+billingView(state.billing)+'</section>'+activityPanel()+operatorFeedbackView({rows:state.feedback,open:state.feedbackOpen,filter:state.feedbackFilter})+'<h2 id="operator-reviews" tabindex="-1">Godkendelseskø</h2>'+
 '<p>Gennemgå profilerne, før de får synlighed og prøveadgang.</p>'+
 '<div class="metrics pilot-metrics">'+metric('Afventer','pending')+metric('Aktiv prøveadgang','active')+metric('Ændringer ønsket','changes_requested')+'</div>'+
 '<div class="row"><small>'+(total===null?'Status ikke hentet':fullNumber(total)+' virksomhedsprofiler (egne profiler undtaget)')+'</small></div>'+
 '<div class="field-grid"><label class="field"><span>Status</span><select id="operator-filter"><option value="all">Alle statusser</option>'+Object.entries(REVIEW_LABELS).map(([k,v])=>'<option value="'+k+'" '+(state.filter===k?'selected':'')+'>'+e(v)+'</option>').join('')+'</select></label>'+
 '<label class="field"><span>Søg i køen</span><input id="operator-search" maxlength="160" placeholder="Virksomhedsnavn, CVR eller by" value="'+e(state.search)+'"></label></div>'+
 '<p class="status" id="operator-list-status"></p><div id="operator-list"></div>'+
 '</div>';
}
function render(){
 main.innerHTML=!state.user?loginView():state.mfa?mfaView():state.ready?dashboard():'<div class="content operator-content"><p role="status" id="operator-status" class="status">Kontrollerer administratoradgang…</p></div>';
 if(state.user&&state.ready&&!state.mfa)updateList();
}
async function startAuthorized(){
 state.ready=false;state.rows=[];state.counts=null;state.activity=null;state.feedback=null;state.feedbackOpen=false;state.billing=freshBilling();state.mfa=null;lastActivity=Date.now();
 const security=await client.operatorSecurity();
 if(!security?.enabled)throw new PilotError('Kontoen har ikke administratoradgang. Kontakt ejeren.','OPERATOR');
 state.security=security;
 if(!security.access_allowed){
  const factors=security.verified_totp?(await client.listTotpFactors()).filter(f=>f.status==='verified'):[];
  state.mfa=factors.length?{phase:'challenge',factors}:{phase:'recovery'};
  status('');return;
 }
 // An already verified factor must be latched before data is displayed.
 if(security.verified_totp&&security.aal2&&!security.mfa_required){await client.requireOperatorMfa();state.security=await client.operatorSecurity();if(!state.security?.mfa_required||!state.security.access_allowed)throw new PilotError('Totrinsbeskyttelse kunne ikke bekræftes.','AUTH')}
 await refresh();state.ready=true;status('Administratoradgang bekræftet.');
}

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
async function refreshInvites(){
 const ticket=epoch;state.invites=null;
 try{
  const rows=await client.operatorInvites();
  if(epoch!==ticket)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
  state.invites=rows;if(state.inviteIssued&&rows.some(r=>r.id===state.inviteIssued.id&&['accepted','revoked','expired'].includes(r.invite_status)))state.inviteIssued=null;return true;
 }catch(err){
  if(err.code==='AUTH'||epoch!==ticket)throw err;
  if(!await client.isOperator())throw new PilotError('Kontoen har ikke administratoradgang. Kontakt ejeren.','OPERATOR');
  return false;
 }
}
async function refreshActivity(){
 const ticket=epoch;state.activity=null;
 try{
  const snapshot=await client.operatorActivity();
  if(epoch!==ticket)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
  state.activity=snapshot;
 }catch(err){
  if(err.code==='AUTH'||epoch!==ticket)throw err;
  if(!await client.isOperator())throw new PilotError('Kontoen har ikke administratoradgang. Kontakt ejeren.','OPERATOR');
 }
}
async function refreshFeedback(){
 const ticket=epoch;state.feedback=null;
 try{const rows=await client.operatorFeedback(state.feedbackFilter);if(epoch!==ticket)throw new PilotError('Sessionen er ændret.','AUTH');state.feedback=rows;return true}
 catch(err){if(err.code==='AUTH'||epoch!==ticket)throw err;if(!await client.isOperator())throw new PilotError('Kontoen har ikke administratoradgang.','OPERATOR');return false}
}
async function refresh(){
 const ticket=epoch;state.rows=[];state.counts=null;
 if(!await client.isOperator())throw new PilotError('Kontoen har ikke administratoradgang. Kontakt ejeren.','OPERATOR');
 const [rows,counts]=await Promise.all([client.operatorQueue(),client.operatorCounts()]);
 if(epoch!==ticket)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
 state.rows=rows;state.counts=counts;await Promise.all([refreshBilling(),refreshInvites(),refreshActivity(),...(state.feedbackOpen?[refreshFeedback()]:[])]);
}
async function run(action){
 if(state.busy||!sessionOpen())return;state.busy=true;const ticket=epoch;status('Arbejder…');
 const controls=[...main.querySelectorAll('button,input,select')];controls.forEach(c=>c.disabled=true);
 try{await action();if(ticket===epoch&&state.message==='Arbejder…')status('')}
 catch(err){
  if(ticket!==epoch)return;
  if(err.code==='OPERATOR'||err.code==='AUTH'){const close=client.signOut();reset(err.message,true);render();void close.catch(()=>{});return}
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
   try{state.user=await client.signIn(data.email,data.password);await startAuthorized()}
   catch(err){await client.signOut();reset(err?.name==='PilotError'?err.message:'Login kunne ikke gennemføres.',true);render()}
  });
  return;
 }
 if(!state.user)return;
 if(form.id==='operator-mfa'&&state.mfa&&state.mfa.phase!=='recovery'){
  const m=state.mfa,id=m.phase==='setup'?m.id:data.factor;
  if(m.phase==='challenge'&&!m.factors.some(f=>f.id===id))return;
  form.elements.code.value='';
  void run(async()=>{
   await client.verifyTotp(id,String(data.code||'').trim());
   // Do not retain or render the TOTP secret after successful Auth verification.
   state.mfa=null;state.ready=false;render();
   try{
    const sec=await client.operatorSecurity();
    if(!sec?.enabled||!sec.verified_totp||!sec.aal2||!sec.access_allowed)throw new PilotError('Totrinslogin kunne ikke bekræftes.','AUTH');
    await client.requireOperatorMfa();await startAuthorized();status('Totrinsbekræftelse er aktiv.');
   }catch{throw new PilotError('Totrinsbekræftelsen skal færdiggøres. Log ind igen.','AUTH')}
  });return;
 }
 if(!state.ready||state.mfa)return;
 if(form.dataset.feedbackId&&state.feedbackOpen){
  const row=state.feedback?.find(r=>r.id===form.dataset.feedbackId);
  if(!row||!Object.hasOwn(FEEDBACK_STATUSES,data.status))return;
  void run(async()=>{try{await client.setFeedbackStatus(row,data.status)}catch(err){if(err.code==='AUTH')throw err;await refreshFeedback();status('Statusen kunne ikke bekræftes. Kontrollér den opdaterede liste.',true);return}
   const ok=await refreshFeedback();status(ok?'Feedbackstatus er gemt.':'Status er gemt, men listen kunne ikke hentes.',!ok)});return;
 }
 if(form.id==='operator-invite-create'){
  if(!state.invites||state.inviteIssued)return;
  state.inviteDraft={recipientName:String(data.recipient_name||''),accountType:String(data.account_type||''),email:String(data.email||''),deliveryConfirmed:data.confirmed==='on'};
  void run(async()=>{
   let clean;try{clean=normalizeInviteDraft(state.inviteDraft)}catch(err){throw new PilotError(err.message,'VALIDATION')}
   const ticket=epoch,fingerprint=JSON.stringify(clean);
   if(state.invitePending?.fingerprint!==fingerprint){
    const code=generateInviteCode(),hash=await hashInviteCode(code);
    if(ticket!==epoch||!state.user||!sessionOpen())throw new PilotError('Sessionen er udløbet.','AUTH');
    state.invitePending={...clean,code,hash,id:crypto.randomUUID(),fingerprint};
   }
   const pending=state.invitePending;
   try{await client.createOperatorInvite(pending)}catch(err){
    if(ticket!==epoch||['AUTH','VALIDATION'].includes(err.code))throw err;
    await refreshInvites();await refreshActivity();status('Invitationen kunne ikke bekræftes. Kontrollér listen, eller forsøg igen med samme oplysninger.',true);return;
   }
   if(ticket!==epoch||!state.user)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
   state.inviteIssued={id:pending.id,recipientName:pending.recipientName,accountType:pending.accountType,email:pending.email,code:pending.code};
   state.invitePending=null;state.inviteDraft={};
   const ok=await refreshInvites();await refreshActivity();status(ok?'Invitationen er oprettet. Ingen e-mail er sendt.':'Invitationen er oprettet, men listen kunne ikke hentes. Kopiér koden nu.',!ok);
  });return;
 }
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
 if(ev.target.id==='feedback-filter'&&state.ready&&state.feedbackOpen&&!state.busy){const filter=ev.target.value;if(filter==='all'||Object.hasOwn(FEEDBACK_STATUSES,filter)){state.feedbackFilter=filter;void run(async()=>{await refreshFeedback()})}return}
 if(ev.target.id==='operator-filter'){state.filter=ev.target.value;updateList()}
 if(ev.target.id==='billing-history-month'&&!state.busy&&state.billing.history.some(m=>m.month_start===ev.target.value)){
  state.billing.historyMonth=ev.target.value;void run(async()=>{await refreshBilling();status('Månedshistorikken er opdateret.')});
 }
});
main.addEventListener('click',ev=>{
 const btn=ev.target.closest('button');if(!btn||state.busy)return;
 if('logout' in btn.dataset){lockSession('Du er logget ud.',false);return}
 if('mfaStart' in btn.dataset&&state.ready&&!state.mfa){
  void run(async()=>{
   const sec=await client.operatorSecurity();if(!sec?.enabled||!sec.access_allowed)throw new PilotError('Administratoradgang skal bekræftes igen.','AUTH');
   if(sec.verified_totp){await startAuthorized();return}
   const m=await client.enrollTotp();state.ready=false;state.rows=[];state.counts=null;state.activity=null;state.feedback=null;state.feedbackOpen=false;state.billing=freshBilling();state.mfa={phase:'setup',id:m.id,secret:m.secret};status('');
  });return;
 }
 if('mfaCancel' in btn.dataset&&state.mfa?.phase==='setup'){
  void run(async()=>{await client.cancelTotpEnrollment(state.mfa.id);state.mfa=null;await startAuthorized();status('Opsætning afbrudt.');});return;
 }
 if(!state.ready||state.mfa)return;
 if(btn.dataset.jump&&['operator-billing','operator-activity','operator-reviews','operator-invitations','operator-feedback'].includes(btn.dataset.jump)){
  const section=document.getElementById(btn.dataset.jump);if(section){section.focus({preventScroll:true});section.scrollIntoView({block:'start'})}return;
 }
 if('feedbackToggle' in btn.dataset){state.feedbackOpen=!state.feedbackOpen;state.feedback=null;if(state.feedbackOpen)void run(async()=>{await refreshFeedback()});else render();return}
 if('feedbackRefresh' in btn.dataset&&state.feedbackOpen){void run(async()=>{const ok=await refreshFeedback();status(ok?'Feedback er opdateret.':'Feedback kunne ikke hentes.',!ok)});return}
 if('inviteToggle' in btn.dataset){state.inviteOpen=!state.inviteOpen;if(state.inviteOpen){void run(async()=>{await refreshInvites();await refreshActivity();status('')})}else render();return}
 if('inviteRefresh' in btn.dataset){void run(async()=>{const ok=await refreshInvites();await refreshActivity();status(ok?'Invitationerne er opdateret.':'Invitationslisten kunne ikke hentes.',!ok)});return}
 if('inviteDismiss' in btn.dataset){state.inviteIssued=null;status('Engangskoden er skjult.');render();return}
 if(('inviteCopy' in btn.dataset||'inviteCopyText' in btn.dataset)&&state.inviteIssued){
  const issued=state.inviteIssued,ticket=epoch,full='inviteCopyText' in btn.dataset;
  const portal=location.origin+location.pathname.replace(/operator\.html$/,'pilot.html');
  const content=full?'Hej '+issued.recipientName+'!\n\nDu er inviteret til at teste KundeRadar gratis. Åbn '+portal+' og vælg Brug invitation.\nE-mail: '+issued.email+'\nEngangskode: '+issued.code+'\n\nVælg din egen adgangskode. Koden udløber efter 7 dage og kan kun bruges én gang. Din kontotype er '+INVITE_TYPES[issued.accountType]+'. '+(issued.accountType==='company'?'Derefter kan du udfylde virksomhedsprofilen til manuel godkendelse.':'Derefter kan du søge efter virksomheder og oprette dine egne opgaver.')+' Ingen betaling i piloten. Del ikke koden med andre.\n\nVenlig hilsen KundeRadar':issued.code;
  if(navigator.clipboard?.writeText){void navigator.clipboard.writeText(content).then(()=>{if(ticket===epoch)status(full?'Invitationsteksten er kopieret. Send den kun til den inviterede e-mail.':'Engangskoden er kopieret.')}).catch(()=>{if(ticket===epoch)status('Markér og kopiér koden manuelt.',true)})}
  else {document.getElementById('issued-invite-code')?.select();status('Markér og kopiér koden manuelt.')}
  return;
 }
 if(btn.dataset.inviteRevoke){const row=state.invites?.find(r=>r.id===btn.dataset.inviteRevoke&&['pending','in_progress'].includes(r.invite_status));if(!row)return;state.inviteRevoke=row.id;render();return}
 if('inviteRevokeCancel' in btn.dataset){state.inviteRevoke=null;render();return}
 if(btn.dataset.inviteRevokeConfirm&&state.inviteRevoke===btn.dataset.inviteRevokeConfirm){
  const id=state.inviteRevoke;
  void run(async()=>{const ok=await client.revokeOperatorInvite(id);state.inviteRevoke=null;if(state.inviteIssued?.id===id)state.inviteIssued=null;if(state.invitePending?.id===id)state.invitePending=null;await refreshInvites();await refreshActivity();status(ok?'Invitationen er tilbagekaldt.':'Invitationen kunne ikke tilbagekaldes. Kontrollér den aktuelle status.',!ok)});return;
 }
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
});
document.querySelector('.skip')?.addEventListener('click',ev=>{ev.preventDefault();main.focus();main.scrollIntoView()});
// The screen is cleared as soon as the local idle/expiry check detects a lock.
// Background tabs are checked again before interacting when visible/focused.
const timer=window.setInterval(()=>{sessionOpen()},5000);
for(const event of ['pointerdown','keydown','touchstart','input'])main.addEventListener(event,touchSession,{capture:true,passive:true});
window.addEventListener('focus',sessionOpen);document.addEventListener('visibilitychange',()=>{sessionOpen()});
window.addEventListener('pagehide',()=>{client.clear();reset();render()});
window.addEventListener('pageshow',ev=>{if(ev.persisted){client.clear();reset();render()}});
if(user){
 // Render no authenticated data before server authorization succeeds.
 main.innerHTML='<div class="content operator-content"><p role="status" id="operator-status" class="status">Kontrollerer administratoradgang…</p></div>';
 return run(async()=>{
  try{state.user=user;await startAuthorized()}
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
