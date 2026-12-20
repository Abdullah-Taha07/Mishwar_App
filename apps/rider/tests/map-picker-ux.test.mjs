import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
const defer = () => {let resolve; const promise=new Promise(r=>{resolve=r}); return {resolve,promise}};
function harness(){
  let markup='',focused='',fit=0;
  const classes=new Set(),handlers=new Map();
  const focus=(id)=>()=>{focused=id};
  const confirm={disabled:true}, status={textContent:''}, title={focus:focus('title')};
  const trigger={blur(){},focus:focus('trigger'),isConnected:true};
  const pickupReplacement={focus:focus('pickup-replacement')};
  const destinationReplacement={focus:focus('destination-replacement')};
  const bar={setAttribute(){},set innerHTML(v){markup=v},remove(){markup=''}};
  const c={Event:class{},dispatchEvent(){},pickingTarget:null,candidatePoint:null,candidateSequence:0,candidateMarker:null,
    liveMap:{invalidateSize(){}},fitLocations(){fit++},closeAddressEditor(){},icon:()=>'',mapPin:()=>'',toast(){},
    requestAnimationFrame:fn=>fn(),validPoint:p=>!!p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180,
    L:{marker(){return {addTo(){return this},setLatLng(){},remove(){}}}},
    unresolvedAddress:p=>({...p,name:'Unresolved',resolved:false}),
    reverseAddress:async p=>({...p,name:'عنوان اختباري'}),
    document:{body:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}},activeElement:trigger,
      createElement:()=>bar,addEventListener:(key,fn)=>handlers.set(key,fn)},
    $:s=>({'#modal':{close(){}},'.map-wrap':{append(){}},'#map-pick-title':title,'#map-pick-bar':markup?bar:null,'#pick-coordinate':status,'[data-geo="confirm-pick"]':confirm,'[data-geo="pickup-map"]':pickupReplacement,'[data-geo="destination-map"]':destinationReplacement})[s],
  };
  c.window=c;
  const maps=source('maps.js'),start=maps.indexOf('let pickReturnFocus=');
  vm.runInNewContext(maps.slice(start<0?maps.indexOf('function startMapPick('):start,maps.indexOf('const renderBeforeMaps=')),c);
  return {c,classes,handlers,confirm,status,markup:()=>markup,focused:()=>focused,fit:()=>fit};
}

test('map picker has one contextual primary button, hides navigation and restores keyboard focus on Escape',()=>{
  const h=harness();
  h.c.startMapPick('destination');
  assert.match(h.markup(),/data-geo="confirm-pick" disabled>تأكيد الوجهة/);
  assert.match(h.markup(),/class="text-btn map-pick-center".+?اختيار منتصف الخريطة/);
  assert.equal((h.markup().match(/class="primary"/g)||[]).length,1);
  assert.equal(h.focused(),'title');
  assert.match(source('mobile.css'),/\.map-picking \.mobile-nav\{display:none!important\}/);
  assert.match(source('mobile.css'),/var\(--visible-height, 100dvh\)/);
  assert.match(source('mobile.css'),/safe-area-inset-bottom/);
  assert.match(source('maps.js'),/window\.getMishwarGoogleMapCenter\?\.\(\)\|\|liveMap\.getCenter\(\)/);
  let prevented=false;h.handlers.get('keydown')({key:'Escape',preventDefault(){prevented=true}});
  assert.equal(prevented,true);assert.equal(h.classes.has('map-picking'),false);
  assert.equal(h.focused(),'trigger');assert.equal(h.fit(),0,'cancel preserves the viewport');
  h.c.startMapPick('pickup');
  assert.match(h.markup(),/data-geo="confirm-pick" disabled>تأكيد نقطة الانطلاق/);
});

test('invalid or superseded picks cannot confirm an old address',async()=>{
  const h=harness();
  h.c.startMapPick('destination');
  await h.c.candidateAt({lat:24.7,lng:46.6});assert.equal(h.confirm.disabled,false);
  const old=defer();h.c.reverseAddress=()=>old.promise;
  const before=h.c.candidateAt({lat:24.71,lng:46.61});
  assert.equal(h.confirm.disabled,false);assert.equal(h.c.candidatePoint.lat,24.71);assert.equal(h.c.candidatePoint.lng,46.61);assert.equal(h.c.candidatePoint.resolved,false);assert.equal(h.c.getMishwarMapPickPreview().lat,24.71);
  await h.c.candidateAt({lat:120,lng:46.6});assert.equal(h.confirm.disabled,true);
  old.resolve({lat:24.71,lng:46.61,name:'قديم'});await before;
  assert.equal(h.confirm.disabled,true);assert.equal(h.c.candidatePoint,null);assert.equal(h.c.getMishwarMapPickPreview(),null);
  assert.match(h.status.textContent,/تعذر تحديد/);
});

test('map cancellation restores the calling search exactly once; map confirmation never reopens it',()=>{
  const h=harness();let reopened=0;
  h.c.startMapPick('destination',{onCancel(){reopened++;}});
  h.c.finishMapPick({restoreFocus:true});
  h.c.finishMapPick({restoreFocus:true});
  assert.equal(reopened,1);
  h.c.startMapPick('pickup',{onCancel(){reopened++;}});
  h.c.finishMapPick();
  assert.equal(reopened,1);
});

test('map exit restores the tapped control even when it never received focus or was re-rendered',()=>{
  const h=harness();
  let focused='';
  const tapped={isConnected:true,focus(){focused='tapped';}};
  h.c.startMapPick('pickup',{trigger:tapped});
  h.c.finishMapPick({restoreFocus:true});
  assert.equal(focused,'tapped');
  h.c.startMapPick('destination',{trigger:tapped});
  tapped.isConnected=false;
  h.c.finishMapPick({restoreFocus:true});
  assert.equal(h.focused(),'destination-replacement');
  const maps=source('maps.js');
  assert.match(maps,/case 'pickup-map':startMapPick\('pickup',\{trigger:b\}\)/);
  assert.match(maps,/case 'destination-map':startMapPick\('destination',\{trigger:b\}\)/);
});
