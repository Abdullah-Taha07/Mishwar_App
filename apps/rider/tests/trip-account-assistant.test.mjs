import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const module=readFileSync(new URL('../public/trip-account-assistant.js',import.meta.url),'utf8');
function fixture({authenticated=true}={}){
 let profile={name:'اسم محلي حالي',ticket:{owner:1}},current=1,opened=0,writeError;
 const calls=[],el=new Map(),root={querySelector(selector){if(!el.has(selector))el.set(selector,{});return el.get(selector)}};
 const c={showRiderAccountSettings(){},MishwarAccountContext:{isCurrent:t=>t?.owner===current},
  MishwarRiderDisplayName:{read:()=>authenticated?profile:null,save:async(...args)=>{
   calls.push(args);if(writeError)throw writeError;return args[1];
  }}};
 c.window=c;vm.runInNewContext(module,c);
 const assistant=c.MishwarRiderAccountAssistant.mount(root,{input:{focus(){}},openPhone(){opened++}});
 return {assistant,calls,el,changed:()=>{current++},opened:()=>opened,error:status=>{writeError={status}}};
}
test('name change only saves after separate trusted confirm; old and new are visible, no original settings overwritten',async()=>{
 const h=fixture();
 assert.equal(h.assistant.handle('غيّر اسمي'),true);
 assert.match(h.el.get('[data-account-assistant-status]').textContent,/ما الاسم الجديد/);
 assert.equal(h.assistant.handle('اسم محلي جديد'),true);
 assert.equal(h.el.get('[data-name-before]').textContent,'اسم محلي حالي');
 assert.equal(h.el.get('[data-name-after]').textContent,'اسم محلي جديد');
 h.assistant.handle('أكد');assert.equal(h.calls.length,0);
 const confirm=h.el.get('[data-name-confirm]');
 await confirm.onclick({isTrusted:false});assert.equal(h.calls.length,0);
 await confirm.onclick({isTrusted:true});assert.equal(h.calls.length,1);
 assert.deepEqual(h.calls[0].slice(0,2),['اسم محلي حالي','اسم محلي جديد']);
 await confirm.onclick({isTrusted:true});assert.equal(h.calls.length,1);
});

test('cancel, switched owner and absent new route do not save or fall back',async()=>{
 const h=fixture();const confirm=h.el.get('[data-name-confirm]');
 h.assistant.handle('غيّر اسمي إلى اسم محلي جديد');
 h.el.get('[data-account-cancel]').onclick();await confirm.onclick({isTrusted:true});
 assert.equal(h.calls.length,0);
 h.assistant.handle('غيّر اسمي إلى اسم محلي جديد');h.changed();
 await confirm.onclick({isTrusted:true});assert.equal(h.calls.length,0);
 const missing=fixture();missing.error(404);missing.assistant.handle('غيّر اسمي إلى اسم محلي جديد');
 await missing.el.get('[data-name-confirm]').onclick({isTrusted:true});
 assert.equal(missing.calls.length,1);
 assert.match(missing.el.get('[data-account-assistant-status]').textContent,/غير متاح/);
 assert.equal(missing.el.get('[data-name-confirm]').hidden,true);
});

test('phone text is neither displayed nor sent; manual verification is gated and opened only by an explicit trusted click',()=>{
 const h=fixture(),sample='0500000000';
 assert.equal(h.assistant.handle('غيّر رقم موبايلي إلى '+sample),true);
 assert.equal(h.calls.length,0);assert.equal(h.opened(),0);
 assert.ok([...h.el.values()].every(el=>!String(el.textContent||'').includes(sample)));
 h.el.get('[data-phone-flow]').onclick({isTrusted:false});assert.equal(h.opened(),0);
 h.el.get('[data-phone-flow]').onclick({isTrusted:true});assert.equal(h.opened(),1);
 const signedOut=fixture({authenticated:false});
 signedOut.assistant.handle('غيّر رقم موبايلي');signedOut.el.get('[data-phone-flow]').onclick({isTrusted:true});
 assert.equal(signedOut.opened(),0);
 assert.match(signedOut.el.get('[data-account-assistant-status]').textContent,/سجّل الدخول/);
});
