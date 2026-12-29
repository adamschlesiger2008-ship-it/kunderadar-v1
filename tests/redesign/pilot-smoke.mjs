// Actual one-off public read against the approved isolated pilot project.
// No credentials except the browser publishable key; no signups/writes.
import {PILOT_URL,PILOT_KEY} from '../../redesign/pilot-config.mjs';
import {fetchPublicDirectory} from '../../redesign/model.mjs';
const result=await fetchPublicDirectory(PILOT_URL,PILOT_KEY,{enriched:true,signal:AbortSignal.timeout(15000)});
console.log('Live pilot directory REST read succeeded; visible profiles:',result.firms.length);
const settings=await fetch(PILOT_URL+'/auth/v1/settings',{method:'GET',headers:{apikey:PILOT_KEY,Accept:'application/json'},cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
if(!settings.ok)throw new Error('Public Auth settings endpoint failed: HTTP '+settings.status);
const data=await settings.json();
console.log('Live pilot Auth settings endpoint: OK; email provider:',data?.external?.email===true,'signup disabled:',data?.disable_signup===true,'email autoconfirm:',data?.mailer_autoconfirm===true);
