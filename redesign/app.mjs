import {BRANCHES,FEATURED,BUDGETS,SORTS,PILOT_SORTS,DEFAULT_FILTERS,DEMO_FIRMS,escapeHTML as e,filterFirms,fullNumber,safeWebsite,safeMail,safeTel,fetchPublicDirectory,fetchPublicListing,isListingId,validateDraft,routeFromHash} from './model.mjs';
const main=document.getElementById('main-content');
// Verified schema in the isolated pilot project. Never write to production.
const ENRICHED_DIRECTORY_ENABLED=true;
const shapes={
 radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 20 4M12 3v2M3 12h2"/><circle cx="12" cy="12" r="1"/>',
 hammer:'<path d="m15 12-8.5 8.5-3-3L12 9m2-5 2-2 6 6-2 2-2-2-3 3-5-5 3-3z"/>',
 wrench:'<path d="M14.7 6.3a5 5 0 0 0-6.4 6.4L3 18l3 3 5.3-5.3a5 5 0 0 0 6.4-6.4l-3.4 3.4-3-3 3.4-3.4Z"/>',
 car:'<path d="m5 7 2-3h10l2 3 2 5v6h-3v-2H6v2H3v-6l2-5Zm0 5h14m-12 0v1m10-1v1"/>',
 zap:'<path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/>',
 paint:'<rect x="3" y="3" width="14" height="7" rx="1"/><path d="M17 6h3v7h-8v4"/><rect x="10" y="17" width="4" height="5" rx="1"/>',
 hardhat:'<path d="M4 16v-3a8 8 0 0 1 5-7m6 0a8 8 0 0 1 5 7v3M9 10V4h6v6M3 16h18v4H3z"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
 list:'<path d="M9 6h12M9 12h12M9 18h12M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',
 messages:'<path d="M20 11a7 7 0 0 1-7 7H6l-4 3 1-6a7 7 0 0 1 5-12h5a7 7 0 0 1 7 7zM20 6a5 5 0 0 1 1 9l1 4-4-2"/>',
 arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
 back:'<path d="M20 12H5m6-6-6 6 6 6"/>',
 shield:'<path d="m12 3 8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6l8-3Z"/><path d="m8 12 3 3 5-5"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 pin:'<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
 clipboard:'<rect x="5" y="5" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="5" rx="1"/><path d="M9 12h6m-6 4h6"/>',
 star:'<path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1 3-6Z"/>',
 building:'<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h1m4 0h1M9 11h1m4 0h1M9 15h1m4 0h1M11 21v-3h2v3"/>',
 external:'<path d="M13 5h6v6m0-6-9 9M9 5H5v14h14v-4"/>'
};
function icon(name){return '<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false">'+(shapes[name]||shapes.building)+'</svg></span>'}
const categoryIcons={Tømrer:'hammer',VVS:'wrench',Mekaniker:'car',Elektriker:'zap',Maler:'paint',Entreprenør:'hardhat'};
document.querySelectorAll('[data-icon]').forEach(x=>x.innerHTML=icon(x.dataset.icon));
const liveFilters=()=>({branch:'Alle brancher',area:'Hele Danmark',budget:'Alle priser',sort:'Navn A-Å'});
const initialLive=new URLSearchParams(location.search).get('catalog')==='pilot';
const state={filters:initialLive?liveFilters():{...DEFAULT_FILTERS},mode:initialLive?'live':'demo',live:[],limited:false,liveStatus:'idle',request:0,controller:null,route:{page:'forside'},draft:{title:'',branch:'Tømrer',description:'',area:'Holstebro'},target:null,profileLookup:null,profileController:null};
const selectedFirms=()=>state.mode==='demo'?DEMO_FIRMS:state.live.filter(f=>f.expiresAt>Date.now());
// Keep an explicitly selected pilot catalogue across refresh/deep links;
// never silently replace it with fictional companies.
function rememberCatalogueMode(){
 const url=new URL(location.href);
 if(state.mode==='live')url.searchParams.set('catalog','pilot');else url.searchParams.delete('catalog');
 if(url.href!==location.href)history.replaceState(null,'',url.pathname+url.search+url.hash);
}

const options=(list,selected)=>list.map(v=>'<option value="'+e(v)+'"'+(v===selected?' selected':'')+'>'+e(v)+'</option>').join('');
const link=(text,route,extra='')=>'<a class="button '+extra+'" href="#'+route+'">'+text+'</a>';
const heading=(title,desc)=>'<div class="section-heading"><h1>'+title+'</h1><p>'+desc+'</p></div>';
const notice=(message)=>'<div class="notice">'+message+'</div>';
function home(){return `
<section class="hero" aria-label="Find den rette virksomhed">
 <img class="hero-photo" src="./assets/house-terrace.webp" width="1440" height="810" alt="Moderne skandinavisk bolig med træfacade, grøn have og terrasse">
 <div class="hero-copy">
  <span class="eyebrow">DIN GENVEJ TIL DEN RETTE VIRKSOMHED</span>
  <h1>Din næste opgave starter her.</h1>
  <p>Find dygtige virksomheder, sammenlign priser og få tilbud på din opgave.</p>
  ${link('Find en virksomhed '+icon('arrow'),'find-virksomhed','full')}
 </div>
</section>
<div class="content">
 <h2>Hvad har du brug for hjælp til?</h2>
 <div class="categories">${FEATURED.map(b=>`<button class="category" type="button" data-branch="${e(b)}">${icon(categoryIcons[b])}<span>${e(b)}</span></button>`).join('')}</div>
 <section class="steps"><h2>Sådan fungerer KundeRadar</h2>
 ${[['search','Find','Søg efter virksomheder i dit område.'],['list','Sammenlign','Se priser, anmeldelser og kompetencer.'],['messages','Kontakt','Kontakt virksomheden eller indhent tilbud.']].map(([i,t,d])=>`<div class="step"><span class="icon-tile">${icon(i)}</span><div><h3>${t}</h3><p>${d}</p></div></div>`).join('')}
 </section>
 ${link('Opret din opgave gratis','opret-opgave','button-outline full')}
 <section class="business-panel"><h2>Driver du en virksomhed?</h2><p>Bliv synlig for nye kunder og find din næste opgave med KundeRadar.</p>${link('Se virksomhedsabonnementer','priser','button-white full')}<small>14 dage gratis · Ingen binding ved månedsbetaling</small></section>
</div>`}
function label(name,id,control){return `<label class="field" for="${id}"><span>${name}</span>${control}</label>`}
function search(){return `<div class="content">
 ${heading('Find den rette virksomhed','Sammenlign virksomheder i dit område eller i hele Danmark.')}
 <div class="field-grid" aria-label="Søgefiltre">
 ${label('Branche','branch',`<select id="branch" data-filter="branch">${options(['Alle brancher',...BRANCHES],state.filters.branch)}</select>`)}
 ${label('Område','area',`<input id="area" data-filter="area" value="${e(state.filters.area)}" placeholder="By, postnummer eller hele Danmark" maxlength="120">`)}
 ${label('Timepris','budget',`<select id="budget" data-filter="budget">${options(BUDGETS,state.filters.budget)}</select>`)}
 ${label('Sortering','sort',`<select id="sort" data-filter="sort">${options(state.mode==='live'?PILOT_SORTS:SORTS,state.filters.sort)}</select>`)}
 </div>
 <div class="mode-control" aria-label="Datakilde"><button type="button" class="button" data-mode="demo" aria-pressed="${state.mode==='demo'}">Eksempelvirksomheder</button><button type="button" class="button" data-mode="live" aria-pressed="${state.mode==='live'}">Pilotvirksomheder</button></div>
 <p class="status" id="search-status" role="status" aria-live="polite"></p>
 <div class="company-list" id="company-list"></div>
 </div>`}
function card(f){
 const meta=f.demo?`${e(f.branch)} · ${f.dist} km væk`:[f.branch,[f.postal,f.city].filter(Boolean).join(' '),f.region].filter(Boolean).map(e).join(' · ');
 return `<article class="card">
  <div class="firm-top"><span class="icon-tile">${icon(categoryIcons[f.branch]||'building')}</span><div class="firm-info"><h3>${e(f.name)}</h3><p class="firm-meta">${meta}</p>${f.demo?`<div class="rating"><span class="stars" aria-hidden="true">★★★★★</span><strong aria-label="Bedømmelse ${e(f.rating)} af 5">${fullNumber(f.rating)}</strong><small>(${f.reviews} anmeldelser)</small></div>`:(f.reviewLink?`<small><a class="review-link" href="${e(f.reviewLink)}" target="_blank" rel="noopener noreferrer">Se Trustpilot-anmeldelser</a> · Virksomhedens link</small>`:'<small>Ingen anmeldelsesdata endnu</small>')}</div></div>
  ${f.demo?`<span class="verification">${icon('shield')} CVR-verificeret · Eksempel</span>`:'<span class="verification">Godkendt virksomhedsprofil</span>'}
  <p class="firm-body">${e(f.special||f.description||'Ingen beskrivelse tilgængelig.')}</p>
  <div class="firm-bottom"><div class="price"><small>${Number.isFinite(f.price)?'Vejledende timepris inkl. moms':'Timepris'}</small><strong>${Number.isFinite(f.price)?fullNumber(f.price)+' kr.':'Kontakt for pris'}</strong></div>${link('Se profil','virksomhed/'+encodeURIComponent(f.id))}</div>
 </article>`;
}
function updateSearch(){
 const list=document.getElementById('company-list'),status=document.getElementById('search-status');if(!list||!status)return;
 if(state.mode==='live'&&state.liveStatus==='loading'){status.textContent='Henter pilotvirksomheder…';list.innerHTML='';return}
 if(state.mode==='live'&&state.liveStatus==='error'){status.textContent='Kunne ikke hente pilotvirksomheder. Ingen eksempeldata vises som erstatning.';list.innerHTML='<div class="card empty">'+icon('search')+'<h3>Forbindelsen kunne ikke etableres</h3><button class="button button-outline" data-retry type="button">Prøv igen</button></div>';return}
 const items=filterFirms(selectedFirms(),state.filters);
 status.textContent=state.mode==='demo'?items.length+' fiktive eksempelvirksomheder · priser og anmeldelser er demonstration.':items.length+' godkendte pilotvirksomheder matcher.'+(state.limited?' Visningen er begrænset til de første 500.':'')+(ENRICHED_DIRECTORY_ENABLED?' Oplyste priser er vejledende. Sortering efter afstand og anmeldelser afventer data.':' Pris-, afstands- og anmeldelsesdata er endnu ikke tilgængelige.');
 list.innerHTML=items.map(card).join('')||`<div class="card empty">${icon('search')}<h3>Ingen virksomheder matcher</h3><p>${state.mode==='demo'?'Prøv en anden branche eller søg i hele Danmark.':'Ingen aktive, godkendte virksomheder matcher endnu. Prøv en bredere søgning.'}</p><button class="button button-outline" data-reset type="button">Nulstil filtre</button></div>`;
}
async function loadLive(){
 const ticket=++state.request;
 state.controller?.abort();const controller=new AbortController();state.controller=controller;
 state.live=[];state.liveStatus='loading';state.limited=false;updateSearch();
 try{
  const {PILOT_URL,PILOT_KEY}=await import('./pilot-config.mjs');
  if(ticket!==state.request||state.mode!=='live')return;
  const result=await fetchPublicDirectory(PILOT_URL,PILOT_KEY,{signal:controller.signal,enriched:ENRICHED_DIRECTORY_ENABLED});
  if(ticket!==state.request||state.mode!=='live')return;
  state.live=result.firms;state.limited=result.limited;state.liveStatus='ready';updateSearch();
 }catch(error){if(ticket!==state.request||state.mode!=='live')return;state.live=[];state.liveStatus='error';updateSearch()}
}
function backToSearch(){return link(icon('back')+' Tilbage til søgeresultater','find-virksomhed','button-quiet')}
async function loadProfile(id){
 state.profileController?.abort();const controller=new AbortController();state.profileController=controller;
 const lookup={id,status:'loading',firm:null};state.profileLookup=lookup;
 try{
  const {PILOT_URL,PILOT_KEY}=await import('./pilot-config.mjs');
  const firm=await fetchPublicListing(PILOT_URL,PILOT_KEY,id,{signal:controller.signal});
  if(state.profileLookup!==lookup||state.route.page!=='virksomhed'||state.route.id!==id)return;
  lookup.firm=firm;lookup.status='ready';
 }catch(error){if(state.profileLookup!==lookup||controller.signal.aborted)return;lookup.status='error'}
 if(state.profileLookup===lookup&&state.route.page==='virksomhed'&&state.route.id===id)main.innerHTML=profile(id);
}
function profile(id){
 const actual=isListingId(id);
 const lookup=state.profileLookup;
 if(actual&&(!lookup||lookup.id!==id||lookup.status==='loading'))return `<div class="content">${backToSearch()}<div class="card empty" role="status">Henter godkendt pilotvirksomhed…</div></div>`;
 if(actual&&lookup?.status==='error')return `<div class="content">${backToSearch()}<div class="card empty"><h2>Virksomhedsprofilen kunne ikke hentes</h2><button type="button" class="button button-outline" data-profile-retry>Prøv igen</button></div></div>`;
 const f=actual?(lookup?.firm?.expiresAt>Date.now()?lookup.firm:null):DEMO_FIRMS.find(x=>x.id===id);
 if(!f)return `<div class="content">${backToSearch()}<div class="card empty"><h2>Virksomhedsprofilen er ikke tilgængelig</h2><p>Åbn virksomhedssøgningen for at finde en aktuel profil.</p></div></div>`;
 const contact=[['Ring til virksomheden',safeTel(f.phone)],['Send e-mail',safeMail(f.email)],['Besøg hjemmeside',safeWebsite(f.website)],['Se anmeldelser på Trustpilot (virksomhedens link)',f.reviewLink]].filter(x=>x[1]).map(([t,u])=>`<a class="button button-outline" href="${e(u)}"${u.startsWith('https:')?' target="_blank" rel="noopener noreferrer"':''}>${t}</a>`).join('');
 return `<div class="content">
 ${backToSearch()}
 ${f.demo?'<img class="profile-picture" src="./assets/house-terrace.webp" width="1440" height="810" alt="Eksempel på træterrasse ved moderne bolig"><small class="profile-picture-note">Illustrationsfoto, ikke virksomhedens udførte arbejde.</small>':''}
 <div class="section-heading"><h1>${e(f.name)}</h1>${f.demo?`<div class="rating"><span class="stars" aria-hidden="true">★★★★★</span><strong>${fullNumber(f.rating)}</strong><small>${f.reviews} anmeldelser · Fiktive</small></div><span class="verification">${icon('shield')} CVR-verificeret (eksempel)</span>`:'<small>Godkendt virksomhedsprofil · Ingen anmeldelsesdata endnu</small>'}</div>
 <p>${e(f.description||'Virksomheden har endnu ikke tilføjet en beskrivelse.')}</p><div class="rule"></div>
 <div class="profile-block"><h2>Specialer</h2><p>${e(f.special||'Ikke angivet')}</p><h2>Vejledende timepris</h2><div class="price"><strong>${Number.isFinite(f.price)?fullNumber(f.price)+' kr.':'Kontakt for pris'}</strong><small>${Number.isFinite(f.price)?(f.demo?'Inkl. moms. Endelig pris aftales med virksomheden.':'Inkl. moms. Vejledende pris oplyst af virksomheden. '+e(f.priceNote||'')):'Virksomheden har ikke oplyst en timepris.'}</small></div></div>
 ${f.demo?`<button class="button full" data-offer="${e(f.id)}" type="button">Anmod om et tilbud</button>`:`<a class="button full" href="./pilot.html?firm=${encodeURIComponent(f.id)}">Anmod om et tilbud</a><p class="small">Kun denne virksomhed modtager din forespørgsel i pilotportalen.</p><div class="profile-contact">${contact||'<p>Ingen offentlige kontaktoplysninger er tilgængelige.</p>'}</div>`}
 </div>`;
}
function jobForm(){return `<div class="content">
 ${heading('Hvad skal du have lavet?','Beskriv din opgave og modtag tilbud fra relevante virksomheder. Gratis og uforpligtende.')}
 ${notice('Dette er en kladde i designpreview. Intet gemmes eller sendes. Undlad private kontaktoplysninger.')}
 ${state.target?`<div class="notice">Ønsket virksomhed: ${e(state.target.name)} (eksempel)</div>`:''}
 <form class="job-form" id="job-form">
 ${label('Opgavens titel','job-title',`<input id="job-title" name="title" value="${e(state.draft.title)}" placeholder="F.eks. renovering af badeværelse" minlength="5" maxlength="160" required>`)}
 ${label('Branche','job-branch',`<select id="job-branch" name="branch" required>${options(BRANCHES,state.draft.branch)}</select>`)}
 ${label('Beskriv opgaven','job-description',`<textarea id="job-description" name="description" rows="5" placeholder="Fortæl lidt om, hvad du ønsker at få lavet…" minlength="10" maxlength="2000" required>${e(state.draft.description)}</textarea>`)}
 ${label('By eller postnummer','job-area',`<input id="job-area" name="area" value="${e(state.draft.area)}" maxlength="120" required>`)}
 <button class="button full" type="submit">Se forhåndsvisning</button>
 <p id="draft-status" class="status" role="status"></p><a class="button button-outline full" href="./pilot.html">Opret en rigtig prøveopgave med pilotkonto</a>
 </form><div class="job-preview" id="job-preview" hidden></div></div>`}
const jobs=[['Privat opgave','Renovering af badeværelse','Holstebro','60.000–100.000 kr.'],['Privat opgave','Udskiftning af tag på villa','Herning','100.000–150.000 kr.'],['Offentligt udbud','Vedligeholdelse af kommunale bygninger','Midtjylland','Se udbudsmateriale']];
function opportunities(){return `<div class="content">${heading('Find din næste opgave','Eksempler på private og offentlige opgaver')}
 ${notice('Fiktive eksempler. Rigtige kundeopgaver og TED-udbud frigives først efter adgangs- og datatest. Ingen rigtige kontaktoplysninger vises.')}
 ${jobs.map(([type,title,area,budget])=>`<article class="card"><span class="opportunity-label">${type} · Eksempel</span><h3>${title}</h3><p class="opportunity-meta">${icon('pin')} ${area}</p><strong>${budget}</strong></article>`).join('')}
 ${link('Gå til virksomhedsdashboard','dashboard','full')}<a class="button button-outline full" href="./pilot.html">Se opgaver med din pilotkonto</a></div>`}
function prices(){return `<div class="content">${heading('Din næste kunde er tættere på','Én enkel pris ved lanceringen.')}
 <section class="card plan"><h2>KundeRadar Introduktion</h2><div class="plan-price">299 kr. <small>/ md. ekskl. moms</small></div>
 <ul class="features">${['Offentlig virksomhedsprofil','Direkte kundehenvendelser','Private kundeopgaver','Offentlige udbud','14 dages gratis prøveperiode uden betalingskort','Ingen binding ved månedsbetaling','Ingen oprettelsesgebyrer','12 måneders prisgaranti'].map(f=>`<li>${icon('check')}${f}</li>`).join('')}</ul>
 <a class="button full" href="./pilot.html">Opret eller åbn pilotkonto</a>
 ${link('Se eksempel på din virksomhedskonto','dashboard','button-outline full')}
 <small>Planlagt introduktionspris. Afprøv gratis prøveadgang i pilotkontoen. Ingen betalinger.</small></section>
 <div class="section-heading"><h2>Planlagte fremtidige abonnementer</h2><p>Efter pilotfasen · Alle priser ekskl. moms</p></div>
 <div class="plan-grid">${[['Basis',199,1990],['Pro',399,3990],['Business',799,7990]].map(([n,p,y])=>`<div class="card mini-plan"><h3>${n}</h3><strong>${p} kr.</strong><small>Pr. måned</small><div class="rule"></div><small>${fullNumber(y)} kr. årligt</small></div>`).join('')}</div>
 </div>`}
const stats=[['eye','Profilbesøg','248'],['mail','Kundehenvendelser','12'],['clipboard','Relevante opgaver','8'],['star','Bedømmelse','4,9']];
const week=[['Man',24],['Tir',31],['Ons',28],['Tor',45],['Fre',51],['Lør',38],['Søn',31]];
function dashboard(){return `<div class="content">
 <div class="section-heading"><small>VIRKSOMHEDSPORTAL · EKSEMPEL</small><h1>Velkommen tilbage!</h1><p>Vestjysk Tømrerfirma</p></div>
 <div class="metrics">${stats.map(([i,t,v])=>`<div class="card metric">${icon(i)}<small>${t}</small><strong>${v}</strong></div>`).join('')}</div>
 <section class="card chart"><h2>Profilbesøg denne uge</h2><div class="chart-bars" role="img" aria-label="Fiktive profilbesøg: mandag 24, tirsdag 31, onsdag 28, torsdag 45, fredag 51, lørdag 38, søndag 31">${week.map(([d,v])=>`<div class="bar-col"><strong>${v}</strong><div class="bar bar-${v}"></div><span>${d}</span></div>`).join('')}</div></section>
 <h2>Nye forretningsmuligheder</h2><article class="card"><h3>Renovering af badeværelse</h3><small>Privat opgave · Holstebro · Eksempel</small><strong>60.000–100.000 kr.</strong></article>
 ${link('Se alle opgaver','find-udbud','full')}
 <div class="card"><div class="row"><h3>Dit abonnement</h3><span class="pill">Prøveperiode · Eksempel</span></div><p>11 dage tilbage</p>${link('Administrer abonnement','priser','button-outline full')}</div>
 <div class="notice">Dette dashboard bruger kun fiktive tal. Åbn din pilotkonto for at se faktiske data fra den nye testdatabase. Ingen rigtige kundedata eller betalinger er forbundet til eksempeldashboardet.</div>
 <a class="button full" href="./pilot.html">Åbn min pilotkonto</a>
 </div>`}
const titles={forside:'KundeRadar – Find den rette virksomhed','find-virksomhed':'Find virksomhed | KundeRadar',virksomhed:'Virksomhedsprofil | KundeRadar','opret-opgave':'Opret opgave | KundeRadar','find-udbud':'Find udbud | KundeRadar',priser:'Priser | KundeRadar',dashboard:'Mit dashboard | KundeRadar'};
function render({focus=true}={}){
 const previous=state.route.page;const previousId=state.route.id;state.route=routeFromHash(location.hash);
 // Leaving the draft screen discards personal text instead of retaining it across later visits.
 if(previous==='opret-opgave'&&state.route.page!=='opret-opgave'){state.draft={title:'',description:'',branch:state.filters.branch==='Alle brancher'?'Tømrer':state.filters.branch,area:state.filters.area};state.target=null;}
 const r=state.route;
 if(r.page!=='virksomhed'||r.id!==previousId||previous!=='virksomhed'){
  state.profileController?.abort();state.profileLookup=null;
 }
 if(r.page==='virksomhed'&&isListingId(r.id)){
  if(state.mode!=='live'){state.mode='live';state.filters=liveFilters()}
  rememberCatalogueMode();
  if(!state.profileLookup)void loadProfile(r.id);
 }
 document.title=titles[r.page];
 const navPage=r.page==='virksomhed'?'find-virksomhed':r.page;
 document.querySelectorAll('.navigation a,.dashboard-link').forEach(a=>{if(a.hash==='#'+navPage)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
 main.innerHTML=({forside:home,'find-virksomhed':search,virksomhed:()=>profile(r.id),'opret-opgave':jobForm,'find-udbud':opportunities,priser:prices,dashboard})[r.page]();
 if(r.page==='find-virksomhed'){updateSearch();if(state.mode==='live'&&state.liveStatus!=='loading')void loadLive()}
 if(focus){window.scrollTo({top:0,behavior:'instant'});main.focus({preventScroll:true})}
}
function switchMode(mode){
 if(mode!==state.mode){state.mode=mode;++state.request;state.controller?.abort();state.live=[];state.liveStatus='idle';state.limited=false;
 if(mode==='live')state.filters=liveFilters();
 else state.filters={...DEFAULT_FILTERS};
 }
 rememberCatalogueMode();
 main.innerHTML=search();updateSearch();if(mode==='live')void loadLive();
 document.querySelector('[data-mode="'+mode+'"]')?.focus();
}
function resetFilters(){state.filters=state.mode==='demo'?{...DEFAULT_FILTERS,branch:'Alle brancher',area:'Hele Danmark'}:liveFilters();main.innerHTML=search();updateSearch();document.getElementById('branch')?.focus()}
main.addEventListener('click',event=>{
 const btn=event.target.closest('button');if(!btn)return;
 if(btn.dataset.branch){state.filters=state.mode==='live'?{...liveFilters(),branch:btn.dataset.branch}:{...DEFAULT_FILTERS,branch:btn.dataset.branch,area:btn.dataset.branch==='Entreprenør'?'Hele Danmark':'Holstebro'};location.hash='find-virksomhed'}
 if(btn.dataset.mode)switchMode(btn.dataset.mode);
 if('retry' in btn.dataset)void loadLive();
 if('profileRetry' in btn.dataset&&state.route.page==='virksomhed'){void loadProfile(state.route.id);main.innerHTML=profile(state.route.id);}
 if('reset' in btn.dataset)resetFilters();
 if(btn.dataset.offer){const f=DEMO_FIRMS.find(x=>x.id===btn.dataset.offer);if(!f)return;state.target=f;state.draft={title:'Tilbud fra '+f.name,branch:f.branch,description:'',area:f.city};location.hash='opret-opgave'}
});
main.addEventListener('input',event=>{const key=event.target.dataset.filter;if(key==='area'){state.filters.area=event.target.value;updateSearch()}});
main.addEventListener('change',event=>{const key=event.target.dataset.filter;if(key&&key!=='area'&&Object.hasOwn(state.filters,key)){state.filters[key]=event.target.value;updateSearch()}});
main.addEventListener('submit',event=>{
 if(event.target.id!=='job-form')return;event.preventDefault();
 const data=Object.fromEntries(new FormData(event.target));const d={title:data.title,branch:data.branch,description:data.description,area:data.area};const errors=validateDraft(d);
 const status=document.getElementById('draft-status'),preview=document.getElementById('job-preview');
 if(errors.length){status.textContent=errors.join(' ');preview.hidden=true;return}
 state.draft=d;status.textContent='Forhåndsvisningen er klar. Intet er offentliggjort.';
 preview.hidden=false;preview.innerHTML=`<small>Forhåndsvisning – ikke offentliggjort</small><h3>${e(d.title)}</h3><small>${e(d.branch)} · ${e(d.area)}</small><p>${e(d.description)}</p>`;
});
document.querySelector('.skip')?.addEventListener('click',event=>{event.preventDefault();main.focus();main.scrollIntoView()});
window.addEventListener('hashchange',()=>render());
// Profile approval or a trial may have changed while the page was in the
// background. Revalidate on return, and fail closed instead of reusing stale data.
function refreshVisibleCatalogue(){
 if(document.hidden||state.mode!=='live')return;
 if(state.route.page==='find-virksomhed'&&state.liveStatus!=='loading')void loadLive();
 else if(state.route.page==='virksomhed'&&isListingId(state.route.id)&&state.profileLookup?.status!=='loading'){
  void loadProfile(state.route.id);main.innerHTML=profile(state.route.id);
 }
}
window.addEventListener('focus',refreshVisibleCatalogue);
document.addEventListener('visibilitychange',refreshVisibleCatalogue);

window.addEventListener('pagehide',()=>{state.controller?.abort();state.profileController?.abort();state.profileLookup=null;state.live=[];state.draft={title:'',branch:'Tømrer',description:'',area:'Holstebro'};state.target=null});
window.addEventListener('pageshow',event=>{if(event.persisted){state.liveStatus='idle';render({focus:false})}});
render({focus:false});
