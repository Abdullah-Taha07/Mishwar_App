import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/maps.js',import.meta.url),'utf8');
const start=source.indexOf('function bindBaseTileRecovery('),end=source.indexOf('let showMapFallback=',start);
assert.ok(start>=0&&end>start);
function setup(){
 let active=true,count=0,redraws=0,invalidations=0;
 const handlers={},timers=new Map(),notice={replaceChildren(...children){this.children=children}};
 const ctx=vm.createContext({document:{createElement:()=>({})},mapTileFallback:false,setTimeout(fn){timers.set(++count,fn);return count},clearTimeout:id=>timers.delete(id)});
 vm.runInContext(source.slice(start,end),ctx);
 const fallback=ctx.bindBaseTileRecovery({on:(name,fn)=>handlers[name]=fn,redraw(){redraws++}},
   {hasLayer:()=>active,invalidateSize(){invalidations++}},notice);
 handlers.add();
 return {notice,handlers,timers,ctx,fallback,remove(){active=false;handlers.remove()},stats:()=>[invalidations,redraws]};
}
test('blank base map times out, manual retry recovers when a tile arrives',()=>{
 const {notice,handlers,timers,stats}=setup(),[label,retry]=notice.children;
 assert.equal(notice.hidden,true);[...timers.values()][0]();
 assert.match(label.textContent,/غير متاحة/);assert.equal(retry.hidden,false);
 retry.onclick();assert.deepEqual(stats(),[1,1]);assert.equal(retry.hidden,true);
 handlers.tileload();assert.equal(notice.hidden,true);assert.equal(timers.size,0);
});
test('queue with no successful tile exposes retry; removed layer cannot redraw',()=>{
 const {notice,handlers,remove,stats}=setup();handlers.load();
 assert.equal(notice.children[1].hidden,false);remove();notice.children[1].onclick();
 assert.deepEqual(stats(),[0,0]);
});
test('successful OpenStreetMap fallback still identifies the provider',()=>{
 const {notice,handlers,ctx}=setup();ctx.mapTileFallback=true;handlers.tileload();
 assert.equal(notice.hidden,false);assert.match(notice.children[0].textContent,/OpenStreetMap/);
 assert.equal(notice.children[1].hidden,true);
});
