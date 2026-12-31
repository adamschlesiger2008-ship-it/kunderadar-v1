// Server-only onboarding handler. The invitation code is the sole anonymous
// credential. No user/email/secret/password is logged, returned, or persisted here.
export const PILOT_PROJECT='https://vnsjcvjmrjzgyxnwauxk.supabase.co';
export const PREVIEW_ORIGIN='https://kunderadar-redesign-v1.kunderadar-v1.pages.dev';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validEmail=s=>typeof s==='string'&&s.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
const validCode=s=>/^KR-[A-F0-9]{48}$/.test(s);
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const encoder=new TextEncoder();
const hash=async(code)=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(code)));
const MAX_BYTES=4096;

async function boundedJSON(req){
 const declared=req.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BYTES))throw Error('size');
 if(!req.body)throw Error('body');
 const reader=req.body.getReader(),pieces=[];let total=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BYTES){await reader.cancel();throw Error('size')}pieces.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(total);let offset=0;for(const p of pieces){bytes.set(p,offset);offset+=p.length}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
export function chooseServerKey(env){
 // Modern server-only key, falling back to the existing built-in service_role
 // key while supported. Never use a publishable or anon key.
 let current;try{current=JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}')?.default}catch{}
 if(typeof current==='string'&&current.startsWith('sb_secret_'))return current;
 const legacy=env('SUPABASE_SERVICE_ROLE_KEY');
 return typeof legacy==='string'&&/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(legacy)?legacy:null;
}
export function createInviteHandler({projectUrl,adminKey,fetcher=globalThis.fetch}={}){
 const safeProject=typeof projectUrl==='string'&&projectUrl.replace(/\/$/,'')===PILOT_PROJECT;
 const secret=typeof adminKey==='string'&&(adminKey.startsWith('sb_secret_')||/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(adminKey));
 const common={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':PREVIEW_ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'apikey, content-type, authorization, x-client-info','X-Content-Type-Options':'nosniff'};
 const reply=(status,body)=>new Response(body===null?null:JSON.stringify(body),{status,headers:common});
 async function serverPost(path,body){
  if(!safeProject||!secret)throw Error('configuration');
  const headers={apikey:adminKey,Accept:'application/json','Content-Type':'application/json'};
  if(!adminKey.startsWith('sb_secret_'))headers.Authorization='Bearer '+adminKey;
  // Fixed paths, no client-provided route, redirect or secret in a response.
  const r=await fetcher(PILOT_PROJECT+path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('upstream');
  return r.json();
 }
 return async req=>{
  if(req.headers.get('origin')!==PREVIEW_ORIGIN)return reply(403,{status:'unavailable'});
  if(req.method==='OPTIONS')return reply(204,null);
  if(req.method!=='POST'||!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return reply(400,{status:'invalid'});
  let body;try{body=await boundedJSON(req)}catch{return reply(400,{status:'invalid'})}
  if(!body||Object.getPrototypeOf(body)!==Object.prototype||Object.keys(body).sort().join(',')!=='code,email,password')return reply(400,{status:'invalid'});
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():'',code=typeof body.code==='string'?body.code.trim().toUpperCase():'',password=body.password;
  if(!validEmail(email)||!validCode(code)||typeof password!=='string'||password.length<12||encoder.encode(password).byteLength>72)return reply(400,{status:'invalid'});
  if(!safeProject||!secret)return reply(503,{status:'unavailable'});
  // Only service_role can reserve; every valid code can reserve one short
  // window. Wrong, expired, used and revoked codes all return the same error.
  let reserved;try{reserved=await serverPost('/rest/v1/rpc/kr_invite_reserve_service_v1',{p_email:email,p_code_hash:await hash(code)})}catch{return reply(503,{status:'unavailable'})}
  if(!Array.isArray(reserved)||reserved.length!==1)return reply(400,{status:'invalid'});
  const r=reserved[0];
  if(r.result==='existing')return reply(200,{status:'existing'});
  if(r.result==='busy')return reply(409,{status:'busy'});
  if(r.result!=='reserved'||!uuid.test(r.invite_id)||!uuid.test(r.claim_id))return reply(503,{status:'unavailable'});
  let authUser;
  try{
   // The operator must deliver the one-time code to this exact verified
   // mailbox; code possession is the pilot's manual email check. Never reset
   // or mutate a pre-existing Auth user. admin.createUser sends no mail.
   authUser=await serverPost('/auth/v1/admin/users',{email,password,email_confirm:true,app_metadata:{kr_pilot_invite_claim:r.claim_id}});
  }catch{return reply(503,{status:'retry_login'})}
  const u=authUser?.user??authUser;
  if(!uuid.test(u?.id)||typeof u.email!=='string'||u.email.toLowerCase()!==email)return reply(503,{status:'retry_login'});
  try{
   const finished=await serverPost('/rest/v1/rpc/kr_invite_finish_service_v1',{p_id:r.invite_id,p_claim:r.claim_id,p_user:u.id});
   if(finished!==true)return reply(200,{status:'login'});
  }catch{return reply(200,{status:'login'})}
  return reply(200,{status:'created'});
 };
}
