import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { PGlite } from "../staging_rehearsal/node_modules/@electric-sql/pglite/dist/index.js";
const schema=readFileSync(new URL("./pilot-schema.sql",import.meta.url),"utf8");
const U="00000000-0000-4000-8000-000000000001",V="00000000-0000-4000-8000-000000000002",S="00000000-0000-4000-8000-000000000003",T="00000000-0000-4000-8000-000000000004",SNAP="00000000-0000-4000-8000-000000000005",OLD="00000000-0000-4000-8000-000000000006";
const setup=`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz,is_anonymous boolean NOT NULL,banned_until timestamptz,deleted_at timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users(id),not_after timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
CREATE TABLE public.kr_ted_notices(publication_number text PRIMARY KEY,title text,publication_date date NOT NULL,cpv_codes text[] NOT NULL,deadlines timestamptz[] NOT NULL,source_url text NOT NULL,raw_notice jsonb NOT NULL,first_seen_at timestamptz NOT NULL,last_seen_at timestamptz NOT NULL,review_status text NOT NULL);
ALTER TABLE public.kr_ted_notices ENABLE ROW LEVEL SECURITY;
-- Synthetic role claims mimic the Supabase REST API's authenticated context, not live login.
SET TIME ZONE 'UTC';
INSERT INTO auth.users VALUES ('${U}',now(),false,null,null),('${V}',now(),false,null,null);
INSERT INTO auth.sessions VALUES ('${S}','${U}',now()+interval '1 day'),('${T}','${V}',null);
INSERT INTO public.kr_ted_notices
SELECT x.key,'Synthetic internal title',current_date-1,ARRAY['45000000'],ARRAY[now()+interval '2 hours'],'https://ted.europa.eu/da/notice/-/detail/'||ltrim(x.key,'0'),'{"protected":"not for the client"}',now(),now(),x.status
FROM (VALUES ('00123-2026','verified'),('124-2026','pending'),('125-2026','excluded'),('126-2026','verified')) x(key,status);
`;
async function asRole(db,role,user="",session=""){
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[user,JSON.stringify({session_id:session})]);
  await db.exec("SET ROLE "+role);
}
const select="SELECT publication_number,title,deadline_at,snapshot_valid_until FROM public.kr_pilot_opportunities ORDER BY publication_number";
async function fixture(){
  const db=new PGlite();await db.exec(setup);await db.exec(schema);
  await db.exec(`
INSERT INTO kr_pilot_private.access_grants(user_id,expires_at,enabled) VALUES('${U}',now()+interval '1 day',true);
INSERT INTO kr_pilot_private.snapshots VALUES('${SNAP}',now()-interval '1 hour',now()+interval '3 hours',now(),true),('${OLD}',now()-interval '2 hours',now()+interval '2 hours',now(),false);
INSERT INTO public.kr_pilot_opportunities(snapshot_id,snapshot_as_of,snapshot_valid_until,publication_number,staging_key,staging_fingerprint,lot_id,title,description,issuer,category,region,main_cpv,published_at,deadline_at,source_url)
SELECT sn.id,sn.as_of,sn.valid_until,ltrim(t.publication_number,'0'),t.publication_number,md5(to_jsonb(t)::text),'LOT-0001','Safe synthetic title','Synthetic description','Synthetic issuer','Byggeri og anlæg','Midtjylland','45000000',t.publication_date,t.deadlines[1],t.source_url
FROM public.kr_ted_notices t CROSS JOIN kr_pilot_private.snapshots sn
WHERE sn.id='${SNAP}' OR t.publication_number='00123-2026';
UPDATE public.kr_pilot_opportunities SET staging_fingerprint=repeat('0',32) WHERE publication_number='126-2026';
`);
  return db;
}
async function ids(db){return (await db.query(select)).rows.map(x=>x.publication_number)}
test("real PostgreSQL RLS denies anonymous, uninvited and wrong session; invited confirmed user sees only verified current exact source",async()=>{
  const db=await fixture();try{
    await asRole(db,"anon");await assert.rejects(db.query(select),/permission denied/i);
    await asRole(db,"authenticated",V,T);assert.deepEqual(await ids(db),[]);
    await asRole(db,"authenticated",U,T);assert.deepEqual(await ids(db),[]);
    await asRole(db,"authenticated",U,"not-a-uuid");assert.deepEqual(await ids(db),[]);
    await asRole(db,"authenticated",U,S);assert.deepEqual(await ids(db),["123-2026"]);
    await assert.rejects(db.query("SELECT staging_fingerprint FROM public.kr_pilot_opportunities"),/permission denied/i);
    await assert.rejects(db.query("SELECT * FROM public.kr_ted_notices"),/permission denied/i);
    await assert.rejects(db.query("SELECT * FROM kr_pilot_private.access_grants"),/permission denied/i);
    await assert.rejects(db.exec("UPDATE public.kr_pilot_opportunities SET title='tamper'"),/permission denied/i);
    await assert.rejects(db.exec("INSERT INTO kr_pilot_private.access_grants(user_id,expires_at,enabled) VALUES ('"+V+"',now()+interval '1 day',true)"),/permission denied/i);
    await assert.rejects(db.query("SELECT * FROM auth.users"),/permission denied/i);
    const helper=await db.query("SELECT kr_pilot_private.can_read($1,$2) AS allowed",[SNAP,"124-2026"]);assert.equal(helper.rows[0].allowed,false);
  }finally{await db.close()}
});
test("revoked access/session and disabled or expired snapshot deny immediately",async()=>{
  const db=await fixture();try{
    const cases=[
      ["UPDATE kr_pilot_private.access_grants SET enabled=false","UPDATE kr_pilot_private.access_grants SET enabled=true"],
      ["UPDATE kr_pilot_private.access_grants SET granted_at=now()-interval '2 days',expires_at=now()-interval '1 day'","UPDATE kr_pilot_private.access_grants SET granted_at=now()-interval '1 day',expires_at=now()+interval '1 day'"],
      ["UPDATE auth.sessions SET not_after=now()-interval '1 hour' WHERE id='"+S+"'","UPDATE auth.sessions SET not_after=null WHERE id='"+S+"'"],
      ["UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='"+U+"'","UPDATE auth.users SET banned_until=null WHERE id='"+U+"'"],
      ["UPDATE auth.users SET is_anonymous=true WHERE id='"+U+"'","UPDATE auth.users SET is_anonymous=false WHERE id='"+U+"'"],
      ["UPDATE auth.users SET email_confirmed_at=null WHERE id='"+U+"'","UPDATE auth.users SET email_confirmed_at=now() WHERE id='"+U+"'"],
      ["UPDATE kr_pilot_private.snapshots SET active=false","UPDATE kr_pilot_private.snapshots SET active=true WHERE id='"+SNAP+"'"],
      ["UPDATE kr_pilot_private.snapshots SET as_of=now()-interval '2 hours',approved_at=now()-interval '90 minutes',valid_until=now()-interval '1 hour' WHERE id='"+SNAP+"'",null]
    ];
    for(const [deny,restore] of cases){
      await db.exec("RESET ROLE");await db.exec(deny);await asRole(db,"authenticated",U,S);assert.deepEqual(await ids(db),[]);
      if(restore){await db.exec("RESET ROLE");await db.exec(restore);await asRole(db,"authenticated",U,S);assert.deepEqual(await ids(db),["123-2026"])}
    }
  }finally{await db.close()}
});
test("staging change, re-review, expired tender and deleted session fail closed even for invited user",async()=>{
  const db=await fixture();try{
    await db.exec("UPDATE public.kr_ted_notices SET title='changed' WHERE publication_number='00123-2026'");
    await asRole(db,"authenticated",U,S);assert.deepEqual(await ids(db),[]);
    await db.exec("RESET ROLE");await db.exec("UPDATE public.kr_ted_notices SET title='Synthetic internal title',review_status='pending' WHERE publication_number='00123-2026'");
    await asRole(db,"authenticated",U,S);assert.deepEqual(await ids(db),[]);
    await db.exec("RESET ROLE");await db.exec("UPDATE public.kr_ted_notices SET review_status='verified',deadlines=ARRAY[now()-interval '1 minute'] WHERE publication_number='00123-2026'; UPDATE public.kr_pilot_opportunities o SET deadline_at=t.deadlines[1],staging_fingerprint=md5(to_jsonb(t)::text) FROM public.kr_ted_notices t WHERE o.staging_key=t.publication_number AND o.publication_number='123-2026'");
    await asRole(db,"authenticated",U,S);assert.deepEqual(await ids(db),[]);
    await db.exec("RESET ROLE");await db.exec("DELETE FROM auth.sessions WHERE id='"+S+"'");
    await asRole(db,"authenticated",U,S);assert.deepEqual(await ids(db),[]);
  }finally{await db.close()}
});
