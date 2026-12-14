import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/live-driver-map.js',import.meta.url),'utf8');
function mount(){
 let now=100000,seq=0;const handlers=new Map(),markers=[],timers=new Map(),frames=new Map();
 class Clock extends Date{static now(){return now}}
 const ctx={Date:Clock,data:{current:null},document:{querySelector:()=>({})},
  map:{on(){},setView(){},panInside(){}},performance:{now:()=>0},fetch:async()=>({ok:false}),
  setTimeout(fn,delay){timers.set(++seq,{fn,delay});return seq},clearTimeout:id=>timers.delete(id),
  requestAnimationFrame(fn){frames.set(++seq,fn);return seq},cancelAnimationFrame:id=>frames.delete(id),
  addEventListener:(n,fn)=>handlers.set(n,fn),
  L:{divIcon:x=>x,marker(){const m={removed:false,addTo(){return this},getLatLng:()=>({lat:24.7,lng:46.6}),remove(){this.removed=true}};markers.push(m);return m}}};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,markers,frames,timers,update(at=now){ctx.captainGPS={lat:24.7,lng:46.6,at};ctx.updateCaptainLiveMap(null)},
  stop(){ctx.captainGPS=null;handlers.get('mishwar-captain-location-state')()},elapse(ms){now+=ms;[...timers.values()].at(-1)?.fn()}};
}

test('captain map removes GPS and cancels animation when the location is cleared',()=>{
 const h=mount();h.update();assert.equal(h.markers.length,1);
 h.stop();assert.equal(h.markers[0].removed,true);assert.equal(h.frames.size,0);assert.equal(h.timers.size,0);
 h.update();assert.equal(h.markers.length,2);assert.equal(h.markers[1].removed,false);
});

test('captain map rejects an old fix and ages the visible marker without waiting for another server update',()=>{
 const h=mount();h.update(68000);assert.equal(h.markers.length,0);
 h.update();assert.equal(h.markers.length,1);
 h.elapse(30000);assert.equal(h.markers[0].removed,true);assert.equal(h.frames.size,0);
});
