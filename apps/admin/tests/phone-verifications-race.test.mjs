import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function harness(){
 const pending=[],nodes=new Map();
 const target={isConnected:true,innerHTML:'',textContent:'',scrollTop:0,querySelector(key){if(!this.innerHTML.includes('id="'+key.slice(1)+'"'))return null;if(!nodes.has(key))nodes.set(key,{innerHTML:'',value:'',textContent:''});return nodes.get(key)}};
 const c={Map,WeakMap,JSON,Promise,fetch(){const request=deferred();pending.push(request);return request.promise},setInterval(){},document:{hidden:false,querySelector:()=>null}};
 c.window=c;vm.createContext(c);vm.runInContext(readFileSync(new URL('../public/phone-verifications.js',import.meta.url),'utf8'),c);
 const reply=(n,configured,items=[])=>pending[n].resolve({ok:true,json:async()=>({smsConfigured:configured,items})});
 return {target,pending,reply,load:()=>c.renderPhoneVerifications(target)};
}
test('MAIN-ADMIN older phone-verification polls cannot overwrite a newer configuration response',async()=>{
 const h=harness(),old=h.load(),latest=h.load();h.reply(1,true);await latest;const html=h.target.innerHTML;
 h.reply(0,false);await old;assert.equal(h.target.innerHTML,html);assert.match(html,/يُرسل الرمز/);
});
test('MAIN-ADMIN a stale poll failure cannot replace a successful phone-verification view',async()=>{
 const h=harness(),old=h.load(),latest=h.load();h.reply(1,true);await latest;
 h.pending[0].reject(Error('stale request failed'));await old;assert.equal(h.target.textContent,'');assert.match(h.target.innerHTML,/يُرسل الرمز/);
});
test('MAIN-ADMIN a rejected poll cannot repaint a detached phone-verification page',async()=>{
 const h=harness(),load=h.load();h.target.isConnected=false;h.pending[0].reject(Error('offline'));await load;assert.equal(h.target.textContent,'');
});

test('A current poll failure keeps the last verified view and marks it stale until recovery',async()=>{
 const h=harness(),first=h.load();h.reply(0,true);await first;
 const html=h.target.innerHTML,notice=h.target.querySelector('#sms-update-status');
 const failed=h.load();h.pending[1].reject(Error('offline'));await failed;
 assert.equal(h.target.innerHTML,html);assert.match(notice.textContent,/آخر تحديث ناجح/);
 const retry=h.load();h.reply(2,true);await retry;
 assert.equal(h.target.innerHTML,html);assert.equal(notice.textContent,'');
});
test('First load failure offers a retry without displaying server internals',async()=>{
 const h=harness(),load=h.load();h.pending[0].reject(Error('server internal details'));await load;
 assert.doesNotMatch(h.target.innerHTML,/server internal details/);
 const retry=h.target.querySelector('#sms-retry').onclick();h.reply(1,true);await retry;
 assert.match(h.target.innerHTML,/يُرسل الرمز/);assert.doesNotMatch(h.target.innerHTML,/sms-retry/);
});

test('authorization loss removes verification records and search state, even for an unreadable error body',async()=>{
 for(const status of [401,403]){
  const h=harness(),first=h.load();
  h.reply(0,true,[{name:'Private fixture',phone:'0500000000',role:'rider'}]);await first;
  const list=h.target.querySelector('#sms-accounts'),search=h.target.querySelector('#sms-query');
  assert.match(list.innerHTML,/Private fixture/);
  search.oninput({target:{value:'Private fixture'}});
  const refresh=h.load();h.pending[1].resolve({ok:false,status,json:async()=>{throw Error('not JSON')}});await refresh;
  assert.equal(list.textContent,'');
  assert.equal(h.target.querySelector('#sms-accounts'),null);
  assert.match(h.target.innerHTML,/لم يعد حسابك مخوّلًا/);
  const resume=h.load();h.reply(2,true,[]);await resume;
  assert.doesNotMatch(h.target.innerHTML,/Private fixture|0500000000/);
 }
});
