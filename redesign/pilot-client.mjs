import {normalizeFeedback,validateFeedback,validateFeedbackStatus,FEEDBACK_STATUSES} from './feedback-model.mjs';
import {normalizeInbox,normalizeMessagePage,validateMessage,validateMessageStart} from './message-model.mjs';
import {normalizeQuotes,validateQuote} from './quote-model.mjs';
import {PILOT_URL,PILOT_KEY,PILOT_REDIRECT,PILOT_SIGNUP_ENABLED} from './pilot-config.mjs';
import {BRANCHES,safeWebsite,safeReviewLink,validateDraft,fetchPublicListing,isListingId} from './model.mjs';
import {normalizeBillingSettings,normalizeBillingSummary,normalizeBillingPlans,normalizeBillingRows,normalizeBillingHistory,validateTestBillingAction} from './billing-model.mjs';
import {normalizeInvites,normalizeInviteDraft,hashInviteCode,validateInviteActivation} from './invite-model.mjs';
import {normalizeLeadStages,normalizeCompanySubscription,validateLeadStage} from './company-model.mjs';
import {validateReviewDecision,normalizeQueue,normalizeCounts,normalizeActivity} from './operator-model.mjs';
export const REGIONS=['Hovedstaden','Sjælland','Syddanmark','Midtjylland','Nordjylland','Hele Danmark'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailPattern=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const trim=v=>String(v??'').trim();
const validEmail=v=>v.length<=254&&emailPattern.test(v);
const validPhone=v=>/^[+0-9 ()-]{5,30}$/.test(v)&&v.replace(/[^0-9]/g,'').length>=5&&v.replace(/[^0-9]/g,'').length<=17;
const companyFields='id,user_id,company_name,cvr,industry,work_type,description,city,region,contact_email,phone,website,public_contact_consent,approved,subscription_until,postal_code,hourly_price_dkk_incl_vat,price_note,review_profile_url';
export class PilotError extends Error{constructor(message,code='API'){super(message);this.name='PilotError';this.code=code;}}
export function validateCompany(input){
 const v={company_name:trim(input.company_name),cvr:trim(input.cvr),industry:trim(input.industry),work_type:trim(input.work_type),description:trim(input.description),city:trim(input.city),region:trim(input.region),contact_email:trim(input.contact_email),phone:trim(input.phone),website:trim(input.website),public_contact_consent:input.public_contact_consent===true,postal_code:trim(input.postal_code)||null,hourly_price_dkk_incl_vat:trim(input.hourly_price_dkk_incl_vat)===''?null:Number(input.hourly_price_dkk_incl_vat),price_note:trim(input.price_note)||null,review_profile_url:trim(input.review_profile_url)||null};
 if(v.company_name.length<2||v.company_name.length>160||!/^\d{8}$/.test(v.cvr)||!BRANCHES.includes(v.industry)||v.work_type.length<2||v.work_type.length>120||v.description.length>2000||v.city.length<2||v.city.length>120||!REGIONS.includes(v.region))throw new PilotError('Udfyld virksomhedens navn, CVR, branche, kompetencer, by og region.','VALIDATION');
 if(!validEmail(v.contact_email)||!validPhone(v.phone))throw new PilotError('Angiv en gyldig offentlig e-mail og telefon.','VALIDATION');
 if(v.website&&(v.website.length>300||!safeWebsite(v.website)))throw new PilotError('Hjemmesiden skal være en gyldig https-adresse.','VALIDATION');
 if(v.postal_code&&!/^\d{4}$/.test(v.postal_code))throw new PilotError('Postnummer skal være fire cifre.','VALIDATION');
 if(v.hourly_price_dkk_incl_vat!==null&&(!Number.isInteger(v.hourly_price_dkk_incl_vat)||v.hourly_price_dkk_incl_vat<1||v.hourly_price_dkk_incl_vat>100000))throw new PilotError('Vejledende timepris skal være et positivt heltal.','VALIDATION');
 if((v.price_note?.length??0)>200)throw new PilotError('Prisnoten må være højst 200 tegn.','VALIDATION');
 if(v.review_profile_url&&!safeReviewLink(v.review_profile_url))throw new PilotError('Anmeldelseslink skal være et gyldigt Trustpilot-profillink.','VALIDATION');
 if(!v.public_contact_consent)throw new PilotError('Bekræft, at kontaktoplysningerne er beregnet til offentlig visning.','VALIDATION');
 return v;
}
export function validateJob(input){
 const d={title:trim(input.title),branch:trim(input.branch),description:trim(input.description),area:trim(input.area),work_type:trim(input.work_type),phone:trim(input.phone),email:trim(input.email),consent:input.consent===true};
 const errors=validateDraft(d);if(d.work_type.length>160)errors.push('Specialet må være højst 160 tegn.');
 if(!validPhone(d.phone))errors.push('Angiv et gyldigt telefonnummer.');
 if(d.email&&!validEmail(d.email))errors.push('Angiv en gyldig e-mail eller lad feltet stå tomt.');
 if(!d.consent)errors.push('Giv samtykke til kontakt fra godkendte virksomheder i din branche.');
 if(errors.length)throw new PilotError(errors.join(' '),'VALIDATION');return d;
}

export function validateInquiry(input){
 const d={title:trim(input.title),description:trim(input.description),area:trim(input.area),phone:trim(input.phone),email:trim(input.email),consent:input.consent===true};
 const errors=validateDraft({...d,branch:BRANCHES[0]});
 if(!validPhone(d.phone))errors.push('Angiv et gyldigt telefonnummer.');
 if(d.email&&!validEmail(d.email))errors.push('Angiv en gyldig e-mail eller lad feltet stå tomt.');
 if(!d.consent)errors.push('Giv samtykke til kontakt fra den valgte virksomhed.');
 if(errors.length)throw new PilotError(errors.join(' '),'VALIDATION');return d;
}

// No SDK storage, cookies, refresh token or password persistence. This client
// receives only the public key for the isolated pilot and accepts no URL inputs.
export function createPilotClient({fetcher=globalThis.fetch,now=()=>Date.now()}={}){
 if(!/^https:\/\/vnsjcvjmrjzgyxnwauxk\.supabase\.co$/.test(PILOT_URL)||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(PILOT_KEY))throw new Error('Pilotdatabasen er ikke konfigureret.');
 let access=null,user=null,expires=0,epoch=0,pendingFactor=null;
 const clear=()=>{access=null;user=null;expires=0;pendingFactor=null;epoch++};
 function requireSession(){if(!access||!user||now()>=expires){clear();throw new PilotError('Din pilotsession er udløbet. Log ind igen.','AUTH')}return {access,user,epoch}}
 async function request(path,{method='GET',body,bearer,prefer,auth=false,signal}={}){
  if(typeof path!=='string'||!/^\/(?:auth|rest)\/v1\//.test(path)||path.includes('\\'))throw new PilotError('Ugyldig API-rute.');
  const url=new URL(path,PILOT_URL);if(url.origin!==PILOT_URL)throw new PilotError('Ugyldig API-rute.');
  const headers={apikey:PILOT_KEY,Accept:'application/json'};
  if(body!==undefined)headers['Content-Type']='application/json';
  if(prefer)headers.Prefer=prefer;
  if(bearer)headers.Authorization='Bearer '+bearer;
  let response;try{response=await fetcher(url.href,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal})}catch{throw new PilotError('Forbindelsen til pilotdatabasen kunne ikke oprettes. Prøv igen.','NETWORK')}
  if(!response.ok){
   if(auth&&(response.status===401)){throw new PilotError('Log ind igen for at fortsætte.','AUTH')}
   if(response.status===429)throw new PilotError('For mange forsøg. Vent lidt og prøv igen.','RATE');
   throw new PilotError('Handlingen kunne ikke gennemføres. Kontrollér oplysningerne og prøv igen.','API');
  }
  if(response.status===204)return null;
  try{return await response.json()}catch{throw new PilotError('Pilotdatabasen returnerede et uventet svar.','API')}
 }
 function query(path,params){return path+'?'+new URLSearchParams(params)}
 async function authenticated(path,opts={}){
  const session=requireSession();let result;try{result=await request(path,{...opts,bearer:session.access,auth:true})}catch(e){if(e.code==='AUTH'&&epoch===session.epoch)clear();throw e}
  if(epoch!==session.epoch)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');return result;
 }
 const table=(name,params)=>query('/rest/v1/'+name,params);
 const array=x=>{if(!Array.isArray(x))throw new PilotError('Uventet datasvar.');return x};
 const one=x=>{const a=array(x);if(a.length>1)throw new PilotError('Uventet datasvar.');return a[0]??null};
 const rpc=(name,body={})=>authenticated('/rest/v1/rpc/'+name,{method:'POST',body});
 const currentUser=()=>requireSession().user;
 async function signIn(email,password){
  email=trim(email);if(!validEmail(email)||typeof password!=='string'||!password)throw new PilotError('Indtast e-mail og adgangskode.','VALIDATION');
  clear();const ticket=epoch;
  let session;
  try{session=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}})}
  catch(e){if(e.code==='API')throw new PilotError('Login mislykkedes. Kontrollér e-mail, adgangskode og mailbekræftelse.','LOGIN');throw e}
  if(ticket!==epoch)throw new PilotError('Login blev afbrudt.','AUTH');
  const token=session?.access_token;const sec=Number(session?.expires_in);
  if(typeof token!=='string'||token.length<20||token.length>16000||!Number.isFinite(sec)||sec<=0)throw new PilotError('Ugyldigt login-svar.','LOGIN');
  const verified=await request('/auth/v1/user',{bearer:token});
  if(ticket!==epoch||typeof verified?.id!=='string'||!uuid.test(verified.id)||!verified.email_confirmed_at)throw new PilotError('Bekræft din e-mail før login.','LOGIN');
  access=token;expires=now()+Math.min(sec,3600)*1000;user={id:verified.id,email:trim(verified.email)};return {...user};
 }
 async function signUp(email,password){
  if(!PILOT_SIGNUP_ENABLED)throw new PilotError('Mailoprettelse afventer pilotens loginopsætning. En administrator kan oprette en bekræftet testkonto.','VALIDATION');
  email=trim(email);if(!validEmail(email)||typeof password!=='string'||password.length<12)throw new PilotError('Brug en gyldig e-mail og mindst 12 tegn i adgangskoden.','VALIDATION');
  await request(query('/auth/v1/signup',{redirect_to:PILOT_REDIRECT}),{method:'POST',body:{email,password}});
  // Never consume an unverified redirect token or keep a signup response token.
  return true;
 }
 async function signOut(){
  const previous=access;clear();
  if(!previous)return true;
  try{await request('/auth/v1/logout?scope=local',{method:'POST',bearer:previous});return true}catch{return false}
 }
 // Auth MFA uses only this user's verified session and the official Auth endpoints.
 async function operatorSecurity(){
  const r=one(await rpc('kr_operator_security_v1'));
  if(r===null)return null;
  const keys=['enabled','mfa_required','verified_totp','aal2','access_allowed'];
  if(!keys.every(k=>typeof r[k]==='boolean')||r.access_allowed!==(r.enabled&&((!r.mfa_required&&!r.verified_totp)||(r.verified_totp&&r.aal2))))throw new PilotError('Administratorens sikkerhed kunne ikke bekræftes.','AUTH');
  return Object.fromEntries(keys.map(k=>[k,r[k]]));
 }
 async function listTotpFactors(){
  const u=currentUser(),verified=await authenticated('/auth/v1/user');
  if(verified?.id!==u.id||!verified.email_confirmed_at)throw new PilotError('Kontobekræftelse mislykkedes. Log ind igen.','AUTH');
  const factors=verified.factors??[];
  if(!Array.isArray(factors)||factors.length>50)throw new PilotError('Uventet sikkerhedsstatus.','AUTH');
  return factors.filter(f=>f?.factor_type==='totp').map(f=>{
   if(!uuid.test(f.id)||!['verified','unverified'].includes(f.status))throw new PilotError('Uventet sikkerhedsstatus.','AUTH');
   return {id:f.id,status:f.status,name:trim(f.friendly_name).slice(0,100)||'Authenticator'};
  });
 }
 async function enrollTotp(){
  if(pendingFactor)throw new PilotError('Afslut først den igangværende opsætning.','VALIDATION');
  const r=await authenticated('/auth/v1/factors',{method:'POST',body:{factor_type:'totp',friendly_name:'KundeRadar '+crypto.randomUUID().slice(0,8),issuer:'KundeRadar'}});
  if(!uuid.test(r?.id)||r?.type!=='totp'||typeof r?.totp?.secret!=='string'||!/^[A-Z2-7]{16,128}={0,6}$/i.test(r.totp.secret))throw new PilotError('Opsætningsnøglen kunne ikke hentes.','API');
  pendingFactor=r.id;
  // Only a setup key, never the QR SVG or URI; neither key nor token persisted.
  return {id:r.id,secret:r.totp.secret};
 }
 async function cancelTotpEnrollment(id){
  if(id!==pendingFactor||!uuid.test(id))throw new PilotError('Ugyldig, ufærdig opsætning.','VALIDATION');
  const factors=await listTotpFactors();
  if(!factors.some(f=>f.id===id&&f.status==='unverified'))throw new PilotError('Opsætningen kunne ikke afbrydes sikkert. Log ind igen.','AUTH');
  await authenticated('/auth/v1/factors/'+id,{method:'DELETE'});pendingFactor=null;return true;
 }
 async function verifyTotp(id,code){
  if(!uuid.test(id)||typeof code!=='string'||!/^\d{6}$/.test(code))throw new PilotError('Indtast den 6-cifrede kode fra din authenticator.','VALIDATION');
  const start=requireSession(),factors=await listTotpFactors();
  if(!factors.some(f=>f.id===id&&(f.status==='verified'||f.status==='unverified'&&id===pendingFactor)))throw new PilotError('Authenticatoren kunne ikke bekræftes.','AUTH');
  const challenge=await authenticated('/auth/v1/factors/'+id+'/challenge',{method:'POST',body:{}});
  if(!uuid.test(challenge?.id))throw new PilotError('Koden kunne ikke udfordres.','API');
  let result;
  try{result=await authenticated('/auth/v1/factors/'+id+'/verify',{method:'POST',body:{challenge_id:challenge.id,code}})}
  catch(err){if(err.code==='API')throw new PilotError('Koden kunne ikke bekræftes. Kontrollér koden og prøv igen.','MFA');throw err}
  const token=result?.access_token,sec=Number(result?.expires_in);
  if(typeof token!=='string'||token.length<20||token.length>16000||!Number.isFinite(sec)||sec<=0)throw new PilotError('Sikker session kunne ikke bekræftes. Log ind igen.','AUTH');
  const verified=await request('/auth/v1/user',{bearer:token});
  if(start.epoch!==epoch||now()>=expires||verified?.id!==start.user.id||!verified.email_confirmed_at)throw new PilotError('Sessionen er ændret. Log ind igen.','AUTH');
  access=token;expires=now()+Math.min(sec,3600)*1000;pendingFactor=null;epoch++;return true;
 }
 async function requireOperatorMfa(){if(await rpc('kr_operator_require_mfa_v1')!==true)throw new PilotError('Totrinsbeskyttelse kunne ikke bekræftes.','AUTH');return true;}
 async function operatorInvites(){return normalizeInvites(await rpc('kr_operator_invites_v2'))}
 async function createOperatorInvite(d){
  let clean;try{clean=normalizeInviteDraft(d)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  if(!uuid.test(d.id)||typeof d.hash!=='string'||!/^[0-9a-f]{64}$/.test(d.hash))throw new PilotError('Ugyldig invitation.','VALIDATION');
  const result=await rpc('kr_operator_create_invite_v2',{p_id:d.id,p_email:clean.email,p_recipient_name:clean.recipientName,p_code_hash:d.hash,p_delivery_confirmed:true,p_account_type:clean.accountType});
  if(result!==d.id)throw new PilotError('Invitationen kunne ikke bekræftes.','API');return result;
 }
 async function revokeOperatorInvite(id){
  if(!uuid.test(id))throw new PilotError('Ugyldig invitation.','VALIDATION');
  return await rpc('kr_operator_revoke_invite_v1',{p_id:id})===true;
 }
 async function redeemPilotInvite(code){
  let hash;try{hash=await hashInviteCode(code)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  if(await rpc('kr_pilot_redeem_invite_v1',{p_code_hash:hash})!==true)throw new PilotError('Koden er ugyldig eller udløbet, eller invitationen passer ikke til din bekræftede e-mail.','INVITE');
  return true;
 }
 async function activatePilotInvite(input){
  if(user||access)throw new PilotError('Log ud, før du aktiverer en ny konto.','VALIDATION');
  let clean;try{clean=validateInviteActivation(input)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const ticket=epoch;let response,result;
  try{
   response=await fetcher(PILOT_URL+'/functions/v1/kr-pilot-invite',{method:'POST',headers:{apikey:PILOT_KEY,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(clean),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
   result=await response.json();
  }catch{throw new PilotError('Oprettelsen kunne ikke bekræftes. Prøv at logge ind med din valgte adgangskode, eller vent tre minutter og forsøg igen.','NETWORK')}
  if(epoch!==ticket)throw new PilotError('Oprettelsen blev afbrudt.','AUTH');
  if(response.ok&&['created','existing','login'].includes(result?.status))return result.status;
  if(result?.status==='busy')throw new PilotError('En oprettelse er i gang. Prøv at logge ind, eller vent tre minutter.','INVITE');
  if(result?.status==='invalid')throw new PilotError('Kontrollér invitationskoden, e-mailen og adgangskoden. Koden kan være udløbet, brugt eller tilbagekaldt.','INVITE');
  throw new PilotError('Oprettelsen kunne ikke bekræftes. Prøv at logge ind, eller vent tre minutter og forsøg igen.','INVITE');
 }
 async function getProfile(){
  const u=currentUser();return one(await authenticated(table('kr_profiles',{select:'user_id,account_type,display_name',user_id:'eq.'+u.id,limit:'1'})));
 }
 async function createProfile(type,name){
  const u=currentUser();name=trim(name);
  if(type!=='person'||name.length<2||name.length>160)throw new PilotError('Virksomhedskonti kræver en invitation. Vælg privatkunde og angiv et navn på 2–160 tegn.','VALIDATION');
  return one(await authenticated('/rest/v1/kr_profiles?select=user_id,account_type,display_name',{method:'POST',body:{user_id:u.id,account_type:type,display_name:name},prefer:'return=representation'}));
 }
 async function getCompany(){
  const u=currentUser();return one(await authenticated(table('kr_service_listings',{select:companyFields,user_id:'eq.'+u.id,limit:'1'})));
 }
 async function saveCompany(input){
  const u=currentUser(),v=validateCompany(input);
  const old=await getCompany();
  if(old){if(!uuid.test(old.id))throw new PilotError('Ugyldig profil.');return one(await authenticated(table('kr_service_listings',{id:'eq.'+old.id,user_id:'eq.'+u.id,select:companyFields}),{method:'PATCH',body:v,prefer:'return=representation'}))}
  return one(await authenticated('/rest/v1/kr_service_listings?select='+encodeURIComponent(companyFields),{method:'POST',body:{...v,user_id:u.id},prefer:'return=representation'}));
 }
 async function withdrawCompany(id){
  const u=currentUser();if(!uuid.test(id))throw new PilotError('Ugyldig profil.');
  return one(await authenticated(table('kr_service_listings',{id:'eq.'+id,user_id:'eq.'+u.id,select:companyFields}),{method:'PATCH',body:{public_contact_consent:false},prefer:'return=representation'}));
 }
 async function publishJob(input,id){
  const d=validateJob(input);if(typeof id!=='string'||!uuid.test(id))throw new PilotError('Ugyldigt opgave-ID.');
  const result=await rpc('kr_publish_job_v1',{p_request_id:id,p_title:d.title,p_description:d.description,p_city:d.area,p_industry:d.branch,p_work_type:d.work_type,p_phone:d.phone,p_email:d.email||null,p_allow_verified_company_contact:true});
  if(result!==id)throw new PilotError('Opgaven kunne ikke bekræftes. Se dine opgaver.');return result;
 }
 async function closeJob(id){if(!uuid.test(id))throw new PilotError('Ugyldigt opgave-ID.');return (await rpc('kr_close_job_v1',{p_job_id:id}))===true}
 async function deleteClosedJob(id){if(!uuid.test(id))throw new PilotError('Ugyldigt opgave-ID.');return (await rpc('kr_delete_closed_job_v1',{p_job_id:id}))===true}
 async function contact(id){if(!uuid.test(id))throw new PilotError('Ugyldigt opgave-ID.');return one(await rpc('kr_job_contact_v1',{p_job_id:id}))}
 async function targetListing(id){
  if(!isListingId(id))throw new PilotError('Ugyldig virksomhedsprofil.','VALIDATION');
  try{return await fetchPublicListing(PILOT_URL,PILOT_KEY,id,{fetcher,now:new Date(now())})}catch{throw new PilotError('Virksomhedsprofilen kunne ikke hentes. Prøv igen.','NETWORK')}
 }
 async function createInquiry(input,listingId,id){
  const d=validateInquiry(input);
  if(!isListingId(listingId)||!uuid.test(id))throw new PilotError('Ugyldigt forespørgsels-ID.','VALIDATION');
  const result=await rpc('kr_create_inquiry_v1',{p_request_id:id,p_listing_id:listingId,p_title:d.title,p_description:d.description,p_city:d.area,p_phone:d.phone,p_email:d.email||null,p_allow_contact:true});
  if(result!==id)throw new PilotError('Forespørgslen kunne ikke bekræftes. Se dine forespørgsler.');return result;
 }
 async function closeInquiry(id){if(!uuid.test(id))throw new PilotError('Ugyldig forespørgsel.');return (await rpc('kr_close_inquiry_v1',{p_inquiry_id:id}))===true}
 async function deleteClosedInquiry(id){if(!uuid.test(id))throw new PilotError('Ugyldig forespørgsel.');return (await rpc('kr_delete_closed_inquiry_v1',{p_inquiry_id:id}))===true}
 async function inquiryContact(id){if(!uuid.test(id))throw new PilotError('Ugyldig forespørgsel.');return one(await rpc('kr_inquiry_contact_v1',{p_inquiry_id:id}))}
 async function inquiryCount(){const n=await rpc('kr_company_inquiry_count_v1');if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0)throw new PilotError('Uventet antal forespørgsler.');return n}
 async function messageInbox(){
  const rows=await rpc('kr_message_inbox_v1');
  try{return normalizeInbox(rows)}catch(err){throw new PilotError(err.message,'API')}
 }
 async function startMessageThread(kind,sourceId,quoteId=null){
  try{validateMessageStart(kind,sourceId,quoteId)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const result=await rpc('kr_message_start_v1',{p_kind:kind,p_source_id:sourceId,p_quote_id:quoteId});
  if(!uuid.test(String(result)))throw new PilotError('Samtalen kunne ikke bekræftes.');
  return result;
 }
 async function messagePage(threadId,beforeId=null){
  if(!uuid.test(threadId)||(beforeId!==null&&!uuid.test(beforeId)))throw new PilotError('Ugyldig samtale.','VALIDATION');
  const rows=await rpc('kr_message_thread_v1',{p_thread_id:threadId,p_before_id:beforeId});
  try{return normalizeMessagePage(rows)}catch(err){throw new PilotError(err.message,'API')}
 }
 async function sendMessage(threadId,requestId,body){
  let clean;try{clean=validateMessage(threadId,requestId,body)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const result=await rpc('kr_message_send_v1',{p_thread_id:threadId,p_request_id:requestId,p_body:clean});
  if(!uuid.test(String(result)))throw new PilotError('Beskeden kunne ikke bekræftes.');
  return result;
 }
 async function markMessagesRead(threadId,ids){
  if(!uuid.test(threadId)||!Array.isArray(ids)||ids.length>50||ids.some(id=>!uuid.test(id)))throw new PilotError('Ugyldige beskeder.','VALIDATION');
  const n=await rpc('kr_message_mark_read_v1',{p_thread_id:threadId,p_message_ids:[...new Set(ids)]});
  if(!Number.isInteger(n)||n<0||n>ids.length)throw new PilotError('Læsestatus kunne ikke bekræftes.');
  return n;
 }
 async function quoteRows(role){
  const rows=await rpc(role==='company'?'kr_company_quotes_v1':'kr_customer_quotes_v1');
  try{return normalizeQuotes(rows)}catch(err){throw new PilotError(err.message,'API')}
 }
 async function saveQuote(kind,id,price,note,version=null){
  let d;try{d=validateQuote(kind,id,price,note,version)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const result=await rpc('kr_company_save_quote_v1',{p_kind:kind,p_source_id:id,p_price_dkk:d.price,p_note:d.note,p_version:d.version});
  if(!uuid.test(String(result)))throw new PilotError('Prisforslaget kunne ikke bekræftes. Opdatér før nyt forsøg.');
  return result;
 }
 async function withdrawQuote(q){
  if(!uuid.test(q?.quote_id)||!uuid.test(q?.version))throw new PilotError('Ugyldigt prisforslag.','VALIDATION');
  if(await rpc('kr_company_withdraw_quote_v1',{p_quote_id:q.quote_id,p_version:q.version})!==true)throw new PilotError('Tilbagetrækningen kunne ikke bekræftes.');
 }
 async function chooseQuote(q,interested){
  if(!uuid.test(q?.quote_id)||!uuid.test(q?.version)||typeof interested!=='boolean')throw new PilotError('Ugyldigt prisforslag.','VALIDATION');
  if(await rpc('kr_customer_choose_quote_v1',{p_quote_id:q.quote_id,p_version:q.version,p_interested:interested})!==true)throw new PilotError('Interessen kunne ikke bekræftes.');
 }
 async function companyLeadStages(){return normalizeLeadStages(await rpc('kr_company_lead_stages_v1'))}
 async function companySubscription(){const v=one(await rpc('kr_company_subscription_v1'));if(!v)throw new PilotError('Abonnementsstatus kunne ikke bekræftes.','API');return normalizeCompanySubscription(v)}
 async function setLeadStage(kind,id,stage){
  try{validateLeadStage(kind,id,stage)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const result=await rpc('kr_company_set_lead_stage_v1',{p_kind:kind,p_source_id:id,p_stage:stage});
  if(result!==stage)throw new PilotError('Arbejdsstatus kunne ikke bekræftes.');
  return result;
 }
 async function decideReview(row,action,reason,checks){
  try{validateReviewDecision(row,action,reason,checks)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const result=await rpc('kr_operator_decide_v1',{p_listing_id:row.id,p_review_version:row.review_version,p_action:action,p_reason_code:reason,p_checks_completed:checks===true});
  if(result!==({approve:'active',request_changes:'changes_requested',revoke:'revoked'})[action])throw new PilotError('Beslutningen kunne ikke bekræftes.');
  return result;
 }
 function billingMode(mode){if(!['live','test'].includes(mode))throw new PilotError('Ugyldig betalingstilstand.','VALIDATION');return mode}
 async function billingRows(mode,{status='all',plan=null,search='',offset=0}={}){
  return normalizeBillingRows(await rpc('kr_billing_rows_v1',{p_mode:billingMode(mode),p_status:status,p_plan:plan,p_search:search,p_offset:offset}));
 }
 async function billingTestAction(row,action,plan,requestId){
  try{validateTestBillingAction(row,action,plan,requestId)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const result=await rpc('kr_billing_test_action_v1',{p_request_id:requestId,p_listing_id:row.listing_id,p_identity_version:row.identity_version,p_action:action,p_plan:plan});
  if(result!==({start:'paying',renew:'paying',past_due:'past_due',cancel:'former'})[action])throw new PilotError('Testhandlingen kunne ikke bekræftes.');
  return result;
 }
 async function submitFeedback(requestId,category,body){
  let d;try{d=validateFeedback(category,body)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  if(!uuid.test(requestId))throw new PilotError('Ugyldig feedbackforespørgsel.','VALIDATION');
  const result=await rpc('kr_feedback_submit_v1',{p_request_id:requestId,p_category:d.category,p_body:d.body});
  if(!uuid.test(String(result)))throw new PilotError('Feedback kunne ikke bekræftes.');
  return result;
 }
 async function operatorFeedback(filter='all'){
  if(filter!=='all'&&!Object.hasOwn(FEEDBACK_STATUSES,filter))throw new PilotError('Ugyldig feedbackstatus.','VALIDATION');
  const rows=await rpc('kr_operator_feedback_v1',{p_status:filter});
  return normalizeFeedback(rows);
 }
 async function setFeedbackStatus(row,status){
  try{validateFeedbackStatus(row,status)}catch(err){throw new PilotError(err.message,'VALIDATION')}
  const result=await rpc('kr_operator_feedback_status_v1',{p_id:row.id,p_expected:row.status,p_status:status});
  if(result!==status)throw new PilotError('Feedbackstatus kunne ikke bekræftes.');
  return result;
 }
 return {submitFeedback,ownFeedback:async()=>normalizeFeedback(await rpc('kr_feedback_mine_v1'),20),operatorFeedback,setFeedbackStatus,billingSettings:async()=>normalizeBillingSettings(one(await rpc('kr_billing_settings_v1'))),
  billingSummary:async mode=>normalizeBillingSummary(one(await rpc('kr_billing_summary_v1',{p_mode:billingMode(mode)}))),
  billingPlans:async mode=>normalizeBillingPlans(await rpc('kr_billing_plans_v1',{p_mode:billingMode(mode)})),billingRows,billingTestAction,
  billingHistory:async mode=>normalizeBillingHistory(await rpc('kr_billing_history_v1',{p_mode:billingMode(mode)})),
  operatorSecurity,listTotpFactors,enrollTotp,cancelTotpEnrollment,verifyTotp,requireOperatorMfa,sessionExpiresAt:()=>expires,
  operatorInvites,createOperatorInvite,revokeOperatorInvite,redeemPilotInvite,activatePilotInvite,
  accountRoute:async()=>{const route=await rpc('kr_pilot_account_route_v1');if(!['operator','account'].includes(route))throw new PilotError('Kontotypen kunne ikke bekræftes. Prøv at logge ind igen.','AUTH');return route},
  isOperator:async()=>(await rpc('kr_is_operator_v1'))===true,
  operatorActivity:async()=>normalizeActivity(one(await rpc('kr_operator_activity_v1'))),
  operatorQueue:async()=>normalizeQueue(await rpc('kr_operator_queue_v1')),operatorCounts:async()=>normalizeCounts(await rpc('kr_operator_counts_v1')),
  listingReview:async()=>one(await rpc('kr_my_listing_review_v1')),decideReview,
  targetListing,createInquiry,closeInquiry,deleteClosedInquiry,inquiryContact,inquiryCount,companyLeadStages,companySubscription,setLeadStage,messageInbox,startMessageThread,messagePage,sendMessage,markMessagesRead,customerQuotes:()=>quoteRows('customer'),companyQuotes:()=>quoteRows('company'),saveQuote,withdrawQuote,chooseQuote,
  myInquiries:async()=>array(await rpc('kr_my_inquiries_v1')),companyInquiries:async()=>array(await rpc('kr_company_inquiries_v1')),
  legacyPrivateProfileAllowed:async()=>(await rpc('kr_legacy_private_profile_allowed_v1'))===true,
  signIn,signUp,signOut,clear,getProfile,createProfile,getCompany,saveCompany,withdrawCompany,publishJob,closeJob,deleteClosedJob,contact,
  myJobs:async()=>array(await rpc('kr_my_jobs_v1')),relevantJobs:async()=>array(await rpc('kr_relevant_jobs_v1')),
  tenders:async()=>array(await rpc('kr_relevant_tenders_v1')),dashboard:async()=>one(await rpc('kr_company_dashboard_v1')),session:()=>user?{...user}:null};
}
