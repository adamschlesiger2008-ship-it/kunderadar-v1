import {feedbackView} from './feedback-ui.mjs';
import {validateFeedback} from './feedback-model.mjs';
import {MESSAGE_PAGE_SIZE,unreadCount,incomingUnread,mergeMessagePages,validateMessage} from './message-model.mjs';
import {messageBadge,startMessageButton,renderInbox} from './message-ui.mjs';
import {quotesFor,quotePrice} from './quote-model.mjs';
import {PILOT_SIGNUP_ENABLED} from './pilot-config.mjs';
import {createPilotClient,PilotError,REGIONS,validateJob,validateInquiry} from './pilot-client.mjs';
import {BRANCHES,escapeHTML as e,safeTel,safeMail,formatBranch,fullNumber,isListingId} from './model.mjs';
import {normalizeCompanyDashboard} from './dashboard-data.mjs';
import {reviewLabel,reasonLabel} from './operator-model.mjs';
import {LEAD_STAGES,leadKey,filterCompanyLeads,filterCompanyTenders} from './company-model.mjs';
import {billingLabel,formatMoney} from './billing-model.mjs';
const main=document.getElementById('pilot-main');
const client=createPilotClient();
function requestedFirm(){const ids=new URLSearchParams(location.search).getAll('firm');return ids.length===1&&isListingId(ids[0])?ids[0].toLowerCase():null}
function initialState(){return {user:null,profile:null,legacyProfileAllowed:false,listing:null,overview:null,review:null,jobs:[],tenders:[],deleteId:null,mode:'signin',busy:false,error:'',notice:'',jobDraft:null,pendingId:null,pendingFingerprint:null,contacts:new Map(),
 inquiries:[],inquiryCount:0,inquiryContacts:new Map(),deleteInquiryId:null,targetId:requestedFirm(),target:null,targetStatus:'idle',inquiryDraft:null,inquiryPendingId:null,inquiryFingerprint:null,companyTab:'overview',personTab:'overview',messageThreads:null,selectedThread:null,threadMessages:null,hasOlderMessages:false,messageDrafts:new Map(),scrollMessages:false,companyDraft:null,quotes:null,quoteDrafts:new Map(),leadStages:null,subscription:null,feedback:null,feedbackDraft:{},feedbackPending:null,contactExpiresAt:0,companyFilters:{inquiries:{search:'',stage:'all'},jobs:{search:'',stage:'all'},tenders:{search:''}}}}
let state=initialState();
function clearTarget(){
 state.targetId=null;state.target=null;state.targetStatus='idle';state.inquiryDraft=null;state.inquiryPendingId=null;state.inquiryFingerprint=null;
 const url=new URL(location.href);url.searchParams.delete('firm');history.replaceState(null,'',url.pathname+url.search);
}
let renderEpoch=0,inboxEpoch=0,operatorTransferred=false;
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
 const invited=state.mode==='invite',register=PILOT_SIGNUP_ENABLED&&state.mode==='signup';
 const title=invited?'Aktivér pilotinvitation':register?'Opret pilotkonto':'Log ind på KundeRadar';
 const authForm=invited?'<form class="job-form" id="invite-activate-form">'+
 field('Inviteret e-mail','email',input('email','','email','required maxlength="254" autocomplete="email" placeholder="E-mailen fra invitationen"'))+
 field('Engangskode','code',input('code','','password','required maxlength="60" autocomplete="off" spellcheck="false" placeholder="KR-…"'))+
 field('Vælg adgangskode','password',input('password','','password','required minlength="12" maxlength="72" autocomplete="new-password"'))+
 field('Gentag adgangskode','passwordConfirm',input('passwordConfirm','','password','required minlength="12" maxlength="72" autocomplete="new-password"'))+
 '<p class="small pilot-hint">Brug mindst 12 tegn og en unik adgangskode. Koden skal være sendt direkte til den inviterede e-mailadresse. Der sendes ingen automatisk mail, og der opkræves ingen penge.</p><button class="button full" type="submit">Aktivér invitation</button></form>'+
 '<p class="small">Har du allerede en bekræftet pilotkonto? Log ind, og indløs koden på kontooprettelsessiden.</p>':
 '<form class="job-form" id="auth-form">'+
 field('E-mail','email',input('email','','email','required maxlength="254" autocomplete="email" placeholder="din e-mail"'))+
 field('Adgangskode','password',input('password','','password','required '+(register?'minlength="12" autocomplete="new-password"':'autocomplete="current-password"')+' maxlength="200"'))+
 (register?'<p class="small pilot-hint">Brug en separat prøveadgangskode på mindst 12 tegn. Bekræft e-mailen, og vend derefter tilbage til Log ind.</p>':'')+
 '<button class="button full" type="submit">'+(register?'Opret pilotkonto':'Log ind')+'</button></form>';
 return '<div class="content pilot-content"><div class="section-heading"><h1>'+title+'</h1><p>'+ (invited?'Aktivér din personlige invitation som privatkunde eller virksomhed. Kontotypen er fastlagt i invitationen.':'Log ind på din pilotkonto. Nye pilotkonti oprettes med en personlig invitation.')+'</p></div>'+
 (state.targetId?'<div class="notice"><strong>Direkte tilbudsforespørgsel</strong><p>Log ind som privatkunde for at se den valgte virksomhed og sende en forespørgsel kun til den.</p></div>':'')+
 '<section class="card pilot-auth"><div class="mode-control invite-modes" aria-label="Kontoadgang"><button type="button" class="button" data-mode="signin" aria-pressed="'+(!register&&!invited)+'">Log ind</button><button type="button" class="button" data-mode="invite" aria-pressed="'+invited+'">Brug invitation</button>'+(PILOT_SIGNUP_ENABLED?'<button type="button" class="button" data-mode="signup" aria-pressed="'+register+'">Opret privatkonto</button>':'')+'</div>'+
 authForm+statusText(state)+'</section><div class="notice">Cloudflare-koden beskytter hjemmesidens preview. Pilotkontoen er et separat login i den nye database. Login gemmes ikke, når du genindlæser siden.</div></div>';
}
function onboarding(){
 return '<div class="content pilot-content"><div class="section-heading"><h1>Aktivér din pilotkonto</h1><p>Brug invitationen til din bekræftede e-mail. Kontotypen er valgt af administrator og kan ikke ændres fra browseren.</p></div>'+
 '<section class="card"><h2>Indløs en invitation</h2><p>Indsæt engangskoden, der er sendt til din bekræftede e-mail. Privatkunder får adgang til egne opgaver; virksomheder skal fortsat udfylde og have godkendt deres virksomhedsprofil.</p>'+
 '<form class="job-form" id="invite-redeem-form">'+field('Engangskode','code',input('code','','password','required maxlength="60" autocomplete="off" spellcheck="false" placeholder="KR-…"'))+'<button class="button full" type="submit">Indløs invitation</button></form></section>'+
 (state.legacyProfileAllowed?'<details class="card"><summary>Jeg har allerede en godkendt intern privatkonto uden invitation</summary><p>Kun til bekræftede pilot-testkonti, der er udtrykkeligt godkendt af ejeren.</p><form class="job-form" id="profile-form">'+field('Visningsnavn','display_name',input('display_name','','text','required minlength="2" maxlength="160" placeholder="Fiktivt testnavn"'))+
 '<input type="hidden" name="account_type" value="person"><button class="button full" type="submit">Opret privatprofil</button></form></details>':'')+statusText(state)+accountFooter()+'</div>';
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
function customerQuotePanel(kind,id){
 if(!state.quotes)return '<div class="quote-panel"><p>Prisforslag kunne ikke hentes. Opdatér for at prøve igen.</p></div>';
 const rows=quotesFor(state.quotes,kind,id);
 return '<section class="quote-panel"><div class="row"><h4>Prisforslag ('+rows.length+')</h4><button type="button" class="button button-quiet" data-refresh>Opdater prisforslag</button></div>'+
 '<p class="small">Vejledende samlet pris inkl. moms. Du kan markere ét forslag som interessant. Det er ikke en accept, bestilling eller betaling.</p>'+
 (state.quotes.length===200?'<p class="small">Viser de seneste 200 prisforslag på tværs af dine åbne opgaver.</p>':'')+
 (rows.length?rows.map(q=>'<article class="quote-option'+(q.interested?' quote-selected':'')+'"><div class="row"><strong class="quote-company">'+e(q.company_name)+'</strong><strong class="quote-price">'+e(quotePrice(q.price_dkk))+'</strong></div>'+
 '<small>Inkl. moms · '+e(date(q.updated_at))+'</small>'+(q.note?'<p class="pilot-description">'+e(q.note)+'</p>':'')+
 '<button type="button" class="button '+(q.interested?'button-outline':'')+'" data-quote-choice="'+e(q.quote_id)+'" data-quote-interest="'+(!q.interested)+'">'+(q.interested?'Fjern interesse':'Jeg er interesseret')+'</button>'+
 (q.interested?'<small class="quote-interest">Du har markeret interesse</small>':'')+(kind==='job'?startMessageButton(kind,id,q.quote_id,'Skriv til virksomheden'):'')+'</article>').join(''):'<p class="small">Ingen prisforslag endnu.</p>')+'</section>';
}
function companyQuotePanel(kind,id){
 if(!state.quotes)return '<div class="quote-panel"><p>Prisforslag kunne ikke hentes. Opdatér for at prøve igen.</p></div>';
 const q=quotesFor(state.quotes,kind,id)[0],version=q?.version||null,key=leadKey(kind,id),draft=state.quoteDrafts.get(key);
 const d=draft?.version===version?draft:{price:q?.price_dkk??'',note:q?.note??''};
 return '<section class="quote-panel"><h4>'+ (q?'Dit sendte prisforslag':'Send et prisforslag')+'</h4>'+
 (q?'<div class="row"><strong class="quote-price">'+e(quotePrice(q.price_dkk))+'</strong><span class="pill">'+(q.interested?'Kunden er interesseret':'Sendt til kunden')+'</span></div>':'')+
 '<p class="small">Vejledende samlet pris inkl. moms. Ikke bindende, ingen betaling. En ændring nulstiller kundens interesse.</p>'+
 '<form class="job-form quote-form" data-quote-form="'+kind+'" data-source-id="'+e(id)+'">'+
 field('Samlet pris (kr. inkl. moms)','price',input('price',d.price,'number','required min="1" max="10000000" step="1" inputmode="numeric"'))+
 field('Hvad er inkluderet? (valgfri)','note',textArea('note',d.note,800))+
 '<small>Undlad personlige kontaktoplysninger i beskeden.</small><div class="row"><button class="button" type="submit">'+(q?'Opdater prisforslag':'Send prisforslag')+'</button>'+
 (q?'<button class="button button-outline" type="button" data-withdraw-quote="'+e(q.quote_id)+'">Træk prisforslag tilbage</button>':'')+'</div></form>'+(kind==='job'&&q?startMessageButton(kind,id,q.quote_id,'Skriv til kunden'):'')+'</section>';
}
function customerInquiries(){
 return '<div class="row"><h2>Mine direkte forespørgsler</h2><a class="button button-outline" href="./index.html?catalog=pilot#find-virksomhed">Find virksomhed</a></div>'+
 (state.inquiries.length?state.inquiries.map(i=>'<article class="card"><div class="row"><h3>'+e(i.title)+'</h3><span class="pill">'+e(statusLabel(i.status))+'</span></div><p>Til: <strong>'+e(i.recipient_name)+'</strong> · '+e(i.city)+'</p><small>'+e(date(i.created_at))+'</small><p class="pilot-description">'+e(i.description)+'</p>'+
 (i.status==='open'?startMessageButton('inquiry',i.id,null,'Skriv til virksomheden')+customerQuotePanel('inquiry',i.id):'')+(i.status!=='closed'?'<button type="button" class="button button-outline" data-close-inquiry="'+e(i.id)+'">Luk forespørgslen</button>':state.deleteInquiryId===i.id?'<div class="notice"><strong>Slet forespørgslen og kontaktoplysninger permanent?</strong><p>Virksomheden kan allerede ikke længere se den lukkede forespørgsel.</p><div class="row"><button class="button button-outline" type="button" data-cancel-delete-inquiry>Fortryd</button><button class="button danger" type="button" data-confirm-delete-inquiry="'+e(i.id)+'">Bekræft sletning</button></div></div>':'<button type="button" class="button button-outline" data-request-delete-inquiry="'+e(i.id)+'">Slet lukket forespørgsel</button>')+'</article>').join(''):empty('Du har endnu ingen direkte forespørgsler.'));
}
const COMPANY_TABS={overview:'Overblik',inquiries:'Henvendelser',jobs:'Kundeopgaver',messages:'Beskeder',tenders:'Udbud',profile:'Min profil',subscription:'Abonnement',feedback:'Feedback'};
function companyTabButton(tab,label,extra='button-outline'){
 return '<button type="button" class="button '+extra+'" data-company-tab="'+tab+'">'+e(label||COMPANY_TABS[tab])+'</button>';
}
const companyStage=(kind,id)=>state.leadStages?.get(leadKey(kind,id))||'new';
function stageForm(kind,id){
 if(!state.leadStages)return '<small>Arbejdsstatus kunne ikke hentes. Opdatér før du ændrer den.</small>';
 const stage=companyStage(kind,id);
 return '<form class="lead-stage-form" data-lead-stage="'+kind+'" data-source-id="'+e(id)+'"><label class="field"><span>Din arbejdsstatus</span><select name="stage" required>'+Object.entries(LEAD_STAGES).map(([k,v])=>'<option value="'+k+'" '+(k===stage?'selected':'')+'>'+e(v)+'</option>').join('')+'</select></label><button class="button button-outline" type="submit">Gem status</button></form>';
}
function companyFilter(tab){
 const f=state.companyFilters[tab];
 const stages=tab==='tenders'||!state.leadStages?'':'<label class="field"><span>Arbejdsstatus</span><select name="stage"><option value="all">Alle statusser</option>'+Object.entries(LEAD_STAGES).map(([k,v])=>'<option value="'+k+'" '+(k===f.stage?'selected':'')+'>'+e(v)+'</option>').join('')+'</select></label>';
 return '<form class="card company-filter" data-company-filter="'+tab+'"><label class="field"><span>Søg</span>'+input('search',f.search,'search','maxlength="160" placeholder="Opgave, by eller nøgleord"')+'</label>'+stages+'<button type="submit" class="button">Søg</button><button type="button" class="button button-outline" data-reset-company-filter="'+tab+'">Nulstil</button></form>';
}
function companyLeadCard(kind,j){
 const inquiry=kind==='inquiry',c=(inquiry?state.inquiryContacts:state.contacts).get(j.id),tel=c&&safeTel(c.phone),mail=c&&safeMail(c.email);
 const stage=companyStage(kind,j.id);
 return '<article class="card company-lead"><div class="row"><span class="opportunity-label">'+(inquiry?'Direkte forespørgsel':'Åben prøveopgave')+'</span>'+(state.leadStages?'<span class="pill lead-stage" data-stage="'+stage+'">'+e(LEAD_STAGES[stage])+'</span>':'')+'</div><h3>'+e(j.title)+'</h3><div class="company-lead-meta"><span>'+e(inquiry?j.city:[formatBranch(j.industry),j.city].filter(Boolean).join(' · '))+'</span><small>'+e(date(j.created_at))+'</small></div><p class="pilot-description">'+e(j.description)+'</p>'+
 (c?'<div class="notice company-contact"><strong>'+ (inquiry?'Kontakt til forespørgsel':'Kontaktoplysninger')+'</strong><p>'+(tel?'<a href="'+e(tel)+'">'+e(c.phone)+'</a>':'Telefon ikke tilgængelig')+'</p>'+(mail?'<p><a href="'+e(mail)+'">'+e(c.email)+'</a></p>':'')+'<small>Kontakt kun om denne '+(inquiry?'forespørgsel':'opgave')+'.</small><button type="button" class="button button-quiet" data-hide-company-contact="'+kind+'" data-source-id="'+e(j.id)+'">Skjul kontakt</button></div>':'<button type="button" class="button button-outline" '+(inquiry?'data-inquiry-contact':'data-contact')+'="'+e(j.id)+'">'+(inquiry?'Vis kontakt til forespørgsel':'Vis kontakt')+'</button>')+(inquiry?startMessageButton('inquiry',j.id,null,'Skriv til kunden'):'')+stageForm(kind,j.id)+companyQuotePanel(kind,j.id)+'</article>';
}
function companyLeads(tab){
 const inquiry=tab==='inquiries',kind=inquiry?'inquiry':'job',all=inquiry?state.inquiries:state.jobs;
 const title=inquiry?'Direkte kundehenvendelser':'Relevante kundeopgaver';
 const intro=inquiry?'Kun forespørgsler sendt direkte til din virksomhed.':'Åbne opgaver i din godkendte branche, hvor privatkunden har givet kontaktaccept.';
 if(!state.overview?.active)return '<section class="card company-section"><h2>'+title+'</h2><p>'+e(intro)+'</p>'+empty(inquiry?'Direkte kundehenvendelser kræver godkendt virksomhedsprofil og aktiv adgang.':'Du får adgang til opgaver, når din virksomhedsprofil er godkendt og din prøveperiode er aktiv.')+'</section>';
 const rows=filterCompanyLeads(all,kind,state.leadStages||new Map(),state.leadStages?state.companyFilters[tab]:{...state.companyFilters[tab],stage:'all'});
 return '<section class="company-section"><h2>'+title+'</h2><p>'+e(intro)+' Din arbejdsstatus er kun synlig for din virksomhed; den sender ikke en besked til kunden.</p>'+companyFilter(tab)+
 '<p class="small">'+rows.length+' af '+all.length+' viste '+(inquiry?'henvendelser':'opgaver')+(all.length===100?' · Seneste 100':'')+'</p>'+
 (rows.length?rows.map(j=>companyLeadCard(kind,j)).join(''):empty(all.length?'Ingen resultater matcher din søgning.':inquiry?'Ingen direkte kundehenvendelser endnu.':'Ingen åbne prøveopgaver matcher din branche endnu.'))+'</section>';
}
function companyTenders(){
 const all=state.tenders,rows=filterCompanyTenders(all,state.companyFilters.tenders.search);
 return '<section class="company-section"><h2>Offentlige udbud · TED</h2><p>Gennemgåede, åbne udbud i din branche. Frist og originalt udbud fremgår af kilden.</p>'+
 (state.overview?.active?companyFilter('tenders')+'<p class="small">'+rows.length+' af '+all.length+' viste udbud'+(all.length===100?' · Seneste 100':'')+'</p>':'')+
 (rows.length?rows.map(t=>{const url=safeTed(t.source_url);return '<article class="card company-lead"><span class="opportunity-label">Gennemgået TED-udbud</span><h3>'+e(t.title)+'</h3><p>'+e(t.authority)+' · '+e(t.geography)+'</p><p class="pilot-description">'+e(t.description)+'</p><small>Frist: '+e(date(t.deadline))+'</small>'+(url?'<a class="button button-outline" href="'+e(url)+'" target="_blank" rel="noopener noreferrer">Se originalt udbud på TED</a>':'')+'</article>'}).join(''):empty(state.overview?.active?(all.length?'Ingen udbud matcher din søgning.':'Ingen gennemgåede åbne udbud i din branche endnu.'):'Udbud kræver en godkendt aktiv virksomhedsprofil.'))+'</section>';
}
function personNav(){
 return '<nav class="person-nav" aria-label="Privatkundekonto">'+[['overview','Mine opgaver'],['messages','Beskeder'],['feedback','Feedback']].map(([id,label])=>'<button type="button" class="company-nav-item" data-person-tab="'+id+'" '+(state.personTab===id?'aria-current="page"':'')+'>'+e(label)+(id==='messages'?messageBadge(state.messageThreads):'')+'</button>').join('')+'</nav>';
}
function activeMessageTab(){return state.profile?.account_type==='company'?state.companyTab==='messages':state.profile?.account_type==='person'&&state.personTab==='messages'}
function inboxSection(){
 return renderInbox({threads:state.messageThreads,selected:state.selectedThread,messages:state.threadMessages,hasOlder:state.hasOlderMessages,draft:state.messageDrafts.get(state.selectedThread)?.body,isCompany:state.profile?.account_type==='company',active:state.overview?.active});
}
function clientPage(){
 const d=state.jobDraft||{},header='<div class="content pilot-content"><div class="section-heading"><small>PRIVATKUNDE · PILOT</small><h1>Hej '+e(state.profile.display_name)+'!</h1><p>Opret en prøveopgave, sammenlign prisforslag, og markér den virksomhed, du er interesseret i.</p></div>'+statusText(state)+personNav();
 if(state.personTab==='messages')return header+inboxSection()+accountFooter()+'</div>';
 if(state.personTab==='feedback')return header+feedbackView(state.feedback,state.feedbackDraft)+accountFooter()+'</div>';
 return header+inquiryForm()+customerInquiries()+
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
 (state.jobs.length?state.jobs.map(j=>'<article class="card"><div class="row"><h3>'+e(j.title)+'</h3><span class="pill">'+e(statusLabel(j.status))+'</span></div><p>'+e(formatBranch(j.industry))+' · '+e(j.city)+'</p><small>'+e(date(j.created_at))+'</small><p class="pilot-description">'+e(j.description)+'</p>'+(j.status==='published'?customerQuotePanel('job',j.id):'')+(j.status!=='closed'?'<button type="button" class="button button-outline" data-close="'+e(j.id)+'">Luk opgaven</button>':state.deleteId===j.id?'<div class="notice"><strong>Slet opgave og kontakt permanent?</strong><p>Opgaven er allerede lukket. Den og dens kontaktoplysninger vil blive fjernet fra pilotdatabasen.</p><div class="row"><button class="button button-outline" type="button" data-delete-cancel>Fortryd</button><button class="button danger" type="button" data-delete-confirm="'+e(j.id)+'">Bekræft sletning</button></div></div>':'<button type="button" class="button button-outline" data-delete-request="'+e(j.id)+'">Slet lukket opgave</button>')+'</article>').join(''):empty('Du har endnu ingen prøveopgaver.'))+
 accountFooter()+'</div>';
}
function listingForm(){
 const saved=state.listing||{},l={...saved,...(state.companyDraft||{})};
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
 (saved.id&&saved.public_contact_consent?'<button class="button button-outline full" data-withdraw="'+e(l.id)+'" type="button">Fjern samtykke og skjul profil</button>':'')+'</section>';
}
function companyAccess(){
 const o=state.overview;
 return o?.active?'Aktiv prøveadgang':state.listing?.approved?'Adgang ikke aktiv':state.listing?'Afventer godkendelse':'Opret din virksomhedsprofil';
}
function subscriptionView(){
 const s=state.subscription,o=state.overview;
 if(!s)return '<section class="card company-section"><h2>Mit abonnement</h2><p>Abonnementsstatus kunne ikke hentes. Opdatér, før du lægger oplysningerne til grund.</p></section>';
 const summary=s.plan_name?'<div class="company-subscription-price"><strong>'+e(s.plan_name)+'</strong><span>'+e(formatMoney(s.monthly_amount_ore))+' / md. ekskl. moms</span></div>':'<div class="company-subscription-price"><strong>Intet betalt abonnement</strong><span>'+e(billingLabel(s.billing_status))+'</span></div>';
 return '<section class="company-section"><h2>Mit abonnement</h2><div class="card company-plan"><div><span class="pill">'+e(billingLabel(s.billing_status))+'</span>'+summary+'</div><dl class="company-facts"><div><dt>Adgang til platformen</dt><dd>'+e(companyAccess())+'</dd></div><div><dt>Prøveadgang til</dt><dd>'+ (o?.accessUntil?e(date(new Date(o.accessUntil).toISOString())):'Ingen aktiv periode')+'</dd></div><div><dt>Betalt periode til</dt><dd>'+ (s.paid_until?e(date(s.paid_until)):'Ikke registreret')+'</dd></div></dl>'+
 '<div class="notice"><strong>'+(!s.processor_connected?'Betalingsløsning ikke tilkoblet':'Betalingsoversigt')+'</strong><p>'+(!s.processor_connected?'Der opkræves ikke penge i piloten. Du kan ikke købe, ændre eller opsige et abonnement her endnu.':'Her vises kun din registrerede abonnementsstatus. Administration af betaling er endnu ikke tilgængelig her.')+'</p></div></div>'+
 (s.launch_price_ore!==null?'<article class="card company-launch"><div><h3>Introduktionspakken</h3><p>Planlagt til lanceringen. Virksomhedsprofil, direkte henvendelser og relevante kundeopgaver.</p></div><strong>'+e(formatMoney(s.launch_price_ore))+' <small>/ md. ekskl. moms</small></strong></article>':'')+'</section>';
}
function companyOverview(){
 const o=state.overview,s=state.subscription;
 const active=o?.active;
 let next;
 if(!state.listing?.id)next='<h2>Opret din virksomhedsprofil</h2><p>Udfyld virksomhedens oplysninger og send profilen til gennemgang. Derefter kan den blive synlig i kataloget.</p>'+companyTabButton('profile','Opret virksomhedsprofil','');
 else if(!active)next='<h2>'+e(state.review?reviewLabel(state.review.review_status):companyAccess())+'</h2><p>'+e(state.review?.reason_code?reasonLabel(state.review.reason_code):'Din virksomhedsprofil skal være godkendt med aktiv adgang, før du kan modtage kundehenvendelser.')+'</p>'+companyTabButton('profile','Se din profil');
 else next='<h2>Din profil er synlig</h2><p>Find relevante opgaver og direkte tilbudsforespørgsler fra privatkunder.</p>'+companyTabButton('inquiries','Se henvendelser','');
 const stages=state.leadStages;
 const progress=active&&stages?'<section class="card company-progress"><h2>Din opfølgning</h2><p>Arbejdsstatus på de åbne opgaver og henvendelser, der vises i kontrolpanelet.</p><div class="company-progress-grid">'+Object.entries(LEAD_STAGES).map(([stage,label])=>{const count=[...state.jobs.map(j=>companyStage('job',j.id)),...state.inquiries.map(i=>companyStage('inquiry',i.id))].filter(x=>x===stage).length;return '<div><span class="pill lead-stage" data-stage="'+stage+'">'+e(label)+'</span><strong>'+fullNumber(count)+'</strong></div>'}).join('')+'</div></section>':'';
 return '<section class="card company-overview-callout"><div>'+next+'</div>'+(active&&state.listing?.id?'<a class="button button-outline" href="./index.html?catalog=pilot#find-virksomhed">Se pilotkatalog</a>':'')+'</section>'+progress+
 '<div class="company-quick-grid">'+
 [['inquiries','Direkte henvendelser','Følg op på forespørgsler fra privatkunder.'],['jobs','Relevante kundeopgaver','Find og markér opgaver i din branche.'],['tenders','Offentlige udbud',fullNumber(state.tenders.length)+' gennemgåede TED-udbud på listen.'],['messages','Beskeder','Følg op på dine samtaler med privatkunder.']].map(([tab,title,desc])=>'<article class="card company-quick"><h3>'+e(title)+'</h3><p>'+e(desc)+'</p>'+companyTabButton(tab,'Åbn '+COMPANY_TABS[tab].toLocaleLowerCase('da-DK'))+'</article>').join('')+'</div>'+
 '<section class="card company-overview-callout"><div><h2>Abonnement</h2><p>'+e(s?billingLabel(s.billing_status):'Status kunne ikke hentes')+(s?.plan_name?' · '+e(s.plan_name):'')+'</p><small>'+ (o?.accessUntil?'Prøveadgang til '+e(date(new Date(o.accessUntil).toISOString())):'14 dage efter manuel godkendelse. Ingen betaling i piloten.')+'</small></div>'+companyTabButton('subscription','Se abonnement')+'</section>';
}
function companyPage(){
 const o=state.overview;
 const tab=Object.hasOwn(COMPANY_TABS,state.companyTab)?state.companyTab:'overview';
 const content=({overview:companyOverview,inquiries:()=>companyLeads('inquiries'),jobs:()=>companyLeads('jobs'),messages:inboxSection,tenders:companyTenders,profile:listingForm,subscription:subscriptionView,feedback:()=>feedbackView(state.feedback,state.feedbackDraft)})[tab]();
 return '<div class="content pilot-content company-workspace"><div class="company-header"><div class="section-heading"><small>VIRKSOMHEDSPORTAL · PILOT</small><h1>Hej '+e(state.profile.display_name)+'!</h1><p>'+e(state.listing?.company_name||'Din virksomhed')+(state.listing?.city?' · '+e(state.listing.city):'')+'</p></div><div class="company-header-actions"><span class="pill">'+e(companyAccess())+'</span><button class="button button-outline" data-refresh type="button">Opdater</button><button class="button button-outline" data-signout type="button">Log ud</button></div></div>'+statusText(state)+
 (state.targetId?'<div class="notice">Direkte tilbudsforespørgsler kræver en privatkundekonto. Log ud for at skifte konto, eller fortsæt som virksomhed.</div>':'')+
 '<nav class="company-nav" aria-label="Virksomhedskontrolpanel">'+Object.entries(COMPANY_TABS).map(([id,label])=>'<button type="button" class="company-nav-item" data-company-tab="'+id+'" '+(tab===id?'aria-current="page"':'')+'>'+e(label)+(id==='messages'?messageBadge(state.messageThreads):'')+'</button>').join('')+'</nav>'+
 '<div class="metrics pilot-metrics"><article class="card metric"><small>Åbne direkte henvendelser</small><strong>'+fullNumber(state.inquiryCount)+'</strong></article><article class="card metric"><small>Relevante åbne opgaver</small><strong>'+fullNumber(o?.relevantJobs??0)+'</strong></article><article class="card metric"><small>Adgang</small><strong class="pilot-access">'+e(companyAccess())+'</strong><small>'+ (o?.accessUntil?e(date(new Date(o.accessUntil).toISOString())):'Ingen aktiv periode')+'</small></article></div>'+
 content+'<div class="company-footer"><small>'+e(state.user?.email||'')+'</small></div></div>';
}
function render(){
 main.innerHTML= !state.user?authPage():!state.profile?onboarding():state.profile.account_type==='company'?companyPage():clientPage();
 if(state.scrollMessages&&activeMessageTab()){
  const history=main.querySelector('.message-history');if(history)history.scrollTop=history.scrollHeight;
  state.scrollMessages=false;
 }
}
function updateStatus(){
 const el=document.getElementById('pilot-status');if(el)el.textContent=state.error||state.notice||'';
}
function clearSelection({removeDraft=false}={}){
 if(removeDraft&&state.selectedThread)state.messageDrafts.delete(state.selectedThread);
 state.selectedThread=null;state.threadMessages=null;state.hasOlderMessages=false;state.scrollMessages=false;
}
function clearInbox(){++inboxEpoch;clearSelection();state.messageThreads=null;state.messageDrafts.clear()}
async function inboxRows(){
 try{return await client.messageInbox()}catch(err){if(err.code==='AUTH')throw err;return null}
}
function adoptInbox(rows){
 state.messageThreads=rows;
 if(rows){
  const valid=new Set(rows.map(t=>t.thread_id));
  for(const id of state.messageDrafts.keys())if(!valid.has(id))state.messageDrafts.delete(id);
  if(state.selectedThread&&!valid.has(state.selectedThread))clearSelection({removeDraft:true});
 }else{state.threadMessages=null;state.hasOlderMessages=false}
}
async function loadInbox({reloadSelection=false}={}){
 const version=++inboxEpoch;
 if(state.profile?.account_type==='company'&&!state.overview?.active){clearInbox();return}
 const ticket=renderEpoch,rows=await inboxRows();
 if(ticket!==renderEpoch)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
 if(version!==inboxEpoch||state.profile?.account_type==='company'&&!state.overview?.active)return;
 adoptInbox(rows);
 if(reloadSelection&&rows&&state.selectedThread&&activeMessageTab())await loadSelectedThread();
}
async function loadSelectedThread({older=false}={}){
 const id=state.selectedThread,ticket=renderEpoch;
 if(!id||!state.messageThreads?.some(t=>t.thread_id===id))return;
 const before=older?state.threadMessages?.at(-1)?.message_id:null;
 if(older&&!before)return;
 let page;
 try{page=await client.messagePage(id,before)}catch(err){if(ticket===renderEpoch){state.threadMessages=null;state.hasOlderMessages=false;await loadInbox()}throw err}
 if(ticket!==renderEpoch)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
 if(id!==state.selectedThread)return;
 state.threadMessages=older?mergeMessagePages(state.threadMessages||[],page):page;
 state.hasOlderMessages=page.length===MESSAGE_PAGE_SIZE;
 // Mark only messages that were loaded and displayed in a visible conversation.
 state.scrollMessages=!older;render();
 if(state.busy)main.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=true);
 const unread=incomingUnread(page);
 if(unread.length&&!document.hidden&&activeMessageTab()){
  try{await client.markMessagesRead(id,unread)}
  catch(err){if(err.code==='AUTH')throw err;await loadInbox();throw new PilotError('Beskederne blev hentet, men læsestatus kunne ikke bekræftes. Opdatér indbakken.')}
  if(ticket!==renderEpoch)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
  if(id!==state.selectedThread)return;
  const ids=new Set(unread);state.threadMessages=state.threadMessages.map(m=>ids.has(m.message_id)?{...m,unread:false}:m);
  await loadInbox();
 }
 // The caller's final render also needs the latest page at the bottom.
 state.scrollMessages=!older;
}
let pollingInbox=false;
async function pollInbox(){
 if(pollingInbox||operatorTransferred||!state.user||!state.profile||state.busy||document.hidden||!sessionUsable()||(state.profile.account_type==='company'&&!state.overview?.active))return;
 pollingInbox=true;const ticket=renderEpoch,version=inboxEpoch,old=state.messageThreads;
 try{
  const rows=await inboxRows();
  if(ticket!==renderEpoch||version!==inboxEpoch||state.busy||!state.user||document.hidden||(state.profile?.account_type==='company'&&!state.overview?.active))return;
  const previousSelection=state.selectedThread;
  const changed=JSON.stringify(old)!==JSON.stringify(rows);
  adoptInbox(rows);
  if(activeMessageTab()&&(previousSelection&&!state.selectedThread||!rows||!state.selectedThread&&changed)){render();return}
  const n=unreadCount(rows);
  for(const badge of main.querySelectorAll('[data-unread-badge]')){badge.hidden=!n;badge.textContent=n>99?'99+':String(n);badge.setAttribute('aria-label',n+' ulæste beskeder')}
  const total=main.querySelector('[data-inbox-total]');if(total)total.textContent=!rows?'Indbakken kunne ikke hentes':n?fullNumber(n)+' ulæste beskeder':'Ingen ulæste beskeder';
  const hint=main.querySelector('[data-inbox-refresh-hint]');if(hint&&changed)hint.hidden=false;
 }catch(err){
  if(ticket===renderEpoch&&err.code==='AUTH'&&!state.busy){reset();message('Din session er udløbet. Log ind igen.',true);render()}
 }finally{pollingInbox=false}
}
function activeFeedbackTab(){return state.profile?.account_type==='company'?state.companyTab==='feedback':state.profile?.account_type==='person'&&state.personTab==='feedback'}
async function refreshFeedback(){
 const ticket=renderEpoch;state.feedback=null;
 try{const rows=await client.ownFeedback();if(ticket!==renderEpoch)throw new PilotError('Sessionen er ændret.','AUTH');state.feedback=rows}
 catch(err){if(ticket!==renderEpoch||err.code==='AUTH')throw err;}
 return state.feedback!==null;
}
async function refresh(){
 state.contacts.clear();state.inquiryContacts.clear();state.jobs=[];state.tenders=[];state.inquiries=[];state.inquiryCount=0;state.deleteId=null;state.deleteInquiryId=null;state.overview=null;state.review=null;state.leadStages=null;state.subscription=null;state.quotes=null;state.messageThreads=null;state.threadMessages=null;state.hasOlderMessages=false;
 if(state.profile?.account_type==='company'){
  const ticket=renderEpoch;
  const [listing,overview,jobs,tenders,inquiries,inquiryCount,review,stages,subscription,quotes]=await Promise.all([client.getCompany(),client.dashboard(),client.relevantJobs(),client.tenders(),client.companyInquiries(),client.inquiryCount(),client.listingReview(),client.companyLeadStages().catch(err=>{if(err.code==='AUTH')throw err;return null}),client.companySubscription().catch(err=>{if(err.code==='AUTH')throw err;return null}),client.companyQuotes().catch(err=>{if(err.code==='AUTH')throw err;return null})]);
  if(ticket!==renderEpoch)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
  state.listing=listing;state.overview=overview?normalizeCompanyDashboard([overview]):null;state.review=review;state.subscription=subscription;
  if(state.overview?.active){state.jobs=jobs;state.tenders=tenders;state.inquiries=inquiries;state.inquiryCount=inquiryCount;state.leadStages=stages;state.quotes=quotes}else{state.quoteDrafts.clear();clearInbox()}
 }else if(state.profile?.account_type==='person'){
  const ticket=renderEpoch,[jobs,inquiries,quotes]=await Promise.all([client.myJobs(),client.myInquiries(),client.customerQuotes().catch(err=>{if(err.code==='AUTH')throw err;return null})]);if(ticket!==renderEpoch)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');state.jobs=jobs;state.inquiries=inquiries;state.quotes=quotes;
  await reloadTarget();
 }
 if(state.profile)await loadInbox({reloadSelection:true});
 if(activeFeedbackTab())await refreshFeedback();
}
async function reloadTarget(){
 if(!state.targetId||state.profile?.account_type!=='person')return;
 const id=state.targetId,ticket=renderEpoch;state.target=null;state.targetStatus='loading';
 try{const t=await client.targetListing(id);if(ticket===renderEpoch&&id===state.targetId){state.target=t;state.targetStatus='ready'}}
 catch{if(ticket===renderEpoch&&id===state.targetId)state.targetStatus='error'}

}
function sessionUsable(){
 if(operatorTransferred||!state.user)return true;
 const now=Date.now(),expiry=client.sessionExpiresAt();
 if(!expiry||expiry<=now){void client.signOut();reset();message('Din session er udløbet. Log ind igen.',true);render();return false}
 if(state.profile?.account_type==='company'){
  if(state.overview?.active&&state.overview.accessUntil<=now){
   state.overview={...state.overview,active:false,relevantJobs:0};state.jobs=[];state.tenders=[];state.inquiries=[];state.inquiryCount=0;state.leadStages=null;state.quotes=null;state.quoteDrafts.clear();clearInbox();
   state.contacts.clear();state.inquiryContacts.clear();message('Prøveadgangen er udløbet. Opdatér status.');render();return false;
  }else if(state.contactExpiresAt&&state.contactExpiresAt<=now&&(state.contacts.size||state.inquiryContacts.size)){
   state.contacts.clear();state.inquiryContacts.clear();state.contactExpiresAt=0;render();
  }
 }
 return true;
}
function message(text,error=false){state.error=error?text:'';state.notice=error?'':text}
function formData(form){return Object.fromEntries(new FormData(form))}
async function run(action,{rerender=true}={}){
 if(state.busy||!sessionUsable())return;state.busy=true;message('Arbejder…');updateStatus();const ticket=renderEpoch;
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
 if(form.id==='feedback-form'){state.feedbackDraft=formData(form);return}
 if(form.id==='message-form'&&state.selectedThread){
  const d=formData(form),prev=state.messageDrafts.get(state.selectedThread);
  state.messageDrafts.set(state.selectedThread,{...prev,body:d.body});return;
 }
 if(form.dataset.quoteForm&&state.quotes){
  const kind=form.dataset.quoteForm,id=form.dataset.sourceId,d=formData(form),q=quotesFor(state.quotes,kind,id)[0];
  state.quoteDrafts.set(leadKey(kind,id),{price:d.price,note:d.note,version:q?.version||null});return;
 }
 if(form.id==='company-form'){const d=formData(form);d.public_contact_consent=d.public_contact_consent==='on';state.companyDraft=d;return}
 if(form.id==='publish-form'||form.id==='inquiry-form'){
  const d=formData(form);d.consent=d.consent==='on';
  if(form.id==='publish-form')state.jobDraft=d;else state.inquiryDraft=d;
 }
});
main.addEventListener('submit',ev=>{
 ev.preventDefault();const form=ev.target;if(!(form instanceof HTMLFormElement)||state.busy||!sessionUsable())return;
 const d=formData(form);
 if(form.id==='feedback-form'&&activeFeedbackTab()){
  state.feedbackDraft={category:d.category,body:d.body};
  void run(async()=>{
   let clean;try{clean=validateFeedback(d.category,d.body)}catch(err){throw new PilotError(err.message,'VALIDATION')}
   const fingerprint=JSON.stringify(clean);
   if(state.feedbackPending?.fingerprint!==fingerprint)state.feedbackPending={id:crypto.randomUUID(),fingerprint};
   await client.submitFeedback(state.feedbackPending.id,clean.category,clean.body);
   state.feedbackDraft={};state.feedbackPending=null;
   const ok=await refreshFeedback();message(ok?'Tak! Din feedback er sendt til administrationen.':'Feedback er sendt, men listen kunne ikke hentes. Opdatér.',!ok);
  });return;
 }
 if(form.id==='message-form'&&activeMessageTab()&&state.selectedThread&&state.threadMessages!==null){
  const id=state.selectedThread,raw=d.body,previous=state.messageDrafts.get(id)||{};
  state.messageDrafts.set(id,{...previous,body:raw});
  void run(async()=>{
   let clean;try{clean=validateMessage(id,previous.requestId||crypto.randomUUID(),raw)}catch(err){throw new PilotError(err.message,'VALIDATION')}
   const requestId=previous.fingerprint===clean&&previous.requestId?previous.requestId:crypto.randomUUID();
   state.messageDrafts.set(id,{body:raw,fingerprint:clean,requestId});
   try{await client.sendMessage(id,requestId,clean)}catch(err){
    if(err.code==='AUTH'||err.code==='VALIDATION')throw err;
    await loadInbox({reloadSelection:true});
    throw new PilotError('Beskeden kunne ikke bekræftes. Samme kladde kan forsøges igen uden dublet.');
   }
   state.messageDrafts.delete(id);await loadInbox({reloadSelection:true});message('Beskeden er sendt i KundeRadar.');
  });return;
 }
 if(form.id==='invite-activate-form'){
  form.elements.code.value='';form.elements.password.value='';form.elements.passwordConfirm.value='';
  void run(async()=>{
   const result=await client.activatePilotInvite({email:d.email,code:d.code,password:d.password,passwordConfirm:d.passwordConfirm});
   state.mode='signin';
   message(result==='created'?'Pilotkontoen er oprettet. Log ind med din e-mail og den adgangskode, du valgte.':result==='existing'?'Der findes allerede en konto til invitationen. Log ind med den eksisterende adgangskode, og indløs koden.':'Log ind med den valgte adgangskode. Hvis kontoen mangler en pilotprofil, indløs invitationskoden efter login.');
  });return;
 }
 if(form.id==='invite-redeem-form'){
  form.elements.code.value='';
  if(!state.user||state.profile)return;
  void run(async()=>{
   await client.redeemPilotInvite(d.code);const profile=await client.getProfile();
   if(!['company','person'].includes(profile?.account_type))throw new PilotError('Pilotkontoen kunne ikke bekræftes. Log ind igen.','AUTH');
   state.profile=profile;state.legacyProfileAllowed=false;await refresh();message(profile.account_type==='company'?'Invitationen er indløst. Udfyld din virksomhedsprofil.':'Invitationen er indløst. Du kan nu oprette kundeopgaver.');
  });return;
 }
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
    const profile=await client.getProfile();state.user=u;state.profile=profile;if(profile)await refresh();else state.legacyProfileAllowed=await client.legacyPrivateProfileAllowed();message('Du er logget ind.');
   }catch(err){client.clear();state.user=null;state.profile=null;state.jobs=[];throw err}
  });return
 }
 if(form.id==='profile-form'&&state.legacyProfileAllowed){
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
 if(form.dataset.companyFilter&&state.profile?.account_type==='company'){
  const tab=form.dataset.companyFilter;if(tab!==state.companyTab||!Object.hasOwn(state.companyFilters,tab))return;
  const q=String(d.search||'').trim().slice(0,160);
  state.companyFilters[tab]={search:q,...(tab==='tenders'?{}:{stage:d.stage==='all'||Object.hasOwn(LEAD_STAGES,d.stage)?d.stage:'all'})};
  state.contacts.clear();state.inquiryContacts.clear();render();return;
 }
 if(form.dataset.quoteForm&&state.profile?.account_type==='company'){
  const kind=form.dataset.quoteForm,id=form.dataset.sourceId,rows=kind==='job'?state.jobs:kind==='inquiry'?state.inquiries:[];
  if(!state.overview?.active||!state.quotes||!rows.some(r=>r.id===id))return;
  const q=quotesFor(state.quotes,kind,id)[0],key=leadKey(kind,id);
  state.quoteDrafts.set(key,{price:d.price,note:d.note,version:q?.version||null});
  void run(async()=>{
   try{await client.saveQuote(kind,id,d.price,d.note,q?.version||null)}
   catch(err){if(err.code==='API'||err.code==='NETWORK'){await refresh();err.message='Prisforslaget kunne ikke bekræftes. Kontrollér den gemte pris før nyt forsøg.'}throw err}
   state.quoteDrafts.delete(key);await refresh();message('Prisforslaget er gemt og sendt til kunden i piloten.');
  });return;
 }
 if(form.dataset.leadStage&&state.profile?.account_type==='company'){
  const kind=form.dataset.leadStage,id=form.dataset.sourceId,rows=kind==='job'?state.jobs:kind==='inquiry'?state.inquiries:[];
  if(!state.overview?.active||!state.leadStages||!rows.some(r=>r.id===id)||!Object.hasOwn(LEAD_STAGES,d.stage))return;
  void run(async()=>{
   await client.setLeadStage(kind,id,d.stage);await refresh();message('Arbejdsstatus er gemt.');
  });return;
 }
 if(form.id==='company-form'){
  d.public_contact_consent=d.public_contact_consent==='on';
  // Preserve form on validation/network error instead of losing entered data.
  void run(async()=>{state.listing=await client.saveCompany(d);if(!state.listing)throw new Error('No listing');state.companyDraft=null;await refresh();message('Virksomhedsprofilen er gemt.');render();},{rerender:false});return
 }
});
main.addEventListener('click',ev=>{
 const btn=ev.target.closest('button');if(!btn||state.busy||!sessionUsable())return;
 if(btn.dataset.mode){if(['signin','invite'].includes(btn.dataset.mode)||PILOT_SIGNUP_ENABLED&&btn.dataset.mode==='signup'){state.mode=btn.dataset.mode;message('');render()}return}
 if('signout' in btn.dataset){const close=client.signOut();reset();message('Du er logget ud.');render();const ticket=renderEpoch;void close.then(ok=>{if(!ok&&ticket===renderEpoch&&!state.user){message('Du er logget ud på denne side. Serverens logout kunne ikke bekræftes.');updateStatus()}});return}
 if('feedbackRefresh' in btn.dataset&&activeFeedbackTab()){void run(async()=>{const ok=await refreshFeedback();message(ok?'Feedback er opdateret.':'Feedback kunne ikke hentes.',!ok)});return}
 if(btn.dataset.personTab&&state.profile?.account_type==='person'){
  const tab=btn.dataset.personTab;if(!['overview','messages','feedback'].includes(tab)||tab===state.personTab)return;
  state.personTab=tab;if(tab!=='messages')clearSelection();render();
  void run(async()=>{await refresh();message('')});return;
 }
 if(btn.dataset.startChat&&state.profile){
  const kind=btn.dataset.startChat,source=btn.dataset.sourceId,quote=btn.dataset.quoteId||null;
  const isCompany=state.profile.account_type==='company';
  const rows=kind==='job'?state.jobs:kind==='inquiry'?state.inquiries:[];
  if(!rows.some(r=>r.id===source&&(kind==='job'?(!r.status||r.status==='published'):(!r.status||r.status==='open')))||isCompany&&!state.overview?.active)return;
  if(kind==='job'&&!state.quotes?.some(q=>q.quote_id===quote&&q.source_id===source&&q.kind==='job'))return;
  void run(async()=>{
   const id=await client.startMessageThread(kind,source,quote);
   if(isCompany)state.companyTab='messages';else state.personTab='messages';
   state.contacts.clear();state.inquiryContacts.clear();state.selectedThread=id;state.threadMessages=null;
   await loadInbox({reloadSelection:true});if(state.selectedThread!==id)message('Samtalen er ikke længere tilgængelig.',true);
  });return;
 }
 if(btn.dataset.openThread&&activeMessageTab()){
  const id=btn.dataset.openThread;
  if(!state.messageThreads?.some(t=>t.thread_id===id))return;
  void run(async()=>{state.selectedThread=id;state.threadMessages=null;await loadSelectedThread()});return;
 }
 if('inboxRefresh' in btn.dataset&&activeMessageTab()){
  void run(async()=>{await loadInbox({reloadSelection:true});message('Indbakken er opdateret.')});return;
 }
 if('olderMessages' in btn.dataset&&activeMessageTab()&&state.hasOlderMessages){
  void run(async()=>{await loadSelectedThread({older:true})});return;
 }
 if(btn.dataset.companyTab&&state.profile?.account_type==='company'){
  const tab=btn.dataset.companyTab;if(!Object.hasOwn(COMPANY_TABS,tab)||tab===state.companyTab)return;
  state.companyTab=tab;state.contacts.clear();state.inquiryContacts.clear();if(tab!=='messages')clearSelection();render();
  void run(async()=>{await refresh();message('')});return;
 }
 if(btn.dataset.resetCompanyFilter&&state.profile?.account_type==='company'){
  const tab=btn.dataset.resetCompanyFilter;if(tab!==state.companyTab||!Object.hasOwn(state.companyFilters,tab))return;
  state.companyFilters[tab]={search:'',...(tab==='tenders'?{}:{stage:'all'})};state.contacts.clear();state.inquiryContacts.clear();render();return;
 }
 if(btn.dataset.hideCompanyContact){(btn.dataset.hideCompanyContact==='inquiry'?state.inquiryContacts:state.contacts).delete(btn.dataset.sourceId);render();return}
 if('refresh' in btn.dataset){if(state.profile?.account_type==='company'){state.contacts.clear();state.inquiryContacts.clear();render()}void run(async()=>{await refresh();message('Opdateret.');});return}
 if(btn.dataset.quoteChoice&&state.profile?.account_type==='person'){
  const q=state.quotes?.find(x=>x.quote_id===btn.dataset.quoteChoice),interested=btn.dataset.quoteInterest==='true';
  if(!q||q.interested===interested)return;
  void run(async()=>{
   try{await client.chooseQuote(q,interested)}catch(err){if(err.code!=='AUTH'){await refresh();err.message='Interessen kunne ikke bekræftes. Prisforslaget kan være ændret. Kontrollér den opdaterede liste.'}throw err}
   await refresh();message(interested?'Interesse markeret. Ingen aftale er indgået.':'Din interesse er fjernet.');
  });return;
 }
 if(btn.dataset.withdrawQuote&&state.profile?.account_type==='company'){
  const q=state.quotes?.find(x=>x.quote_id===btn.dataset.withdrawQuote);
  if(!q||!state.overview?.active)return;
  void run(async()=>{
   try{await client.withdrawQuote(q)}catch(err){if(err.code!=='AUTH')await refresh();throw err}
   state.quoteDrafts.delete(leadKey(q.kind,q.source_id));await refresh();message('Prisforslaget er trukket tilbage.');
  });return;
 }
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
 if(btn.dataset.inquiryContact){void run(async()=>{const val=await client.inquiryContact(btn.dataset.inquiryContact);if(!val){await refresh();message('Kontaktoplysninger er ikke længere tilgængelige.');return}state.inquiryContacts.set(btn.dataset.inquiryContact,val);state.contactExpiresAt=Date.now()+120000;message('Kontaktoplysninger hentet.');});return}
 if(btn.dataset.withdraw){void run(async()=>{await client.withdrawCompany(btn.dataset.withdraw);state.companyDraft=null;await refresh();message('Kontaktaccept fjernet, og profilen er skjult.');});return}
 if(btn.dataset.contact){void run(async()=>{const val=await client.contact(btn.dataset.contact);if(!val){await refresh();message('Kontaktoplysninger er ikke længere tilgængelige.');return}state.contacts.set(btn.dataset.contact,val);state.contactExpiresAt=Date.now()+120000;message('Kontaktoplysninger hentet.');});}
});
// Never retain authenticated content in the browser's back/forward cache or capture
// a URL fragment containing auth callback tokens. Use password login again.
if(/(?:access_token|refresh_token|error_description|code)=/i.test(location.hash)){history.replaceState(null,'',location.pathname);message('Vend tilbage til login efter mailbekræftelse.')}
document.querySelector('.skip')?.addEventListener('click',ev=>{ev.preventDefault();main.focus();main.scrollIntoView()});
window.setInterval(sessionUsable,5000);
window.setInterval(pollInbox,30000);
window.addEventListener('focus',()=>{if(sessionUsable())void pollInbox()});
document.addEventListener('visibilitychange',()=>{if(sessionUsable()&&!document.hidden)void pollInbox()});
window.addEventListener('pagehide',()=>{if(!operatorTransferred){client.clear();reset();render()}});
window.addEventListener('pageshow',ev=>{if(ev.persisted&&!operatorTransferred){client.clear();reset();render()}});
render();
