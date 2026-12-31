import {escapeHTML as e,fullNumber} from './model.mjs';
import {unreadCount} from './message-model.mjs';
const date=value=>{const t=Date.parse(value);return Number.isFinite(t)?new Intl.DateTimeFormat('da-DK',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Copenhagen'}).format(t):''};
export function messageBadge(rows){
 const n=unreadCount(rows);
 return '<span class="message-unread-badge" data-unread-badge '+(n?'':'hidden')+' aria-label="'+e(n+' ulæste beskeder')+'">'+e(n>99?'99+':String(n))+'</span>';
}
export function startMessageButton(kind,source,quote,label){
 return '<button type="button" class="button button-outline" data-start-chat="'+kind+'" data-source-id="'+e(source)+'"'+(quote?' data-quote-id="'+e(quote)+'"':'')+'>'+e(label)+'</button>';
}
export function renderInbox({threads,selected,messages,hasOlder,draft,isCompany,active}){
 if(isCompany&&!active)return '<section class="card"><h2>Beskeder</h2><p>Din virksomhedsprofil skal være godkendt med aktiv adgang, før du kan modtage og sende beskeder.</p></section>';
 if(!threads)return '<section class="card"><div class="row"><h2>Beskeder</h2><button class="button button-outline" type="button" data-inbox-refresh>Prøv igen</button></div><p>Indbakken kunne ikke hentes.</p></section>';
 const n=unreadCount(threads),thread=threads.find(t=>t.thread_id===selected);
 const list=threads.length?threads.map(t=>'<button type="button" class="message-thread'+(t.thread_id===selected?' selected':'')+'" data-open-thread="'+e(t.thread_id)+'" '+(t.thread_id===selected?'aria-current="true"':'')+'><span class="message-thread-top"><strong>'+e(t.counterpart)+'</strong><span class="message-thread-time">'+e(date(t.updated_at))+'</span></span><span class="message-thread-bottom"><span>'+e(t.source_title)+'</span>'+(t.unread_count?'<span class="message-row-unread">'+e(fullNumber(t.unread_count))+' ulæst</span>':'')+'</span></button>').join(''):'<p class="small">Ingen samtaler endnu. '+(isCompany?'Åbn en direkte forespørgsel eller et prisforslag, du har sendt.':'Åbn en direkte forespørgsel eller skriv til en virksomhed via dens prisforslag.')+'</p>';
 const conversation=thread?'<section class="card message-conversation" aria-label="Samtale"><div class="message-conversation-header"><div><h3>'+e(thread.counterpart)+'</h3><p>'+e(thread.source_title)+'</p></div><button type="button" class="button button-outline" data-inbox-refresh>Opdater samtale</button></div>'+
 (messages===null?'<p>Beskederne kunne ikke hentes. Opdatér samtalen.</p>':
 '<div class="message-history">'+(hasOlder?'<button type="button" class="button button-outline" data-older-messages>Vis ældre beskeder</button>':'')+
 (messages.length?[...messages].reverse().map(m=>'<div class="message-bubble '+(m.direction==='mine'?'message-mine':'message-theirs')+'"><small>'+e(m.direction==='mine'?'Dig':thread.counterpart)+' · '+e(date(m.created_at))+'</small><p>'+e(m.body)+'</p></div>').join(''):'<p class="small message-empty">Ingen beskeder endnu. Start samtalen nedenfor.</p>')+'</div>'+
 '<form class="message-compose job-form" id="message-form"><label class="field"><span>Din besked</span><textarea name="body" required maxlength="1500" rows="3" placeholder="Skriv din besked…">'+e(draft||'')+'</textarea></label><div class="row"><small>Brug kun fiktive prøveoplysninger. Ingen aftale eller betaling via beskeder.</small><button class="button" type="submit">Send besked</button></div></form>')+'</section>':
 '<section class="card message-conversation message-placeholder"><h3>Vælg en samtale</h3><p>Her kan du skrive sikkert om den konkrete opgave eller forespørgsel. Når den lukkes, skjules samtalen.</p></section>';
 return '<section class="message-workspace"><div class="row"><div><h2>Beskeder</h2><p class="small" data-inbox-total>'+e(n?fullNumber(n)+' ulæste beskeder':'Ingen ulæste beskeder')+'</p></div><button type="button" class="button button-outline" data-inbox-refresh>Opdater indbakke</button></div>'+
 '<p class="small message-refresh-hint" data-inbox-refresh-hint hidden>Nye beskeder eller samtaler. Opdatér indbakken.</p>'+
 (threads.length===200?'<p class="small">Viser de seneste 200 aktive samtaler.</p>':'')+
 '<div class="message-layout"><section class="card message-list" aria-label="Indbakke">'+list+'</section>'+conversation+'</div></section>';
}
