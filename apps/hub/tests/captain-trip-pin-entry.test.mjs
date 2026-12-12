import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/driver.js',import.meta.url),'utf8');
const entry=source.slice(source.indexOf('function normalizeTripStartPin('),source.indexOf('function destinationChangeCard('));
function mount(value,required=true){
 const calls=[],notices=[];
 const input={value,focus(){this.focused=true;}};
 const box={data:{current:{id:'trip-synthetic',pinRequired:required,cash_due_halalas:1400,destinationRevision:3}},
  busy:false,captainAuthBlocked:false,by:key=>key==='#trip-start-pin'?input:{checked:true},
  toast:text=>notices.push(text),change:payload=>calls.push(payload)};
 vm.createContext(box);vm.runInContext(entry,box);
 return {calls,notices,input,submit:(status='riding')=>vm.runInContext('submitTripStatus('+JSON.stringify(status)+')',box)};
}

test('captain sends Arabic, Persian or Western PIN digits as the same four-digit value',()=>{
 for(const pin of ['٠١٢٣','۰۱۲۳','0123','٠1۲3']){
  const h=mount(pin);h.submit();
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].pin,'0123');
  assert.equal(h.calls[0].tripId,'trip-synthetic');
 }
 assert.match(source,/if\(b\.dataset\.status\)void submitTripStatus\(b\.dataset\.status\)/);
});

test('incomplete PIN is stopped locally and other trip commands never leak the PIN',()=>{
 for(const pin of ['', '١٢', '٠١ك٣', '00000']){
  const h=mount(pin);h.submit();assert.equal(h.calls.length,0);
  assert.equal(h.input.focused,true);
  assert.match(h.notices[0],/أربعة أرقام/);
 }
 const normal=mount('٠١٢٣');normal.submit('completed');
 assert.equal(normal.calls[0].pin,undefined);
 assert.equal(normal.calls[0].cashReceived,true);
 assert.equal(normal.calls[0].cashAmount,1400);
 assert.equal(normal.calls[0].destinationRevision,3);
 const noPin=mount('',false);noPin.submit();assert.equal(noPin.calls.length,1);assert.equal(noPin.calls[0].pin,undefined);
});
