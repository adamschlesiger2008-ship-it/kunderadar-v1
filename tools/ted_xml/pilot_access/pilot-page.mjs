import { createPilotController } from "./pilot-client.mjs";
const $=id=>document.getElementById(id);
const fmt=new Intl.DateTimeFormat("da-DK",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Copenhagen"});
const node=(tag,text,cls)=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el};
let controller=null,current={items:[],validUntil:null};
function options(id,field,items){
  const el=$(id),selected=el.value;
  el.replaceChildren(new Option(id==="region"?"Hele Danmark":"Alle brancher",""));
  for(const v of [...new Set(items.map(x=>x[field]))].sort((a,b)=>a.localeCompare(b,"da")))el.add(new Option(v,v));
  el.value=[...el.options].some(o=>o.value===selected)?selected:"";
}
function render(){
  const now=Date.now();
  const items=current.validUntil&&current.validUntil>now?current.items.filter(x=>Date.parse(x.deadlineAt)>now):[];
  options("region","region",items);options("category","category",items);
  const search=$("search").value.trim().toLocaleLowerCase("da-DK"),region=$("region").value,category=$("category").value;
  const rows=items.filter(o=>(!region||o.region===region)&&(!category||o.category===category)&&(!search||[o.title,o.description,o.issuer,o.mainCpv,o.publicationNumber].some(v=>v.toLocaleLowerCase("da-DK").includes(search))));
  $("status").textContent=items.length?"Viser "+rows.length+" af "+items.length+" godkendte testudbud":"Ingen godkendte testudbud er tilgængelige. Log ind, eller kontakt KundeRadar om din invitation.";
  $("results").replaceChildren(...rows.map(o=>{
    const card=node("article","","card"),meta=node("div","","meta"),details=node("details","");
    meta.append(node("span",o.category,"pill"),node("span",o.region,"pill"));
    details.append(node("summary","Læs beskrivelse"),node("p",o.description));
    const a=node("a","Åbn original på TED ↗");a.href=o.sourceUrl;a.target="_blank";a.rel="noopener noreferrer";
    card.append(meta,node("h2",o.title),node("small",o.issuer+" · CPV "+o.mainCpv),node("div","Tilbudsfrist: "+fmt.format(new Date(o.deadlineAt)),"deadline"),details,a);
    return card;
  }));
}
function paint(value){current=value;render()}
function clearAccount(){controller?.dispose();controller=null;paint({items:[],validUntil:null})}
window.addEventListener("kunderadar:auth",event=>{
  clearAccount();
  const {client,user}=event.detail||{};
  if(!client||!user)return;
  controller=createPilotController({client,onChange:paint});
  // Start outside the Supabase auth event callback to avoid auth lock reentrancy.
  const instance=controller;
  setTimeout(()=>{if(controller===instance)void instance.start()},0);
});
for(const id of ["search","region","category"])$(id).addEventListener("input",render);
const deadlineTimer=setInterval(()=>controller?.tick(),1000);
const reloadTimer=setInterval(()=>{if(!document.hidden)void controller?.refresh()},30000);
document.addEventListener("visibilitychange",()=>{if(document.hidden)controller?.invalidate();else void controller?.refresh()});
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload()});
window.addEventListener("pagehide",()=>{clearAccount();clearInterval(deadlineTimer);clearInterval(reloadTimer)});
try{await import("../../../sync-auth.js")}catch{clearAccount()}
if(!controller)render();
