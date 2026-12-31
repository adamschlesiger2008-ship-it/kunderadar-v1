import {escapeHTML as e,fullNumber} from './model.mjs';
import {BILLING_LABELS,billingLabel,formatMoney} from './billing-model.mjs';
export const freshBilling=()=>({settings:null,mode:'live',summary:null,plans:[],rows:[],history:[],historyMonth:null,filter:'all',plan:'all',search:'',offset:0,error:'',pending:null});
const monthText=v=>{if(!v)return 'denne måned';const date=new Date(v+'T12:00:00Z');return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('da-DK',{month:'long',year:'numeric',timeZone:'Europe/Copenhagen'}).format(date):'denne måned'};
const formatDate=v=>{const time=Date.parse(v);return Number.isFinite(time)?new Intl.DateTimeFormat('da-DK',{dateStyle:'medium',timeZone:'Europe/Copenhagen'}).format(time):'—'};
const stat=(label,value,extra='')=>'<article class="card metric"><small>'+e(label)+'</small><strong>'+e(value)+'</strong>'+(extra?'<small>'+e(extra)+'</small>':'')+'</article>';
const planOptions=(plans,selected,all=true)=>(all?'<option value="all">Alle abonnementer</option>':'<option value="">Vælg testpakke</option>')+plans.map(p=>'<option value="'+e(p.code)+'" '+(p.code===selected?'selected':'')+'>'+e(p.name)+' · '+e(formatMoney(p.monthly_price_ore))+' / md.'+'</option>').join('');
function testActions(row,plans){
 if(!row.current_identity)return '';
 const active=['active','past_due'].includes(row.subscription_status);
 const attr=' data-listing="'+e(row.listing_id)+'" data-identity="'+e(row.identity_version)+'" ';
 let html='';
 if(!active||row.billing_status!=='paying'&&row.subscription_status==='active'){
 html+='<form class="job-form billing-action" data-billing-action="start"'+attr+'><label class="field"><span>Testabonnement</span><select name="plan" required>'+planOptions(plans,'',false)+'</select></label><label class="pilot-choice"><input type="checkbox" name="confirm" required><span>Simulér en betaling uden at opkræve penge.</span></label><button class="button button-outline" type="submit">Start testabonnement</button></form>';
 }
 if(active){
 html+='<form class="job-form billing-action" data-billing-action="change"'+attr+'><label class="field"><span>Simulér hændelse</span><select name="event" required><option value="">Vælg handling</option><option value="renew">Registrér næste testbetaling</option>'+(row.subscription_status==='active'?'<option value="past_due">Betaling mangler</option>':'')+'<option value="cancel">Opsig testabonnement</option></select></label><label class="pilot-choice"><input type="checkbox" name="confirm" required><span>Dette er alene en test. Ingen penge flyttes.</span></label><button class="button button-outline" type="submit">Anvend simulering</button></form>';
 }
 return html;
}
function rowCard(row,b){
 return '<article class="card billing-row"><div class="row billing-row-top"><div><h3>'+e(row.company_name)+'</h3><small>CVR '+e(row.cvr)+(row.current_identity?'':' · Historisk virksomhedsidentitet')+'</small></div><span class="pill billing-pill" data-billing-status="'+e(row.billing_status)+'">'+e(billingLabel(row.billing_status))+'</span></div>'+
 '<div class="billing-row-facts"><div><small>Abonnement</small><strong>'+e(row.plan_name||'Intet abonnement')+'</strong></div><div><small>Pris pr. måned ekskl. moms</small><strong>'+e(row.monthly_amount_ore===null?'—':formatMoney(row.monthly_amount_ore))+'</strong></div><div><small>Betalt til</small><strong>'+e(formatDate(row.paid_until))+'</strong></div></div>'+
 (b.mode==='test'&&b.settings?.test_enabled?testActions(row,b.plans):'')+'</article>';
}
export function billingHistoryDetail(b){
 const month=b.history.find(m=>m.month_start===b.historyMonth)||b.history[0];
 if(!month)return '<p class="small">Månedshistorik er ikke hentet.</p>';
 const test=b.mode==='test';
 const amount=(label,n,cls='')=>'<div class="history-amount '+cls+'"><small>'+e(label)+'</small><strong>'+e(formatMoney(n))+'</strong></div>';
 return '<div class="billing-history-totals">'+amount(test?'Testindbetalinger':'Indbetalt',month.paid_ore)+amount('Tilbagebetalt',month.refunded_ore)+amount('Netto ekskl. moms',month.net_ore,'history-net')+'</div>'+
 '<div class="history-plans">'+month.plans.map(p=>'<div class="history-plan"><div><strong>'+e(p.plan_name)+'</strong><small>Indbetalt '+e(formatMoney(p.paid_ore))+' · Tilbagebetalt '+e(formatMoney(p.refunded_ore))+'</small></div><strong class="history-plan-net">'+e(formatMoney(p.net_ore))+'</strong></div>').join('')+'</div>';
}
function historyView(b){
 if(!b.history.length)return '';
 const m=b.history.find(v=>v.month_start===b.historyMonth)||b.history[0];
 return '<section class="card billing-history"><div class="section-heading"><h3>Månedshistorik</h3><p>Registrerede indbetalinger minus tilbagebetalinger, seneste 12 kalendermåneder. Dette er ikke historisk MRR eller fortjeneste.</p></div>'+
 '<label class="field history-select"><span>Vælg måned</span><select id="billing-history-month">'+b.history.map(x=>'<option value="'+e(x.month_start)+'" '+(x.month_start===m.month_start?'selected':'')+'>'+e(monthText(x.month_start))+' · '+e(formatMoney(x.net_ore))+'</option>').join('')+'</select></label>'+
 '<div id="billing-history-detail" aria-live="polite">'+billingHistoryDetail(b)+'</div></section>';
}
export function billingView(b){
 const test=b.mode==='test'&&b.settings?.test_enabled;
 const s=b.summary,notLoaded=!s;
 const title='<div class="section-heading"><h2>Abonnementer og omsætning</h2><p>Et samlet overblik over virksomheder, pakker og registrerede betalinger.</p></div>';
 if(!b.settings||b.error)return title+'<div class="notice">'+e(b.error||'Betalingsoverblik afventer forbindelse.')+'</div>';
 const modeControl=b.settings.test_enabled?'<div class="mode-control billing-mode" aria-label="Betalingsdata"><button type="button" class="button" data-billing-mode="live" aria-pressed="'+(!test)+'">Rigtige betalinger</button><button type="button" class="button" data-billing-mode="test" aria-pressed="'+!!test+'">Simulerede betalinger</button></div>':'';
 const notice=test?'<div class="notice billing-simulation"><strong>TESTDATA · Ingen rigtige penge</strong><p>Testabonnementer og indbetalinger er simulationer. De indgår aldrig i den rigtige omsætning, og testvisningen låses automatisk i kundepiloten.</p></div>':!b.settings.processor_connected?'<div class="notice"><strong>Betalingsløsning ikke tilkoblet</strong><p>Der vises kun registrerede rigtige betalinger. Ingen rigtige penge er opkrævet. MRR er løbende månedsomsætning, ikke fortjeneste.</p></div>':'<div class="notice"><strong>Rigtige betalingsdata</strong><p>MRR er løbende månedsomsætning ekskl. moms. Indbetalinger viser månedens registrerede beløb efter eventuelle tilbagebetalinger.</p></div>';
 const fmt=(n)=>notLoaded?'—':fullNumber(n);
 const money=(n)=>notLoaded?'—':formatMoney(n);
 const total=b.rows[0]?.total_filtered??0;
 return '<section class="billing-section">'+title+modeControl+notice+
 '<div class="metrics billing-metrics">'+stat('Betaler nu',fmt(s?.paying_count),test?'Simuleret':'Aktive, betalte abonnementer')+stat('Tidligere betalende',fmt(s?.former_count),'Opsagt eller udløbet')+
 stat(test?'Simuleret MRR':'MRR ekskl. moms',money(s?.mrr_ore),'Løbende pr. måned')+stat(test?'Testbetalinger denne måned':'Registrerede indbetalinger',money(s?.received_month_ore),monthText(s?.month_start)+' · ekskl. moms')+'</div>'+
 '<div class="billing-secondary"><span>Gratis prøve: <strong>'+e(fmt(s?.trial_count))+'</strong></span><span>Betaling mangler: <strong>'+e(fmt(s?.past_due_count))+'</strong></span><span>Ikke betalende: <strong>'+e(fmt(s?.not_paying_count))+'</strong></span><span>Ikke bekræftet: <strong>'+e(fmt(s?.unconfirmed_count))+'</strong></span></div>'+
 '<h3>Omsætning pr. abonnement</h3><div class="billing-plan-grid">'+b.plans.map(p=>'<article class="card billing-plan"><div class="row"><h3>'+e(p.name)+'</h3>'+(p.launch_available?'':'<span class="pill">Planlagt</span>')+'</div><p>'+e(formatMoney(p.monthly_price_ore))+' / måned ekskl. moms</p><div class="billing-plan-metrics"><span><small>Betaler</small><strong>'+fullNumber(p.paying_count)+'</strong></span><span><small>Tidligere</small><strong>'+fullNumber(p.former_count)+'</strong></span><span><small>MRR</small><strong>'+e(formatMoney(p.mrr_ore))+'</strong></span><span><small>Indbetalt i måneden</small><strong>'+e(formatMoney(p.received_month_ore))+'</strong></span></div></article>').join('')+'</div>'+
 historyView(b)+
 '<div class="row"><h3>Virksomheder og abonnementer</h3><small>'+e(fmt(s?.total_records))+' registreringer</small></div>'+
 '<form class="field-grid billing-filter" id="billing-filter"><label class="field"><span>Betalingsstatus</span><select name="status"><option value="all">Alle statusser</option>'+Object.entries(BILLING_LABELS).map(([v,n])=>'<option value="'+v+'" '+(b.filter===v?'selected':'')+'>'+e(n)+'</option>').join('')+'</select></label><label class="field"><span>Pakke</span><select name="plan">'+planOptions(b.plans,b.plan)+'</select></label><label class="field"><span>Virksomhedsnavn eller CVR</span><input name="search" maxlength="160" value="'+e(b.search)+'" placeholder="Søg"></label><button class="button button-outline" type="submit">Anvend filtre</button></form>'+
 '<p class="status">'+(total?e(String(b.offset+1))+'–'+e(String(b.offset+b.rows.length))+' af '+e(fullNumber(total)):'0 resultater')+'</p>'+
 (b.rows.length?b.rows.map(r=>rowCard(r,b)).join(''):'<div class="card empty"><h3>Ingen virksomheder i oversigten</h3><p>Profiler vises her, når virksomheder opretter sig i piloten.'+(test?' Du kan derefter simulere deres abonnementer.':'')+'</p></div>')+
 (b.offset>0||b.offset+b.rows.length<total?'<div class="row"><button type="button" class="button button-outline" data-billing-prev '+(b.offset===0?'disabled':'')+'>Forrige</button><button type="button" class="button button-outline" data-billing-next '+(b.offset+b.rows.length>=total?'disabled':'')+'>Næste</button></div>':'')+'</section>';
}
