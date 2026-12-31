import {PILOT_SIGNUP_ENABLED} from './pilot-config.mjs';
import {createPilotClient,REGIONS,validateJob,validateInquiry} from './pilot-client.mjs';
import {BRANCHES,escapeHTML as e,safeTel,safeMail,formatBranch,fullNumber,isListingId} from './model.mjs';
import {normalizeCompanyDashboard} from './dashboard-data.mjs';
import {reviewLabel,reasonLabel} from './operator-model.mjs';
const main=document.getElementById('pilot-main');
const client=createPilotClient();
function requestedFirm(){const ids=new URLSearchParams(location.search).getAll('firm');return ids.length===1&&isListingId(ids[0])?ids[0].toLowerCase():null}
function initialState(){return {user:null,profile:null,listing:null,overview:null,review:null,jobs:[],tenders:[],deleteId:null,mode:'signin',busy:false,error:'',notice:'',jobDraft:null,pendingId:null,pendingFingerprint:null,contacts:new Map(),
 inquiries:[],inquiryCount:0,inquiryContacts:new Map(),deleteInquiryId:null,targetId:requestedFirm(),target:null,targetStatus:'idle',inquiryDraft:null,inquiryPendingId:null,inquiryFingerprint:null}}
let state=initialState();
function clearTarget(){
 state.targetId=null;state.target=null;state.targetStatus='idle';state.inquiryDraft=null;state.inquiryPendingId=null;state.inquiryFingerprint=null;
 const url=new URL(location.href);url.searchParams.delete('firm');history.replaceState(null,'',url.pathname+url.search);
}
let renderEpoch=0,operatorTransferred=false;
const opts=(values,selected)=>values.map(v=>'<option value="'+e(v)+'"'+(v===selected?' selected':'')+'>'+e(v)+'</option>').join('');
const field=(label,name,control)=>'<label class="field"><span>'+label+'</span>'+control+'</label>';
const input=(name,value='',type='text',extra='')=>'<input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+extra+'>';
const select=(name,values,value)=>'<select name="'+name+'" required>'+opts(values,value)+'</select>';
const textArea=(name,value='',limit=2000)=>'<textarea name="'+name+'" maxlength="'+limit+'" rows="4">'+e(value)+'</textarea>';
const date=value=>{let t=Date.parse(value);return Number.isFinite(t)?new Intl.DateTimeFormat('da-DK',{dateStyle:'medium',timeZone:'Europe/Copenhagen'}).format(t):'Ikke angivet'};
const statusText=state=>'<p class="status pilot-status" id="pilot-status" role="status">'+e(state.error||state.notice||'')+'</p>';
const empty=(text)=>'<div class="card empty"><p>'+e(text)+'</p></div>';
const profileType=p=>p?.account_type==='company'?'Virksomhed':'Privatkunde';
const safeTed=value=>{try{const u=new URL(String(value));return u.protocol==='https:'&&u.hostname==='ted.europa.eu'&&!u.username&&!u.password?u.href:null}catch{return null}};
const statusLabel=s=>({draft:'Kladde',published:'Åben',open:'Åben',closed:'Lukket'})[s]||'Ukendt';
function reset({keepMessage=false}={}){
 const message=keepMessage?state.error:'';
 renderEpoch++;
 state=initialState();state.error=message;
}
function authPage(){
 const register=PILOT_SIGNUP_ENABLED&&state.mode==='signup';
 return '<div class="content pilot-content"><div class="section-heading"><h1>'+ (register?'Opret pilotkonto':'Log ind på KundeRadar')+'</h1><p>Afprøv konti og opgaver i et separat testmiljø, uden at ændre den eksisterende hjemmeside.</p></div>'+
 (state.targetId?'<div class="notice"><strong>Direkte tilbudsforespørgsel</strong><p>Log ind som privatkunde for at se den valgte virksomhed og sende en forespørgsel kun til den.</p></div>':'')+
 '<section class="card pilot-auth"><div class="mode-control" aria-label="Kontoadgang"><button type="button" class="button" data-mode="signin" aria-pressed="'+(!register)+'">Log ind</button><button type="button" class="button" data-mode="signup" aria-pressed="'+register+'" '+(PILOT_SIGNUP_ENABLED?'':'disabled')+'>Opret konto</button></div>'+
 '<form class="job-form" id="auth-form">'+
 field('E-mail','email',input('email','','email','required maxlength="254" autocomplete="email" placeholder="din e-mail"'))+
 field('Adgangskode','password',input('password','','password','required '+(register?'minlength="12" autocomplete="new-password"':'autocomplete="current-password"')+' maxlength="200"'))+
 (register?'<p class="small pilot-hint">Brug en separat prøveadgangskode på mindst 12 tegn. Supabase-standardmail er kun beregnet til organisationens team. Bekræft e-mailen, og vend derefter tilbage til Log ind.</p>':'')+
 '<button class="button full" type="submit">'+(register?'Opret pilotkonto':'Log ind')+'</button></form>'+statusText(state)+(PILOT_SIGNUP_ENABLED?'':'<p class="small pilot-hint">Mailoprettelse afventer loginopsætning. Administratoren kan oprette en bekræftet testkonto uden e-mailudsendelse.</p>')+'</section><div class="notice">Cloudflare-koden beskytter hjemmesidens preview. Pilotkontoen er et separat login i den nye database. Login gemmes ikke, når du genindlæser siden.</div></div>';
}
function onboarding(){
 return '<div class="content pilot-content"><div class="section-heading"><h1>Hvilken konto vil du oprette?</h1><p>Kontotypen bestemmer, hvilke muligheder du får. Vælg den rigtige testrolle, da typen ikke kan ændres fra browseren.</p></div>'+
 '<form class="card job-form" id="profile-form">'+field('Visningsnavn','display_name',input('display_name','','text','required minlength="2" maxlength="160" placeholder="Fiktivt testnavn"'))+
 '<label class="pilot-choice"><input type="radio" name="account_type" value="person" checked required><span><strong>Privatkunde</strong><small>Opret og luk egne opgaver og direkte forespørgsler.</small></span></label>'+
 '<label class="pilot-choice"><input type="radio" name="account_type" value="company"><span><strong>Virksomhed</strong><small>Opret en profil og se relevante kundeopgaver efter manuel godkendelse.</small></span></label>'+
 '<button class="button full" type="submit">Opret profil</button></form>'+statusText(state)+accountFooter()+'</div>';
}
function accountFooter(){return '<div class="pilot-account-footer"><small>'+e(state.user?.email||'')+'</small><button class="button button-outline" data-signout type="button">Log ud</button></div>'}
function inquiryForm(){
 if(!state.targetId)return '';
 if(!state.target)return '<section class="card"><h2>Direkte tilbudsforespørgsel</h2><p>'+e(state.targetStatus==='error'?'Virksomheden kunne ikke hentes. Prøv at opdatere.':'Virksomheden er ikke længere tilgængelig i pilotkataloget.')+'</p><div class="row"><button class="button button-outline" data-cancel-inquiry type="button">Fortryd</button><button class="button button-outline" data-retry-target type="button">Prøv igen</button></div></section>';
 const t=state.target,d=state.inquiryDraft||{};
 return '<section class="card inquiry-card"><div class="row"><span class="pill">Kun til den valgte virksomhed</span><button class="button button-quiet" data-cancel-inquiry type="button">Fortryd</button></div><h2>Få et tilbud fra '+e(t.name)+'</h2><p>'+e(t.branch)+' · '+e(t.city)+'</p><p>Din forespørgsel gemmes i virksomhedens pilotdashboard. Ingen e-mail sendes. Brug kun fiktive testoplysninger.</p>'+
 '<form class="job-form" id="inquiry-form">'+
 field('Opgavens titel','title',input('title',d.title||'','text','required minlength="5" maxlength="160" placeholder="F.eks. fiktiv terrasserenovering"'))+
 field('By eller postnummer','area',input('area',d.area||'','text','required maxlength="120" placeholder="F.eks. 7500"'))+
 field('Beskrivelse (uden adresse eller kontaktdata)','description',textArea('description',d.description||''))+
 field('Telefon til kontakt','phone',input('phone',d.phone||'','tel','required maxlength="30" placeholder="Fiktivt testnummer"'))+
 field('E-mail (valgfri)','email',input('email',d.email||'','email','maxlength="254" placeholder="test@example.invalid"'))+
 '<label class="pilot-choice"><input type="checkbox" name="consent" required '+(d.consent?'checked':'')+'><span>Jeg giver kun '+e(t.name)+' adgang til min forespørgsel og mine kontaktoplysninger, mens forespørgslen er åben, og virksomheden har aktiv godkendt adgang.</span></label>'+
 '<button class="button full" type="submit">Send direkte forespørgsel</button></form></section>';
}
function customerInquiries(){
 return '<div class="row"><h2>Mine direkte forespørgsler</h2><a class="button button-outline" href="./index.html?catalog=pilot#find-virksomhed">Find virksomhed</a></div>'+
 (state.inquiries.length?state.inquiries.map(i=>'<article class="card"><div class="row"><h3>'+e(i.title)+'</h3><span class="pill">'+e(statusLabel(i.status))+'</span></div><p>Til: <strong>'+e(i.recipient_name)+'</strong> · '+e(i.city)+'</p><small>'+e(date(i.created_at))+'</small><p class="pilot-description">'+e(i.description)+'</p>'+
 (i.status!=='closed'?'<button type="button" class="button button-outline" data-close-inquiry="'+e(i.id)+'">Luk forespørgslen</button>':state.deleteInquiryId===i.id?'<div class="notice"><strong>Slet forespørgslen og kontaktoplysninger permanent?</strong><p>Virksomheden kan allerede ikke længere se den lukkede forespørgsel.</p><div class="row"><button class="button button-outline" type="button" data-cancel-delete-inquiry>Fortryd</button><button class="button danger" type="button" data-confirm-delete-inquiry="'+e(i.id)+'">Bekræft sletning</button></div></div>':'<button type="button" class="button button-outline" data-request-delete-inquiry="'+e(i.id)+'">Slet lukket forespørgsel</button>')+'</article>').join(''):empty('Du har endnu ingen direkte forespørgsler.'));
}
function companyInquiries(){
 return '<h2>Direkte kundehenvendelser</h2><p>Kun forespørgsler sendt direkte til din virksomhed. Vis kontakt, når du har brug for den.</p>'+
 (state.inquiries.length?state.inquiries.map(i=>{
 const c=state.inquiryContacts.get(i.id),tel=c&&safeTel(c.phone),mail=c&&safeMail(c.email);
 return '<article class="card"><span class="opportunity-label">Direkte forespørgsel</span><h3>'+e(i.title)+'</h3><p>'+e(i.city)+'</p><p class="pilot-description">'+e(i.description)+'</p><small>'+e(date(i.created_at))+'</small>'+
 (c?'<div class="notice"><strong>Kontakt til forespørgsel</strong><p>'+(tel?'<a href="'+e(tel)+'">'+e(c.phone)+'</a>':'Telefon ikke tilgængelig')+'</p>'+(mail?'<p><a href="'+e(mail)+'">'+e(c.email)+'</a></p>':'')+'<small>Kontakt kun om denne forespørgsel.</small></div>':'<button type="button" class="button button-outline" data-inquiry-contact="'+e(i.id)+'">Vis kontakt til forespørgsel</button>')+'</article>';
 }).join(''):empty(state.overview?.active?'Ingen direkte kundehenvendelser endnu.':'Direkte kundehenvendelser kræver godkendt virksomhedsprofil og aktiv adgang.'));
}
function clientPage(){
 const d=state.jobDraft||{};
 return '<div class="content pilot-content"><div class="section-heading"><small>PRIVATKUNDE · PILOT</small><h1>Hej '+e(state.profile.display_name)+'!</h1><p>Opret en prøveopgave, og se den fra en godkendt virksomhedskonto.</p></div>'+statusText(state)+
 inquiryForm()+customerInquiries()+
 '<section class="card"><h2>Opret kundeopgave</h2><p>Brug kun fiktive oplysninger i piloten. Skriv ikke adresse eller telefonnummer i beskrivelsen.</p><form class="job-form" id="publish-form">'+
 field('Opgavens titel','title',input('title',d.title||'','text','required minlength="5" maxlength="160" placeholder="F.eks. fiktiv terrasserenovering"'))+
 field('Branche','branch',select('branch',BRANCHES,d.branch||'Tømrer'))+
 field('By eller postnummer','area',input('area',d.area||'','text','required maxlength="120" placeholder="F.eks. 7500"'))+
 field('Beskrivelse','description',textArea('description',d.description||''))+
 field('Telefon til kontakt','phone',input('phone',d.phone||'','tel','required maxlength="30" placeholder="Fiktivt testnummer"'))+
 field('E-mail (valgfri)','email',input('email',d.email||'','email','maxlength="254" placeholder="test@example.invalid"'))+
 '<label class="pilot-choice"><input type="checkbox" name="consent" required '+(d.consent?'checked':'')+'><span>Jeg ønsker kontakt om opgaven. Godkendte virksomheder med aktiv adgang i den valgte branche må se mit angivne telefonnummer og en eventuel e-mail, mens opgaven er åben.</span></label>'+
 '<button class="button full" type="submit">Offentliggør prøveopgave</button></form></section>'+
 '<div class="row"><h2>Mine opgaver</h2><button class="button button-outline" type="button" data-refresh>Opdater</button></div>'+
 (state.jobs.length?state.jobs.map(j=>'<article class="card"><div class="row"><h3>'+e(j.title)+'</h3><span class="pill">'+e(statusLabel(j.status))+'</span></div><p>'+e(formatBranch(j.industry))+' · '+e(j.city)+'</p><small>'+e(date(j.created_at))+'</small><p class="pilot-description">'+e(j.description)+'</p>'+(j.status!=='closed'?'<button type="button" class="button button-outline" data-close="'+e(j.id)+'">Luk opgaven</button>':state.deleteId===j.id?'<div class="notice"><strong>Slet opgave og kontakt permanent?</strong><p>Opgaven er allerede lukket. Den og dens kontaktoplysninger vil blive fjernet fra pilotdatabasen.</p><div class="row"><button class="button button-outline" type="button" data-delete-cancel>Fortryd</button><button class="button danger" type="button" data-delete-confirm="'+e(j.id)+'">Bekræft sletning</button></div></div>':'<button type="button" class="button button-outline" data-delete-request="'+e(j.id)+'">Slet lukket opgave</button>')+'</article>').join(''):empty('Du har endnu ingen prøveopgaver.'))+
 accountFooter()+'</div>';
}
function listingForm(){
 const l=state.listing||{};
 const branch=BRANCHES.includes(l.industry)?l.industry:'Tømrer';
 const review=state.review;
 return '<section class="card"><div class="row"><h2>Virksomhedsprofil</h2><span class="pill">'+(l.id&&review?e(reviewLabel(review.review_status)):l.approved?'Godkendt':l.id?'Afventer godkendelse':'Ikke oprettet')+'</span></div>'+
 (review?.reason_code&&review.review_status!=='active'?'<div class="notice"><strong>Seneste gennemgang</strong><p>'+e(reasonLabel(review.reason_code)||reviewLabel(review.review_status))+'</p>'+(review.review_status==='changes_requested'||review.review_status==='revoked'?'<small>Opdatér de relevante profiloplysninger og gem for at sende den til ny gennemgang.</small>':'')+'</div>':'')+
 '<p>Brug fiktivt CVR og kontaktdata i testen. En profil bliver først synlig for andre efter manuel godkendelse. Ved ændring af navn, CVR, branche, kontaktoplysninger eller område kræves ny godkendelse. Ved CVR-skift mister virksomheden adgang til tidligere direkte kundehenvendelser.</p>'+
 '<form class="job-form" id="company-form">'+
 field('Virksomhedsnavn','company_name',input('company_name',l.company_name||'','text','required minlength="2" maxlength="160"'))+
 field('CVR (8 cifre)','cvr',input('cvr',l.cvr||'','text','required inputmode="numeric" pattern="[0-9]{8}" maxlength="8"'))+
 field('Branche','industry',select('industry',BRANCHES,branch))+
 field('Kompetencer og speciale','work_type',input('work_type',l.work_type||'','text','required minlength="2" maxlength="120"'))+
 field('Beskrivelse','description',textArea('description',l.description||''))+
 '<div class="field-grid">'+field('By','city',input('city',l.city||'','text','required minlength="2" maxlength="120"'))+field('Region','region',select('region',REGIONS,l.region||'Midtjylland'))+field('Postnummer','postal_code',input('postal_code',l.postal_code||'','text','inputmode="numeric" pattern="[0-9]{4}" maxlength="4"'))+field('Vejledende timepris inkl. moms','hourly_price_dkk_incl_vat',input('hourly_price_dkk_incl_vat',l.hourly_price_dkk_incl_vat??'','number','min="1" max="100000" step="1"'))+'</div>'+
 field('Prisnote (valgfrit)','price_note',input('price_note',l.price_note||'','text','maxlength="200" placeholder="F.eks. ekskl. materialer"'))+
 field('Offentlig telefon','phone',input('phone',l.phone||'','tel','required maxlength="30"'))+
 field('Offentlig e-mail','contact_email',input('contact_email',l.contact_email||'','email','required maxlength="254"'))+
 field('Hjemmeside (valgfrit)','website',input('website',l.website||'','url','maxlength="300" placeholder="https://..."'))+
 field('Trustpilot-profillink (valgfrit)','review_profile_url',input('review_profile_url',l.review_profile_url||'','url','maxlength="300" placeholder="https://dk.trustpilot.com/review/..."'))+
 '<label class="pilot-choice"><input type="checkbox" name="public_contact_consent" required '+(l.public_contact_consent?'checked':'')+'><span>Disse testkontaktoplysninger må vises i det offentlige pilotkatalog efter manuel godkendelse.</span></label>'+
 '<button class="button full" type="submit">Gem virksomhedsprofil</button></form>'+
 (l.id&&l.public_contact_consent?'<button class="button button-outline full" data-withdraw="'+e(l.id)+'" type="button">Fjern samtykke og skjul profil</button>':'')+'</section>';
}
function companyPage(){
 const o=state.overview;
 const access=o?.active?'Aktiv prøveadgang':state.listing?.approved?'Adgang ikke aktiv':state.listing?'Afventer godkendelse':'Opret din virksomhedsprofil';
 return '<div class="content pilot-content"><div class="section-heading"><small>VIRKSOMHEDSPORTAL · PILOT</small><h1>Hej '+e(state.profile.display_name)+'!</h1><p>Her er dine faktiske data fra pilotdatabasen.</p></div>'+statusText(state)+
 (state.targetId?'<div class="notice">Direkte tilbudsforespørgsler kræver en privatkundekonto. Log ud for at skifte konto, eller fortsæt som virksomhed.</div>':'')+
 '<div class="metrics pilot-metrics"><article class="card metric"><small>Åbne direkte henvendelser</small><strong>'+fullNumber(state.inquiryCount)+'</strong></article><article class="card metric"><small>Relevante åbne opgaver</small><strong>'+fullNumber(o?.relevantJobs??0)+'</strong></article><article class="card metric"><small>Adgang</small><strong class="pilot-access">'+e(access)+'</strong><small>'+ (o?.accessUntil?e(date(new Date(o.accessUntil).toISOString())):'Ingen aktiv periode')+'</small></article></div>'+
 '<section class="card"><h2>Prøveperiode</h2><p>14 dage efter manuel godkendelse. Ingen kortoplysninger og ingen betaling i pilotprojektet.</p><small>Profilvisninger og anmeldelser er endnu ikke målt. Direkte henvendelser viser åbne forespørgsler fra privatkunder.</small></section>'+
 companyInquiries()+listingForm()+
 '<div class="row"><h2>Relevante kundeopgaver</h2><button class="button button-outline" data-refresh type="button">Opdater</button></div>'+
 (state.jobs.length?state.jobs.map(j=>{
  const c=state.contacts.get(j.id),tel=c&&safeTel(c.phone),mail=c&&safeMail(c.email);
  return '<article class="card"><span class="opportunity-label">Åben prøveopgave</span><h3>'+e(j.title)+'</h3><p>'+e(formatBranch(j.industry))+' · '+e(j.city)+'</p><p class="pilot-description">'+e(j.description)+'</p><small>'+e(date(j.created_at))+'</small>'+
   (c?'<div class="notice"><strong>Kontaktoplysninger</strong><p>'+ (tel?'<a href="'+e(tel)+'">'+e(c.phone)+'</a>':'Telefon ikke tilgængelig')+'</p>'+(mail?'<p><a href="'+e(mail)+'">'+e(c.email)+'</a></p>':'')+'<small>Kontakt kun om denne opgave. Brug ikke oplysningerne til andre formål.</small></div>':'<button type="button" class="button button-outline" data-contact="'+e(j.id)+'">Vis kontakt</button>')+'</article>';
 }).join(''):empty(o?.active?'Ingen åbne prøveopgaver matcher din branche endnu.':'Du får adgang til opgaver, når din virksomhedsprofil er godkendt og din prøveperiode er aktiv.'))+
 '<h2>Offentlige udbud · TED</h2><p>Viser kun gennemgåede, åbne udbud i din branche. Offentlige kilder er endnu ikke frigivet i piloten.</p>'+
 (state.tenders.length?state.tenders.map(t=>{const url=safeTed(t.source_url);return '<article class="card"><span class="opportunity-label">Gennemgået TED-udbud</span><h3>'+e(t.title)+'</h3><p>'+e(t.authority)+' · '+e(t.geography)+'</p><p class="pilot-description">'+e(t.description)+'</p><small>Frist: '+e(date(t.deadline))+'</small>'+(url?'<a class="button button-outline" href="'+e(url)+'" target="_blank" rel="noopener noreferrer">Se originalt udbud på TED</a>':'')+'</article>'}).join(''):empty(o?.active?'Ingen gennemgåede åbne udbud i din branche endnu.':'Udbud kræver en godkendt aktiv virksomhedsprofil.'))+
 accountFooter()+'</div>';
}
function render(){
 main.innerHTML= !state.user?authPage():!state.profile?onboarding():state.profile.account_type==='company'?companyPage():clientPage();
}
function updateStatus(){
 const el=document.getElementById('pilot-status');if(el)el.textContent=state.error||state.notice||'';
}
async function refresh(){
 state.contacts.clear();state.inquiryContacts.clear();state.jobs=[];state.tenders=[];state.inquiries=[];state.inquiryCount=0;state.deleteId=null;state.deleteInquiryId=null;state.overview=null;state.review=null;
 if(state.profile?.account_type==='company'){
  const [listing,overview,jobs,tenders,inquiries,inquiryCount,review]=await Promise.all([client.getCompany(),client.dashboard(),client.relevantJobs(),client.tenders(),client.companyInquiries(),client.inquiryCount(),client.listingReview()]);
  state.listing=listing;state.overview=overview?normalizeCompanyDashboard([overview]):null;state.jobs=jobs;state.tenders=tenders;state.inquiries=inquiries;state.inquiryCount=inquiryCount;state.review=review;
 }else if(state.profile?.account_type==='person'){
  const [jobs,inquiries]=await Promise.all([client.myJobs(),client.myInquiries()]);state.jobs=jobs;state.inquiries=inquiries;
  await reloadTarget();
 }
}
async function reloadTarget(){
 if(!state.targetId||state.profile?.account_type!=='person')return;
 const id=state.targetId,ticket=renderEpoch;state.target=null;state.targetStatus='loading';
 try{const t=await client.targetListing(id);if(ticket===renderEpoch&&id===state.targetId){state.target=t;state.targetStatus='ready'}}
 catch{if(ticket===renderEpoch&&id===state.targetId)state.targetStatus='error'}

}
function message(text,error=false){state.error=error?text:'';state.notice=error?'':text}
function formData(form){return Object.fromEntries(new FormData(form))}
async function run(action,{rerender=true}={}){
 if(state.busy)return;state.busy=true;message('Arbejder…');updateStatus();const ticket=renderEpoch;
 const controls=[...main.querySelectorAll('button,input,textarea,select')];
 // Form values have already been collected. Disable interactions to avoid double submits.
 controls.forEach(x=>x.disabled=true);
 try{await action();if(ticket===renderEpoch&&state.notice==='Arbejder…')message('')}
 catch(err){if(ticket!==renderEpoch)return;message(err?.name==='PilotError'?err.message:'Noget gik galt. Prøv igen.',true);
  if(err?.code==='AUTH'){client.clear();reset({keepMessage:true});render();return;}
  if(state.profile&&rerender===false)updateStatus();
 }
 finally{if(ticket===renderEpoch){state.busy=false;controls.forEach(x=>x.disabled=false);if(rerender)render();else updateStatus()}}
}
main.addEventListener('input',ev=>{
 const form=ev.target.closest('form');if(!form)return;
 if(form.id==='publish-form'||form.id==='inquiry-form'){
  const d=formData(form);d.consent=d.consent==='on';
  if(form.id==='publish-form')state.jobDraft=d;else state.inquiryDraft=d;
 }
});
main.addEventListener('submit',ev=>{
 ev.preventDefault();const form=ev.target;if(!(form instanceof HTMLFormElement)||state.busy)return;
 const d=formData(form);
 if(form.id==='auth-form'){
  const mode=state.mode;
  // Remove password from DOM immediately; do not retain in render state.
  form.elements.password.value='';
  void run(async()=>{
   if(mode==='signup'){await client.signUp(d.email,d.password);state.mode='signin';message('Hvis e-mailen kan modtage pilotbekræftelse, er kontoen sendt til bekræftelse. Tjek e-mailen, og log ind bagefter.');return}
   const u=await client.signIn(d.email,d.password);try{
    const route=await client.accountRoute();
    if(route==='operator'){
     const ticket=renderEpoch,{enterOperator}=await import('./operator-ui.mjs');
     if(ticket!==renderEpoch||client.session()?.id!==u.id)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
     operatorTransferred=true;reset();
     try{await enterOperator({client,user:u})}catch(err){client.clear();location.replace('./operator.html')}
     return;
    }
    const profile=await client.getProfile();state.user=u;state.profile=profile;if(profile)await refresh();message('Du er logget ind.');
   }catch(err){client.clear();state.user=null;state.profile=null;state.jobs=[];throw err}
  });return
 }
 if(form.id==='profile-form'){
  void run(async()=>{state.profile=await client.createProfile(d.account_type,d.display_name);if(!state.profile)throw new Error('No profile');await refresh();message('Din pilotprofil er oprettet.');});return
 }
 if(form.id==='publish-form'){
  d.consent=d.consent==='on';state.jobDraft=d;
  void run(async()=>{
   const clean=validateJob(d),fingerprint=JSON.stringify(clean);
   if(state.pendingFingerprint!==fingerprint){state.pendingFingerprint=fingerprint;state.pendingId=crypto.randomUUID()}
   try{await client.publishJob(clean,state.pendingId)}catch(err){if(err.code==='NETWORK'||err.code==='API'){err.message='Kunne ikke bekræfte opgaven. Kontrollér Mine opgaver før et nyt forsøg. Samme kladde kan forsøges igen uden dublet.'}throw err}
   state.jobDraft=null;state.pendingId=null;state.pendingFingerprint=null;await refresh();message('Prøveopgaven er offentliggjort.');
  });return
 }
 if(form.id==='inquiry-form'){
  d.consent=d.consent==='on';state.inquiryDraft=d;
  void run(async()=>{
   if(!state.target||state.target.id.toLowerCase()!==state.targetId||state.target.expiresAt<=Date.now()){await reloadTarget();message('Virksomhedens adgang skal være aktiv, før forespørgslen kan sendes.',true);return}
   const clean=validateInquiry(d),fingerprint=JSON.stringify({target:state.targetId,...clean});
   if(state.inquiryFingerprint!==fingerprint){state.inquiryFingerprint=fingerprint;state.inquiryPendingId=crypto.randomUUID()}
   try{await client.createInquiry(clean,state.targetId,state.inquiryPendingId)}catch(err){if(err.code==='NETWORK'||err.code==='API')err.message='Kunne ikke bekræfte forespørgslen. Se Mine direkte forespørgsler før nyt forsøg. Samme kladde kan forsøges igen uden dublet.';throw err}
   clearTarget();await refresh();message('Forespørgslen er gemt og kan ses af den valgte virksomhed i piloten.');
  });return
 }
 if(form.id==='company-form'){
  d.public_contact_consent=d.public_contact_consent==='on';
  // Preserve form on validation/network error instead of losing entered data.
  void run(async()=>{state.listing=await client.saveCompany(d);if(!state.listing)throw new Error('No listing');await refresh();message('Virksomhedsprofilen er gemt.');render();},{rerender:false});return
 }
});
main.addEventListener('click',ev=>{
 const btn=ev.target.closest('button');if(!btn||state.busy)return;
 if(btn.dataset.mode){state.mode=btn.dataset.mode;message('');render();return}
 if('signout' in btn.dataset){void run(async()=>{const ok=await client.signOut();reset();message(ok?'Du er logget ud.':'Du er logget ud på denne side. Serverens logout kunne ikke bekræftes.');render()});return}
 if('refresh' in btn.dataset){void run(async()=>{await refresh();message('Opdateret.');});return}
 if(btn.dataset.close){void run(async()=>{if(!await client.closeJob(btn.dataset.close))throw new Error('Close failed');await refresh();message('Opgaven er lukket; kontakt vises ikke længere for virksomheder.');});return}
 if(btn.dataset.deleteRequest){state.deleteId=btn.dataset.deleteRequest;render();return}
 if('deleteCancel' in btn.dataset){state.deleteId=null;render();return}
 if(btn.dataset.deleteConfirm){void run(async()=>{if(!await client.deleteClosedJob(btn.dataset.deleteConfirm))throw new Error('Deletion failed');await refresh();message('Den lukkede opgave og kontaktoplysninger er fjernet.');});return}
 if('cancelInquiry' in btn.dataset){clearTarget();message('');render();return}
 if('retryTarget' in btn.dataset){void run(async()=>{await reloadTarget();message('');});return}
 if(btn.dataset.closeInquiry){void run(async()=>{if(!await client.closeInquiry(btn.dataset.closeInquiry))throw new Error('Close failed');await refresh();message('Forespørgslen er lukket; virksomheden kan ikke længere se den.');});return}
 if(btn.dataset.requestDeleteInquiry){state.deleteInquiryId=btn.dataset.requestDeleteInquiry;render();return}
 if('cancelDeleteInquiry' in btn.dataset){state.deleteInquiryId=null;render();return}
 if(btn.dataset.confirmDeleteInquiry){void run(async()=>{if(!await client.deleteClosedInquiry(btn.dataset.confirmDeleteInquiry))throw new Error('Deletion failed');await refresh();message('Forespørgslen og kontaktoplysninger er fjernet.');});return}
 if(btn.dataset.inquiryContact){void run(async()=>{const val=await client.inquiryContact(btn.dataset.inquiryContact);if(!val){await refresh();message('Kontaktoplysninger er ikke længere tilgængelige.');return}state.inquiryContacts.set(btn.dataset.inquiryContact,val);message('Kontaktoplysninger hentet.');});return}
 if(btn.dataset.withdraw){void run(async()=>{await client.withdrawCompany(btn.dataset.withdraw);await refresh();message('Kontaktaccept fjernet, og profilen er skjult.');});return}
 if(btn.dataset.contact){void run(async()=>{const val=await client.contact(btn.dataset.contact);if(!val){await refresh();message('Kontaktoplysninger er ikke længere tilgængelige.');return}state.contacts.set(btn.dataset.contact,val);message('Kontaktoplysninger hentet.');});}
});
// Never retain authenticated content in the browser's back/forward cache or capture
// a URL fragment containing auth callback tokens. Use password login again.
if(/(?:access_token|refresh_token|error_description|code)=/i.test(location.hash)){history.replaceState(null,'',location.pathname);message('Vend tilbage til login efter mailbekræftelse.')}
document.querySelector('.skip')?.addEventListener('click',ev=>{ev.preventDefault();main.focus();main.scrollIntoView()});
window.addEventListener('pagehide',()=>{if(!operatorTransferred){client.clear();reset();render()}});
window.addEventListener('pageshow',ev=>{if(ev.persisted&&!operatorTransferred){client.clear();reset();render()}});
render();
