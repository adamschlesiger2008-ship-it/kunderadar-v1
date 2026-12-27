import test from "node:test";
import assert from "node:assert/strict";
import {normalizePilotRows, fetchPilotFeed, createPilotController,COLUMNS} from "./pilot-client.mjs";
const now=Date.parse("2026-12-27T12:00:00Z");
const row={snapshot_id:"00000000-0000-4000-8000-000000000005",snapshot_as_of:"2026-12-27T11:00:00+00:00",snapshot_valid_until:"2026-12-28T13:00:00+00:00",publication_number:"123-2026",lot_id:"LOT-0001",title:"Testopgave",description:"Testtekst",issuer:"Testkommune",category:"Byggeri og anlæg",region:"Midtjylland",main_cpv:"45000000",published_at:"2026-12-20",deadline_at:"2026-12-27T13:00:00+00:00",source_url:"https://ted.europa.eu/da/notice/-/detail/123-2026"};
function client({user={id:"test-user"},result={data:[row],error:null},deferred}={}){
  let callback,reads=0,unsub=false;
  const c={auth:{getUser:async()=>({data:{user},error:null}),onAuthStateChange:fn=>{callback=fn;return{data:{subscription:{unsubscribe(){unsub=true}}}}}},
    from(table){assert.equal(table,"kr_pilot_opportunities");reads++;return{select(columns){assert.equal(columns,COLUMNS);assert.ok(!columns.includes("staging_"));return{order(){return this},limit(n){assert.equal(n,501);return deferred??Promise.resolve(result)}}}}},
    change:event=>callback?.(event,null),reads:()=>reads,unsub:()=>unsub};
  return c;
}
test("normalizes exact approved row for existing dashboard; deadline instant and expiry enforced",()=>{
  const f=normalizePilotRows([row],now);assert.equal(f.items[0].id,"ted-123-2026");assert.equal(f.items[0].deadlineAt,"2026-12-27T13:00:00.000Z");
  assert.equal(normalizePilotRows([row],Date.parse(row.deadline_at)).items.length,0);
  assert.throws(()=>normalizePilotRows([row],Date.parse(row.snapshot_valid_until)));
});
test("rejects duplicated, foreign link, mixed snapshot and malformed geography",()=>{
  assert.throws(()=>normalizePilotRows([row,row],now));
  for(const patch of [{source_url:"https://bad.example"},{region:"Ukendt"},{snapshot_as_of:"2026-12-28T10:00:00Z"},{publication_number:"00123-2026"}])assert.throws(()=>normalizePilotRows([{...row,...patch}],now));
  assert.throws(()=>normalizePilotRows([row,{...row,publication_number:"124-2026",source_url:"https://ted.europa.eu/da/notice/-/detail/124-2026",snapshot_id:"00000000-0000-4000-8000-000000000006"}],now));
});
test("unauthenticated or anonymous user reads no feed; RLS empty result never falls back",async()=>{
  for(const user of [null,{id:"anonymous",is_anonymous:true}]){const c=client({user});assert.deepEqual(await fetchPilotFeed(c,()=>now),{items:[],validUntil:null});assert.equal(c.reads(),0)}
  const c=client({result:{data:[],error:null}});assert.deepEqual(await fetchPilotFeed(c,()=>now),{items:[],validUntil:null});assert.equal(c.reads(),1);
});
test("error fails closed, no static fallback",async()=>{
  const c=client({result:{data:null,error:{message:"denied"}}});await assert.rejects(fetchPilotFeed(c,()=>now),/kunne ikke læses/);assert.equal(c.reads(),1);
});
test("in-flight request cannot repopulate after sign-out",async()=>{
  let end;const pending=new Promise(resolve=>end=resolve);const c=client({deferred:pending});const states=[];
  const ctl=createPilotController({client:c,onChange:s=>states.push(s),clock:()=>now});
  const read=ctl.start();await Promise.resolve();c.change("SIGNED_OUT");end({data:[row],error:null});await read;
  assert.ok(states.every(s=>s.items.length===0));ctl.dispose();assert.equal(c.unsub(),true);
});
test("deadline tick clears rows; subsequent refresh revoked returns empty",async()=>{
  let clock=now;let states=[];const c=client();const ctl=createPilotController({client:c,onChange:s=>states.push(s),clock:()=>clock});
  await ctl.start();assert.equal(states.at(-1).items.length,1);clock=Date.parse(row.deadline_at);ctl.tick();assert.equal(states.at(-1).items.length,0);ctl.dispose();
});
