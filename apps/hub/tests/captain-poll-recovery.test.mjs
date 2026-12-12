import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/driver.js',import.meta.url),'utf8');
const handlers=source.slice(source.indexOf('let captainAuthBlocked=false;'),source.indexOf('async function change('));
const result=data=>({status:200,ok:true,json:async()=>data});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {resolve,promise};};
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function mount(fetcher){
 const timers=new Map(),calls=[],toasts=[],maps=[];
 let seq=0;
 const context={AbortController,Date,queueMicrotask,data:null,lastView:'',busy:false,polling:false,navigator:{onLine:true},
  window:{updateCaptainLiveMap:value=>maps.push(value)},toast:value=>toasts.push(value),render(){},
  setTimeout(fn,delay){const id=++seq;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
  fetch(_url,options){calls.push(options);return fetcher(options,calls.length);}};
 vm.createContext(context);vm.runInContext(handlers,context);
 return {calls,toasts,maps,timers,fire(){for(const t of [...timers.values()])t.fn();},call:code=>vm.runInContext(code,context)};
}

test('captain poll recovers when a read never responds; late unauthorized read cannot replace current state',async()=>{
 const late=deferred();
 const h=mount((_,n)=>n===1?late.promise:result({wallet:{balance:0},current:{id:'fixture-current'}}));
 const stuck=h.call('refresh()');await flush();
 const queued=h.call('refresh(true)');await queued;
 assert.equal(h.calls.length,1);
 assert.equal([...h.timers.values()][0].delay,10000);
 h.fire();await stuck;await flush();
 assert.equal(h.calls[0].signal.aborted,true);
 assert.deepEqual(h.calls.map(c=>JSON.parse(c.body).action),['session','session']);
 assert.equal(h.maps.at(-1).id,'fixture-current');
 assert.match(h.toasts[0],/تأخر تحديث الطلبات/);
 late.resolve({status:401});await flush();
 assert.equal(h.call('captainAuthBlocked'),false);
 assert.equal(h.timers.size,0);
});

test('deadline covers stalled JSON and never replays a command',async()=>{
 const stalled=deferred();
 const h=mount((_,n)=>n===1?{status:200,ok:true,json:()=>stalled.promise}:result({ok:true}));
 const watch=h.call("readDriverStatus('watch')");
 const error=watch.catch(e=>e);await flush();h.fire();assert.equal((await error).name,'TimeoutError');
 const confirmation=await h.call("api({action:'arrived',tripId:'test'})");
 assert.equal(confirmation.ok,true);
 assert.equal(h.calls.at(-1).signal,undefined);
 stalled.resolve({walletBalance:0});await flush();
 assert.deepEqual(h.calls.map(c=>JSON.parse(c.body).action),['watch','arrived']);
});
