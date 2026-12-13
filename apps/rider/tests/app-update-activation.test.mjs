import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=app=>readFileSync(new URL(`../../${app}/public/app-update.js`,import.meta.url),'utf8');
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function fixture(app,state='installed'){
 const old={state:'activated'},target={state,postMessage(){messages++;}};
 const registration={active:old,waiting:target,update:async()=>{}};
 const service=new EventTarget();service.controller=old;service.getRegistration=async()=>registration;
 const timers=new Map(),nodes=new Map();let seq=0,reloads=0,messages=0,saved='v-old';
 const dialog={setAttribute(){},style:{},showModal(){},querySelector:id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);}};
 const c={navigator:{serviceWorker:service},fetch:async()=>({ok:true,json:async()=>({version:'v-new'})}),
  localStorage:{getItem:()=>saved,setItem:(_,v)=>{saved=v;}},location:{reload(){reloads++;}},
  document:{hidden:false,body:{append(){}},createElement:()=>dialog,querySelector:()=>null,addEventListener(){}},
  setTimeout(fn,delay){const id=++seq;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id)};
 c.window={addEventListener(){}};vm.runInNewContext(source(app),c);
 return {service,target,registration,timers,dialog,saved:()=>saved,reloads:()=>reloads,messages:()=>messages};
}

for(const app of ['rider','hub']){
 test(app+' keeps the old version recorded when activation times out or an unrelated worker takes control',async()=>{
  const h=fixture(app);await flush();
  const button=h.dialog.querySelector('#accept-app-update');
  const run=button.onclick({target:button});await flush();
  assert.equal(h.messages(),1);
  h.service.controller={state:'activated'};h.service.dispatchEvent(new Event('controllerchange'));
  await flush();assert.equal(h.reloads(),0);
  [...h.timers.values()].find(t=>t.delay===6000).fn();
  await run;
  assert.equal(h.saved(),'v-old');assert.equal(h.reloads(),0);assert.equal(button.disabled,false);
  assert.match(h.dialog.querySelector('#app-update-error').textContent,/أعد المحاولة/);
 });
 test(app+' accepts and reloads only after the waiting worker becomes the controller',async()=>{
  const h=fixture(app);await flush();
  const button=h.dialog.querySelector('#accept-app-update');
  const run=button.onclick({target:button});await flush();
  h.service.controller=h.target;h.service.dispatchEvent(new Event('controllerchange'));
  await run;
  assert.equal(h.saved(),'v-new');assert.equal(h.reloads(),1);assert.equal(h.timers.size,0);
 });
}
