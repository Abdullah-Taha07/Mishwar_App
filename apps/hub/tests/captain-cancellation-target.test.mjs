import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/driver.js',import.meta.url),'utf8');
const entry=source.slice(source.indexOf('function openCaptainCancellation('),source.indexOf('// The in-app marker'));
function mount(request=async()=>({ok:true})){
 const calls=[],refreshes=[];
 let submit;
 const ctx={data:{current:{id:'trip-original',status:'arriving'}},busy:false,captainAuthBlocked:false,
  changeRevision:0,lastFullSync:123,
  window:{showTripCancellation(role,fn){assert.equal(role,'captain');submit=fn;}},
  api:payload=>{calls.push(payload);return request();},
  refresh:async flag=>{refreshes.push(flag);}};
 vm.createContext(ctx);vm.runInContext(entry,ctx);ctx.openCaptainCancellation();
 return {ctx,calls,refreshes,confirm:(fields={reason:'vehicle_issue',detail:''})=>submit(fields)};
}
test('captain cancellation does not target a replacement trip or a trip already in progress',async()=>{
 for(const current of [{id:'trip-replacement',status:'arriving'},{id:'trip-original',status:'riding'},null]){
  const h=mount();h.ctx.data.current=current;
  await assert.rejects(h.confirm(),/تغيّرت الرحلة/);
  assert.equal(h.calls.length,0);
 }
 assert.match(source,/hasAttribute\('data-driver-cancel'\)\)openCaptainCancellation\(\)/);
});
test('captain confirms only the original trip and refreshes status without duplicate sends',async()=>{
 let resolve;const h=mount(()=>new Promise(r=>{resolve=r;}));
 h.ctx.data.current.status='arrived';
 const submitted=h.confirm({reason:'vehicle_issue',detail:'',tripId:'other'});
 await assert.rejects(h.confirm(),/انتظر/);
 assert.equal(h.ctx.changeRevision,1);
 assert.deepEqual({...h.calls[0]},{action:'cancel',tripId:'trip-original',reason:'vehicle_issue',detail:''});
 resolve({ok:true});await submitted;
 assert.equal(h.calls.length,1);
 assert.deepEqual(h.refreshes,[true]);
 assert.equal(h.ctx.busy,false);
});
test('server rejection is displayed to the dialog and the dashboard refreshes',async()=>{
 const h=mount(async()=>{throw Error('رفض الخادم الإلغاء');});
 await assert.rejects(h.confirm(),/رفض الخادم الإلغاء/);
 assert.equal(h.calls.length,1);
 assert.deepEqual(h.refreshes,[true]);
 assert.equal(h.ctx.busy,false);
});
