import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/driver-offers.js',import.meta.url),'utf8');
function mount(){
 const handlers=new Map(),timers=new Map();
 let now=10_000,seq=0,alerts=0,refreshes=0,clocks=[];
 class FakeDate extends Date{static now(){return now}}
 const context={state:'running',resume(){},currentTime:0,destination:{},
  createOscillator(){return {connect(){},frequency:{},start(){},stop(){}}},
  createGain(){return {connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}}}};
 const document={hidden:false,querySelectorAll:()=>clocks,querySelector:()=>({querySelector:()=>null,addEventListener(){}}),
  documentElement:{style:{setProperty(){}}},addEventListener:(name,handler)=>handlers.set(name,handler)};
 const ctx={document,navigator:{vibrate(){alerts++}},refresh(){refreshes++},data:{requests:[]},
  tab:'home',Date:FakeDate,setInterval:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq},
  clearInterval:id=>timers.delete(id),AudioContext:class{constructor(){return context}}};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(source,ctx);handlers.get('pointerdown')();
 return {ctx,sync:offers=>{ctx.data.requests=offers;ctx.syncDriverOffers(offers)},
  visible:()=>{document.hidden=false;handlers.get('visibilitychange')()},
  setClocks:v=>{clocks=v},tick:()=>[...timers.values()].find(t=>t.delay===1000).fn(),
  setTime:t=>{now=t},repeat:()=>[...timers.values()].find(t=>t.delay===4500)?.fn(),
  offer:(id,expiry)=>({id,offerExpiresAt:new Date(expiry).toISOString()}),alerts:()=>alerts,refreshes:()=>refreshes};
}

test('expired or undated offers do not alert or force the requests tab',()=>{
 const h=mount();h.sync([h.offer('expired',9_000),{id:'invalid'}]);
 assert.equal(h.alerts(),0);assert.equal(h.ctx.tab,'home');
 h.sync([h.offer('expired',9_000),h.offer('open',20_000)]);
 assert.equal(h.alerts(),1);assert.equal(h.ctx.tab,'requests');
});

test('visibility recovery refreshes without ringing an offer that expired in the background',()=>{
 const h=mount();h.ctx.document.hidden=true;h.sync([h.offer('open',15_000)]);
 assert.equal(h.alerts(),0);h.repeat();assert.equal(h.alerts(),0);
 h.setTime(15_000);h.visible();assert.equal(h.refreshes(),1);assert.equal(h.alerts(),0);
 h.repeat();h.sync([h.offer('next',30_000)]);assert.equal(h.alerts(),1);
});

test('a same-ID refreshed deadline replaces old expiry for the repeating alert',()=>{
 const h=mount();h.sync([h.offer('current',15_000)]);h.sync([h.offer('current',25_000)]);
 h.setTime(16_000);h.repeat();assert.equal(h.alerts(),2);
 h.setTime(25_000);h.repeat();assert.equal(h.alerts(),2);
});

function timerCard(value){
 const button={disabled:false};
 return {button,el:{textContent:'60',dataset:{offerClock:value},closest:s=>s==='article'?{querySelectorAll:()=>[button]}:null}};
}
test('expired countdowns disable offer actions and coalesce refreshes even when redrawn',()=>{
 const h=mount(),a=timerCard(new Date(9_000).toISOString()),b=timerCard(new Date(9_500).toISOString());
 h.setClocks([a.el,b.el]);h.tick();
 assert.equal(h.refreshes(),1);
 assert.ok(a.button.disabled&&b.button.disabled);
 const redrawn=timerCard(a.el.dataset.offerClock),invalid=timerCard('invalid');
 h.setClocks([redrawn.el,b.el,invalid.el]);h.tick();h.tick();
 assert.equal(h.refreshes(),1);
 assert.equal(redrawn.button.disabled,true);
 assert.equal(invalid.el.textContent,'0');assert.equal(invalid.button.disabled,true);
 const next=timerCard(new Date(11_500).toISOString());
 h.setClocks([redrawn.el,next.el]);h.tick();assert.equal(next.button.disabled,false);
 h.setTime(11_500);h.tick();assert.equal(next.button.disabled,true);assert.equal(h.refreshes(),2);
});
