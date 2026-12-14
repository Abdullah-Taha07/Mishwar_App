import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/live-driver-map.js',import.meta.url),'utf8');
function mount(){
 let now=100000,seq=0;const handlers=new Map(),markers=[],roads=[],timers=new Map(),frames=new Map();
 class Clock extends Date{static now(){return now}}
 const ctx={Date:Clock,data:{current:null},document:{querySelector:()=>({})},
  map:{on(){},setView(){},panInside(){},invalidateSize(){},fitBounds(){}},escapeHtml:String,performance:{now:()=>0},fetch:async()=>({ok:false}),
  setTimeout(fn,delay){timers.set(++seq,{fn,delay});return seq},clearTimeout:id=>timers.delete(id),
  requestAnimationFrame(fn){frames.set(++seq,fn);return seq},cancelAnimationFrame:id=>frames.delete(id),
  addEventListener:(n,fn)=>handlers.set(n,fn),
  L:{divIcon:x=>x,marker(position){const m={position,removed:false,bindTooltip(){return this},addTo(){return this},getLatLng:()=>({lat:24.7,lng:46.6}),remove(){this.removed=true}};markers.push(m);return m},polyline(){const r={removed:false,addTo(){return this},remove(){this.removed=true}};roads.push(r);return r}}};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,markers,roads,frames,timers,update(at=now){ctx.captainGPS={lat:24.7,lng:46.6,at};ctx.updateCaptainLiveMap(null)},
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

const activeTrip=()=>({id:'same-trip',status:'riding',pickup:{name:'Pickup',lat:24.7,lng:46.6},
 destination:{name:'Old destination',lat:24.71,lng:46.61},route:{geometry:{coordinates:[[46.6,24.7],[46.61,24.71]]}}});
test('changing a destination on the same trip replaces its old map pin and absent route',()=>{
 const h=mount(),t=activeTrip();h.ctx.updateCaptainLiveMap(t);
 assert.equal(h.markers.length,2);assert.equal(h.roads.length,1);
 h.ctx.updateCaptainLiveMap({...t,destination:{name:'New destination',lat:24.72,lng:46.62},route:null});
 assert.equal(h.markers[1].removed,true);assert.equal(h.markers[3].position[0],24.72);
 assert.equal(h.roads[0].removed,true);
});
test('a completed or cancelled trip cannot leave pins or route visible on the captain map',()=>{
 for(const status of ['completed','cancelled']){
  const h=mount(),t=activeTrip();h.ctx.updateCaptainLiveMap(t);h.ctx.updateCaptainLiveMap({...t,status});
  assert.equal(h.markers.length,2);assert.ok(h.markers.every(m=>m.removed));assert.equal(h.roads[0].removed,true);
 }
});
