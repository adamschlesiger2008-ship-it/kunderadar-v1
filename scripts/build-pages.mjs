// Explicit static publishing allowlist. Do not switch production Cloudflare output
// until the owner has reviewed the preview and verified every existing route.
// Legacy public feed retained for backward compatibility; remove after subscriber
// feed cutover. No internal tools, tests, recovery, docs or secret files copied.
import {mkdir,copyFile,lstat,access,rm} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const output=join(root,'dist');
const manifest=[
 'index.html','find-hjaelper.html','konto.html','priser.html','reset-password.html','udbud.html',
 'styles.css','pricing.css','app.js','auth.js','auth-config.js','data.js','sync-auth.js','marketplace.js','data/opportunities.json',
 '_headers',
 'redesign/index.html','redesign/pilot.html','redesign/operator.html','redesign/operator-model.mjs','redesign/billing-model.mjs','redesign/billing-ui.mjs','redesign/operator-ui.mjs','redesign/pilot-config.mjs','redesign/pilot-client.mjs','redesign/pilot-ui.mjs','redesign/design.css','redesign/app.mjs','redesign/model.mjs','redesign/dashboard-data.mjs','redesign/company-model.mjs','redesign/invite-model.mjs','redesign/quote-model.mjs','redesign/message-model.mjs','redesign/message-ui.mjs','redesign/feedback-model.mjs','redesign/feedback-ui.mjs','redesign/assets/house-terrace.webp','redesign/assets/radar.png'
];
// Verify all sources before touching build output. Never follow symlinks.
for(const rel of manifest){const source=join(root,rel);const st=await lstat(source);if(!st.isFile()||st.isSymbolicLink())throw new Error('Invalid source: '+rel);await access(source);}
try{const st=await lstat(output);if(!st.isDirectory()||st.isSymbolicLink())throw new Error('Unsafe dist output');await rm(output,{recursive:true});}catch(err){if(err.code!=='ENOENT')throw err;}
for(const rel of manifest){const target=join(output,rel);await mkdir(dirname(target),{recursive:true});await copyFile(join(root,rel),target);}
console.log('Cloudflare static allowlist:',manifest.length,'files copied to dist.');
