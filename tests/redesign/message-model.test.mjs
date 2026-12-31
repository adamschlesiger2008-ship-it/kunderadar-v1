import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMessageStart,validateMessage,normalizeInbox,normalizeMessagePage,mergeMessagePages,incomingUnread,unreadCount} from '../../redesign/message-model.mjs';
import {renderInbox,messageBadge} from '../../redesign/message-ui.mjs';
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',j='20000000-0000-4000-8000-000000000001';
const time='2026-12-29T10:00:00Z',thread={thread_id:a,kind:'job',source_id:j,source_title:'Testopgave',counterpart:'Fiktiv A',updated_at:time,unread_count:2};
const m={message_id:b,direction:'theirs',body:'Fiktiv besked',created_at:time,unread:true};
test('message initiation and content stay scoped, bounded, and text only',()=>{
 assert.doesNotThrow(()=>validateMessageStart('job',j,a));assert.doesNotThrow(()=>validateMessageStart('inquiry',j));
 for(const args of [['job',j,null],['inquiry',j,a],['tender',j,a],['job','wrong',a]])assert.throws(()=>validateMessageStart(...args));
 assert.equal(validateMessage(a,b,'  Hej  '),'Hej');assert.throws(()=>validateMessage(a,b,'\n\t'));assert.throws(()=>validateMessage(a,b,'x'.repeat(1501)));
 assert.throws(()=>validateMessage(a,'fake','Hej'));
});
test('inbox parser strips private fields, rejects malformed counts, messages and duplicate IDs',()=>{
 const rows=normalizeInbox([{...thread,customer_id:'private',phone:'secret'}]);
 assert.deepEqual(rows,[thread]);assert.equal(unreadCount(rows),2);assert.throws(()=>normalizeInbox([thread,thread]));
 for(const invalid of [{...thread,unread_count:-1},{...thread,unread_count:1001},{...thread,kind:'tender'},{...thread,updated_at:'oops'}])assert.throws(()=>normalizeInbox([invalid]));
 const page=normalizeMessagePage([{...m,sender_id:'private',request_id:'private'}]);assert.deepEqual(page,[m]);
 assert.deepEqual(incomingUnread(page),[b]);assert.deepEqual(mergeMessagePages(page,page),page);
 for(const invalid of [{...m,direction:'mine'},{...m,unread:'true'},{...m,body:''},{...m,created_at:'oops'}])assert.throws(()=>normalizeMessagePage([invalid]));
 assert.throws(()=>normalizeMessagePage([m,m]));
});
test('message rendering escapes all input, caps badge and shows only actual conversations',()=>{
 const x='<img src=x onerror=alert(1)>',html=renderInbox({threads:[{...thread,source_title:x}],selected:a,messages:[{...m,body:x}],draft:x,hasOlder:true});
 assert.ok(!html.includes(x));assert.match(html,/&lt;img/);assert.match(html,/Vis ældre beskeder/);assert.match(html,/Send besked/);
 assert.match(messageBadge([{...thread,unread_count:111}]),/99\+/);assert.match(messageBadge([]),/hidden/);
 assert.match(renderInbox({threads:[],isCompany:true,active:false}),/godkendt/);
});
