import test from 'node:test';
import assert from 'node:assert/strict';
import {generateInviteCode,hashInviteCode,normalizeInviteDraft,normalizeInviteCode,normalizeInvites,validateInviteActivation} from '../../redesign/invite-model.mjs';
import {createHash} from 'node:crypto';
const code='KR-'+'A'.repeat(48);
test('invite codes have 192-bit random source, stable hash, strict email and password validation',async()=>{
 const a=generateInviteCode(),b=generateInviteCode();
 assert.match(a,/^KR-[0-9A-F]{48}$/);assert.notEqual(a,b);
 assert.equal(normalizeInviteCode(' '+code.toLowerCase()+' '),code);
 assert.equal(await hashInviteCode(code),createHash('sha256').update(code).digest('hex'));
 assert.throws(()=>normalizeInviteCode('123456'),/invitationskoden/);
 assert.deepEqual(normalizeInviteDraft({email:'FIRMA@example.invalid ',recipientName:'Fiktiv ',accountType:'company',deliveryConfirmed:true}),{email:'firma@example.invalid',recipientName:'Fiktiv',accountType:'company',deliveryConfirmed:true});
 assert.throws(()=>normalizeInviteDraft({email:'x@example.invalid',recipientName:'Test',accountType:'person',deliveryConfirmed:false}),/bekræft/);
 assert.deepEqual(normalizeInviteDraft({email:'kunde@example.invalid',recipientName:'Fiktiv kunde',accountType:'person',deliveryConfirmed:true}),{email:'kunde@example.invalid',recipientName:'Fiktiv kunde',accountType:'person',deliveryConfirmed:true});
 assert.throws(()=>normalizeInviteDraft({email:'x@example.invalid',recipientName:'Test',accountType:'admin',deliveryConfirmed:true}),/kontotype/);
 const activation={email:'FIRMA@example.invalid',code,password:'synthetic-passphrase',passwordConfirm:'synthetic-passphrase'};
 assert.deepEqual(validateInviteActivation(activation),{email:'firma@example.invalid',code,password:activation.password});
 assert.throws(()=>validateInviteActivation({...activation,passwordConfirm:'other'}),/ikke ens/);
 assert.throws(()=>validateInviteActivation({...activation,password:'æ'.repeat(37),passwordConfirm:undefined}),/72 bytes/);
});
test('operator list strips secret material and rejects malformed status and duplicate rows',()=>{
 const row={id:'10000000-0000-4000-8000-000000000001',email:'firma@example.invalid',recipient_name:'Fiktiv',account_type:'company',invite_status:'pending',created_at:'2026-12-31T12:00:00Z',expires_at:'2027-01-07T12:00:00Z',redeemed_at:null};
 assert.deepEqual(normalizeInvites([{...row,code_hash:'hidden',claim_id:'hidden'}]),[row]);
 assert.throws(()=>normalizeInvites([row,row]),/Ugyldig/);assert.throws(()=>normalizeInvites([{...row,account_type:'admin'}]),/Ugyldig/);
 assert.throws(()=>normalizeInvites([{...row,invite_status:'accepted'}]),/Ugyldig/);
});
