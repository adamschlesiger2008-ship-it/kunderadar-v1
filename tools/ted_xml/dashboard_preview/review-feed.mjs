// Internal contract adapter. Never called by the production dashboard.
import { validateOpportunity } from "../../../data.js";
const REGIONS = {DK01:"Hovedstaden",DK02:"Sjælland",DK03:"Syddanmark",DK04:"Midtjylland",DK05:"Nordjylland"};
const clock = value => {
  if(typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) throw Error("Ugyldigt UTC-tidspunkt");
  const parsed = Date.parse(value);
  if(!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0,19)!==value.slice(0,19)) throw Error("Ugyldigt UTC-tidspunkt");
  return parsed;
};
const dayDK = ms => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Copenhagen",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(ms));

export function reviewItems(feed, now=Date.now()) {
  if(!Number.isFinite(now) || feed?.mode !== "internal-review" || feed.reviewStatus !== "pending" || !Array.isArray(feed.items)) throw Error("Ikke et internt testfeed");
  const asOf=clock(feed.asOf), expires=clock(feed.validUntil);
  if(asOf>now || expires<=now || expires<=asOf || expires-asOf>26*3600000) throw Error("Testdatasættet er udløbet eller endnu ikke gyldigt");
  const seen=new Set(), items=[];
  for(const item of feed.items){
    const pub=item?.publicationNumber;
    if(!validateOpportunity(item) || item.reviewStatus!=="pending" || !/^[1-9]\d{0,7}-\d{4}$/.test(pub) ||
       item.id!=="ted-"+pub || seen.has(item.id) || item.sourceUrl!=="https://ted.europa.eu/da/notice/-/detail/"+pub ||
       !/^LOT-\d{4}$/.test(item.lotId) || !/^\d{8}$/.test(item.mainCpv) ||
       !Array.isArray(item.nuts) || !item.nuts.length || !item.nuts.every(n=>/^DK0[1-5]\d$/.test(n)&&REGIONS[n.slice(0,4)]===item.region))
      throw Error("Ugyldig eller dubleret intern udbudsrække");
    seen.add(item.id);
    const deadline=clock(item.deadlineAt);
    if(dayDK(deadline)!==item.deadline || deadline<=asOf) throw Error("Fristdato matcher ikke XML-tidspunkt");
    if(deadline>now) items.push(item);
  }
  return items.sort((a,b)=>clock(a.deadlineAt)-clock(b.deadlineAt)||a.id.localeCompare(b.id));
}

export function filterReview(items,{search="",region="",category=""}={}) {
  const q=search.trim().toLocaleLowerCase("da-DK");
  return items.filter(o=>(!region||o.region===region)&&(!category||o.category===category)&&
    (!q||[o.title,o.description,o.issuer,o.mainCpv,o.publicationNumber].some(v=>v.toLocaleLowerCase("da-DK").includes(q))));
}
