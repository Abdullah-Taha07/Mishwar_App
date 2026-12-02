import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
const pickup = {lat:24.71,lng:46.61}, stop = {lat:24.72,lng:46.62}, final = {lat:24.73,lng:46.63};
const gps = {lat:24.7,lng:46.6};
const trip = (status, stopStatus = 'pending', point = stop) => ({
  status,pickup,destination:final,stopProgress:{stops:[{status:stopStatus,point}]},
  route:{geometry:{type:'LineString',coordinates:[[pickup.lng,pickup.lat],[final.lng,final.lat]]}},
});
const flush = async () => { for(let n=0;n<8;n++)await Promise.resolve(); };

function harness(){
  const nodes=new Map(), timers=new Map(), circles=[], lines=[], calls=[];
  const node=()=>({style:{},textContent:'',append(...parts){for(const p of parts)if(p.id)nodes.set(p.id,p)},
    addEventListener(key,fn){this[key]=fn},setAttribute(){}});
  nodes.set('driver-map',node());
  let timer=0;
  const c={
    data:{current:trip('arriving')},captainGPS:gps,map:{getCenter:()=>gps,getZoom:()=>13,setView(){},invalidateSize(){}},
    addEventListener(){},setInterval(fn){timers.set(++timer,fn);return timer},clearInterval:id=>timers.delete(id),
    document:{hidden:false,head:node(),querySelector:()=>null,createElement:node,addEventListener(){},getElementById:id=>nodes.get(id)},
    fetch:async url=>{calls.push(url);assert.equal(url,'/api/map-config');return {ok:true,json:async()=>({googleMapsBrowserKey:'AIza'+'fixture'.repeat(5)})}},
    google:{maps:{Map:class{addListener(){} getCenter(){return {lat:()=>gps.lat,lng:()=>gps.lng}} getZoom(){return 13}},
      Circle:class{constructor(options){this.options=options;circles.push(this)}setMap(map){this.options.map=map}},
      Polyline:class{constructor(options){this.options=options;lines.push(this)}setMap(map){this.options.map=map}}}},
  };
  c.window=c;
  vm.createContext(c);
  const driver=read('driver.js');
  const start=driver.indexOf('function captainNavigationTarget(');
  vm.runInContext(driver.slice(start<0?driver.indexOf('function navigationLink('):start,driver.indexOf('const destinationText=')),c);
  vm.runInContext(read('mishwar-google-map.js'),c);
  return {
    c,nodes,calls,
    refresh(current){c.data.current=current;for(const fn of timers.values())fn()},
    live(){return circles.filter(x=>x.options.map).map(({options:{center}})=>[center.lat,center.lng])},
    routeVisible(){return lines.some(x=>x.options.map)},
    anchor(current){const html=c.navigationLink(current);return html?{text:html,url:new URL(html.match(/href="([^"]+)"/)[1])}:null},
  };
}

test('captain Google marker and navigation agree on pickup, active stop and destination',async()=>{
  const h=harness();
  await flush();h.nodes.get('mishwar-map-provider').click();await flush();
  for(const [t,expected,text] of [
    [trip('arriving'),pickup,/الراكب/],[trip('arrived'),pickup,/الراكب/],
    [trip('riding'),stop,/المحطة/],[trip('riding','arrived'),stop,/المحطة/],
    [trip('riding','departed'),final,/الوجهة/],
  ]){
    h.refresh(t);
    assert.deepEqual(h.live(),[[gps.lat,gps.lng],[expected.lat,expected.lng]]);
    const anchor=h.anchor(t);
    assert.equal(anchor.url.searchParams.get('destination'),expected.lat+','+expected.lng);
    assert.match(anchor.text,text);
    assert.match(h.nodes.get('mishwar-google-target-status').textContent,text);
    assert.ok(h.routeVisible(),'keeps the booked itinerary');
  }
  assert.deepEqual(h.calls,['/api/map-config']);
});

test('terminal or invalid target is removed without fabricating a navigation destination',async()=>{
  const h=harness();
  await flush();h.nodes.get('mishwar-map-provider').click();await flush();
  h.refresh(trip('riding','pending',{lat:99,lng:46}));
  assert.deepEqual(h.live(),[[gps.lat,gps.lng]]);
  assert.equal(h.anchor(h.c.data.current),null);
  for(const finished of [trip('completed'),trip('cancelled'),null]){
    h.refresh(finished);
    assert.deepEqual(h.live(),[[gps.lat,gps.lng]]);
    assert.equal(h.anchor(finished),null);
    assert.equal(h.nodes.get('mishwar-google-target-status').textContent,'');
    assert.equal(h.routeVisible(),false);
  }
});
