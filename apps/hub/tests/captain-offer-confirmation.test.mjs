import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/driver.js',import.meta.url),'utf8');
const entry=source.slice(source.indexOf('async function acceptCaptainOffer('),source.indexOf('function openCaptainCancellation('));
function mount(){
 const calls=[];let paints=0,reply;
 const ctx={captainAuthBlocked:false,busy:false,tab:'requests',data:{current:null},
  change:body=>{calls.push({...body});return new Promise(r=>{reply=r;});},
  render(){paints++;}};
 vm.createContext(ctx);vm.runInContext(entry,ctx);
 return {ctx,calls,reply:v=>reply(v),paints:()=>paints};
}
test('captain opens only the successfully accepted matching trip',async()=>{
 const h=mount();
 const acceptance=h.ctx.acceptCaptainOffer('requested');
 h.ctx.data.current={id:'requested'};h.reply(true);await acceptance;
 assert.equal(h.ctx.tab,'trip');assert.equal(h.paints(),1);
 assert.deepEqual(h.calls,[{action:'accept',tripId:'requested'}]);
 assert.match(source,/if\(b.dataset.accept\)void acceptCaptainOffer\(b.dataset.accept\)/);
});
test('rejected accept, replacement trip or navigation away never opens another trip',async()=>{
 for(const mode of ['rejected','replacement','navigation','signed-out']){
  const h=mount();
  const acceptance=h.ctx.acceptCaptainOffer('requested');
  h.ctx.data.current={id:mode==='replacement'?'other':'requested'};
  if(mode==='navigation')h.ctx.tab='profile';
  if(mode==='signed-out')h.ctx.captainAuthBlocked=true;
  h.reply(mode!=='rejected');await acceptance;
  assert.equal(h.ctx.tab,mode==='navigation'?'profile':'requests',mode);
  assert.equal(h.paints(),0,mode);assert.equal(h.calls.length,1,mode);
 }
});
