import { reviewItems,filterReview } from "./review-feed.mjs";
const $=id=>document.getElementById(id);
const fmt=new Intl.DateTimeFormat("da-DK",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Copenhagen"});
const node=(tag,text,cls)=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el};
let feed;
function fill(id,items,field){
  const el=$(id),current=el.value;
  el.replaceChildren(new Option(id==="region"?"Hele Danmark":"Alle brancher",""));
  for(const v of [...new Set(items.map(o=>o[field]))].sort((a,b)=>a.localeCompare(b,"da")))el.add(new Option(v,v));
  el.value=[...el.options].some(o=>o.value===current)?current:"";
}
function render(){
  try{
    const all=reviewItems(feed);
    $("total").textContent=String(all.length);
    $("expiry").textContent=fmt.format(new Date(feed.validUntil));
    fill("region",all,"region");fill("category",all,"category");
    const rows=filterReview(all,{search:$("search").value,region:$("region").value,category:$("category").value});
    $("status").textContent="Viser "+rows.length+" af "+all.length+" kandidater · tidspunkter er dansk tid";
    $("results").replaceChildren(...rows.map(o=>{
      const card=node("article","","card"), meta=node("div","","meta");
      meta.append(node("span",o.category,"pill"),node("span",o.region,"pill"));
      const details=node("details",""),summary=node("summary","Læs XML-beskrivelse");
      details.append(summary,node("p",o.description));
      const link=node("a","Åbn original på TED ↗");link.href=o.sourceUrl;link.target="_blank";link.rel="noopener noreferrer";
      card.append(meta,node("h2",o.title),node("small",o.issuer+" · CPV "+o.mainCpv+" · "+o.lotId),
        node("div","Tilbudsfrist: "+fmt.format(new Date(o.deadlineAt)),"deadline"),details,link);
      return card;
    }));
  }catch(e){$("results").replaceChildren();$("total").textContent="0";$("expiry").textContent="–";$("status").textContent="Ingen testdata vises: "+e.message;}
}
for(const id of ["search","region","category"])$(id).addEventListener("input",render);
try{
  const response=await fetch("./review-feed.json",{cache:"no-store"});
  if(!response.ok)throw Error("Privat feed ikke tilgængeligt");
  feed=await response.json();render();
  setInterval(render,15000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)render()});
}catch(e){$("status").textContent="Ingen testdata vises: "+e.message;}
