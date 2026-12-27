// Isolated adapter for a future authenticated pilot page. Never falls back to the public static feed.
import { validateOpportunity } from "../../../data.js";
export const COLUMNS="snapshot_id,snapshot_as_of,snapshot_valid_until,publication_number,lot_id,title,description,issuer,category,region,main_cpv,published_at,deadline_at,source_url";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REGIONS=new Set(["Hovedstaden","Sjælland","Syddanmark","Midtjylland","Nordjylland"]);
const dayDK=ms=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Copenhagen",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(ms));
function utc(value){
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))throw Error("Ugyldigt tidspunkt");
  const t=Date.parse(value);if(!Number.isFinite(t))throw Error("Ugyldigt tidspunkt");
  return t;
}
export function normalizePilotRows(rows,now=Date.now()){
  if(!Array.isArray(rows)||rows.length>500||!Number.isFinite(now))throw Error("Ugyldigt testfeed");
  const seen=new Set(), items=[];let snapshot=null;
  for(const row of rows){
    if(!row||!UUID.test(row.snapshot_id)||!/^([1-9]\d{0,7})-\d{4}$/.test(row.publication_number)||!/^LOT-\d{4}$/.test(row.lot_id)||!/^\d{8}$/.test(row.main_cpv)||!REGIONS.has(row.region)||row.source_url!=="https://ted.europa.eu/da/notice/-/detail/"+row.publication_number)throw Error("Ugyldig udbudsrække");
    const start=utc(row.snapshot_as_of),expiry=utc(row.snapshot_valid_until),deadline=utc(row.deadline_at);
    if(start>now||expiry<=start||expiry-start>26*3600000||expiry<=now)throw Error("Udløbet testfeed");
    if(snapshot&&(snapshot.id!==row.snapshot_id||snapshot.start!==start||snapshot.expiry!==expiry))throw Error("Blandede snapshots");
    snapshot={id:row.snapshot_id,start,expiry};
    const item={id:"ted-"+row.publication_number,publicationNumber:row.publication_number,lotId:row.lot_id,
      title:row.title,description:row.description,issuer:row.issuer,category:row.category,region:row.region,
      city:"Opgavested ikke nærmere angivet",publishedAt:row.published_at,deadline:dayDK(deadline),
      deadlineAt:new Date(deadline).toISOString(),sourceName:"TED",sourceUrl:row.source_url,isDemo:false,mainCpv:row.main_cpv};
    if(seen.has(item.id)||!validateOpportunity(item)||deadline<=start)throw Error("Ugyldig eller dubleret række");
    seen.add(item.id);if(deadline>now)items.push(item);
  }
  return {items:items.sort((a,b)=>a.deadlineAt.localeCompare(b.deadlineAt)||a.id.localeCompare(b.id)),validUntil:snapshot?.expiry??null};
}

/** Uses caller-scoped Supabase client, never admin credentials or an arbitrary user id. */
export async function fetchPilotFeed(client,clock=Date.now){
  const auth=await client.auth.getUser();
  if(auth.error||!auth.data?.user||!auth.data.user.id||auth.data.user.is_anonymous===true)return {items:[],validUntil:null};
  const {data,error}=await client.from("kr_pilot_opportunities").select(COLUMNS).order("deadline_at",{ascending:true}).order("publication_number",{ascending:true}).limit(501);
  if(error)throw Error("Testfeed kunne ikke læses");
  return normalizePilotRows(data,clock());
}

/** Short-lived memory only, explicit clear on auth change; guards races on account change. */
export function createPilotController({client,onChange,clock=Date.now}){
  let generation=0,disposed=false,snapshot={items:[],validUntil:null},subscription=null;
  const clear=()=>{snapshot={items:[],validUntil:null};onChange(snapshot)};
  const invalidate=()=>{generation++;clear()};
  async function refresh(){
    if(disposed)return;
    const g=++generation;clear();
    try{
      const data=await fetchPilotFeed(client,clock);
      if(disposed||g!==generation)return;
      snapshot=data;onChange(snapshot);
    }catch{if(!disposed&&g===generation)clear()}
  }
  function tick(){
    if(disposed)return;
    const now=clock();
    if(snapshot.validUntil!==null&&snapshot.validUntil<=now){invalidate();return;}
    const items=snapshot.items.filter(x=>Date.parse(x.deadlineAt)>now);
    if(items.length!==snapshot.items.length){snapshot={...snapshot,items};onChange(snapshot)}
  }
  function start(){
    if(disposed||subscription)throw Error("Controller already started or disposed");
    subscription=client.auth.onAuthStateChange((event,session)=>{
      invalidate();
      const g=generation;
      if(session?.user&&event!=="SIGNED_OUT")setTimeout(()=>{if(!disposed&&g===generation)void refresh()},0);
    }).data.subscription;
    return refresh();
  }
  function dispose(){if(disposed)return;disposed=true;generation++;subscription?.unsubscribe();clear()}
  return {start,refresh,tick,invalidate,dispose};
}
