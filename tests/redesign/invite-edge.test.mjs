import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createInviteHandler,chooseServerKey,PILOT_PROJECT,PREVIEW_ORIGIN} from '../../supabase/functions/kr-pilot-invite/handler.mjs';
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',u='10000000-0000-4000-8000-000000000003';
const key='sb_secret_synthetic_only_not_a_key',code='KR-'+'A'.repeat(48),email='firma@example.invalid',password='synthetic-invite-password';
const body={email,code,password};
const req=(data=body,origin=PREVIEW_ORIGIN)=>new Request(PILOT_PROJECT+'/functions/v1/kr-pilot-invite',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(data)});
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
test('service key stays in server, successful invite reserves and finalizes; password never returned',async()=>{
 const calls=[];const handler=createInviteHandler({projectUrl:PILOT_PROJECT,adminKey:key,fetcher:async(url,params)=>{
  assert.ok(url.startsWith(PILOT_PROJECT));assert.equal(params.headers.apikey,key);assert.equal(params.headers.Authorization,undefined);assert.equal(params.redirect,'error');
  const data=JSON.parse(params.body);calls.push({path:new URL(url).pathname,data});
  if(url.endsWith('kr_invite_reserve_service_v1'))return json([{result:'reserved',invite_id:a,claim_id:b}]);
  if(url.endsWith('/auth/v1/admin/users'))return json({id:u,email});
  if(url.endsWith('kr_invite_finish_service_v1'))return json(true);
  throw Error('unexpected path');
 }});
 const res=await handler(req());assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:'created'});
 assert.deepEqual(calls,[
  {path:'/rest/v1/rpc/kr_invite_reserve_service_v1',data:{p_email:email,p_code_hash:createHash('sha256').update(code).digest('hex')}},
  {path:'/auth/v1/admin/users',data:{email,password,email_confirm:true,app_metadata:{kr_pilot_invite_claim:b}}},
  {path:'/rest/v1/rpc/kr_invite_finish_service_v1',data:{p_id:a,p_claim:b,p_user:u}}
 ]);
 assert.equal(res.headers.get('cache-control'),'no-store');
});
test('malformed, incorrect origin, wrong project, invalid/reserved/used/existing code never creates Auth accounts',async()=>{
 let calls=0,next=[];const handler=createInviteHandler({projectUrl:PILOT_PROJECT,adminKey:key,fetcher:async(url)=>{calls++;assert.ok(url.endsWith('kr_invite_reserve_service_v1'));return json(next)}});
 assert.equal((await handler(req(body,'https://other.invalid'))).status,403);
 assert.equal((await handler(req({...body,email:'bad-email'}))).status,400);
 assert.equal((await handler(req({...body,role:'admin'}))).status,400);
 assert.equal((await handler(req({...body,password:'x'.repeat(5000)}))).status,400);
 assert.equal(calls,0);
 assert.equal((await handler(req())).status,400);assert.equal(calls,1);
 next=[{result:'existing',invite_id:null,claim_id:null}];assert.deepEqual(await (await handler(req())).json(),{status:'existing'});
 next=[{result:'busy',invite_id:null,claim_id:null}];assert.equal((await handler(req())).status,409);
 assert.equal(calls,3);
 const bad=createInviteHandler({projectUrl:'https://production.invalid',adminKey:key,fetcher:async()=>{throw Error('must not fetch')}});
 assert.equal((await bad(req())).status,503);
 assert.equal(chooseServerKey(name=>name==='SUPABASE_SECRET_KEYS'?JSON.stringify({default:key}):undefined),key);
 assert.equal(chooseServerKey(()=> 'sb_publishable_fake'),null);
});
test('uncertain Auth result does not finalize or expose upstream secrets; finalize failure offers login recovery',async()=>{
 for(const mode of ['auth_error','finish_error']){
  let finished=false;const handler=createInviteHandler({projectUrl:PILOT_PROJECT,adminKey:key,fetcher:async(url)=>{
   if(url.endsWith('kr_invite_reserve_service_v1'))return json([{result:'reserved',invite_id:a,claim_id:b}]);
   if(url.endsWith('/auth/v1/admin/users'))return mode==='auth_error'?json({error:'internal sensitive text'},500):json({id:u,email});
   finished=true;return json(false);
  }});
  const result=await handler(req());assert.deepEqual(await result.json(),{status:mode==='auth_error'?'retry_login':'login'});assert.equal(finished,mode==='finish_error');
 }
});
