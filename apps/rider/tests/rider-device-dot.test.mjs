import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const dir=new URL('../public/',import.meta.url);
function setup(){
 const e={},d={},calls=[],window={addEventListener:(n,f)=>(e[n]??=[]).push(f)},document={hidden:false,createElement:()=>({}),addEventListener:(n,f)=>(d[n]??=[]).push(f)};
 const ctx=vm.createContext({window,document,navigator:{geolocation:{watchPosition(ok,fail){ctx.fix=ok;ctx.err=fail;return 1},clearWatch(){}}},sessionStorage:{getItem(){return null},setItem(){},removeItem(){}},read:(k,f)=>k.includes('onboarded')||f,save(){},toast(){},setTimeout,clearTimeout,setPickup(){},startMapPick(){},$:(s)=>s==='#locate'?ctx.button:null,button:{dataset:{},setAttribute(){}},liveMap:{},L:{circleMarker(p){calls.push(['add',...p]);return {addTo(){return this},setLatLng(v){calls.push(['move',...v])},remove(){calls.push(['remove'])}}}},state:{stage:'home'},pickupPoint:null,syncMapPoints(){},render(){},fitLocations(){},reverseAddress:()=>new Promise(()=>{})});
 window.MishwarGeoPolicy={inside:()=>true};
 for(const name of ['rider-location.js','rider-experience.js']) vm.runInContext(readFileSync(new URL(name,dir),'utf8'),ctx);
 const emit=(lat=24.7,at=Date.now(),acc=10)=>ctx.fix({coords:{latitude:lat,longitude:46.6,accuracy:acc},timestamp:at});
 ctx.button.onclick();
 return {ctx,calls,emit,d,e};
}
test('locate shows fresh marker before geocoder and moves same marker',()=>{
 const {ctx,calls,emit}=setup(); const t=Date.now();emit(24.7,t);emit(24.71,t+1);emit(24.72,t+2,300);
 assert.deepEqual(calls,[['add',24.7,46.6],['move',24.71,46.6]]);
 assert.equal(ctx.pickupPoint,null);ctx.window.stopMishwarLocation();assert.deepEqual(calls.at(-1),['remove']);
});
test('manual and hiding clear marker and reject late updates',()=>{
 for(const mode of ['manual','hidden']){
 const {ctx,calls,emit,d}=setup();emit();
 if(mode==='manual')ctx.window.beginMishwarManualPickup();else {ctx.document.hidden=true;d.visibilitychange.forEach(f=>f());}
 emit(24.71,Date.now()+1);assert.deepEqual(calls,[['add',24.7,46.6],['remove']]);}
});
test('denial clears the marker and stops updates',()=>{
 const {ctx,calls,emit}=setup();emit();ctx.err({code:1});emit(24.71,Date.now()+1);
 assert.deepEqual(calls,[['add',24.7,46.6],['remove']]);assert.equal(ctx.button.dataset.locationState,'denied');
});
