import assert from 'node:assert/strict';
import test from 'node:test';
import {drivingItinerary,routeFare,PILOT_OSRM_ORIGIN} from '../worker/routing.js';
import {assertPriceableRoute} from '../worker/road-data.js';
import {privatePilotBindings} from '../worker/private-pilot-bindings.js';
import {privateOriginGuard} from '../worker/private-origin.js';
const pickup={lat:24.6877,lng:46.6916};
const dest={lat:24.7116,lng:46.6745};
const key='1'.repeat(64);
const env={MISHWAR_PRIVATE_PILOT:'1',OSRM_BASE_URL:PILOT_OSRM_ORIGIN,MISHWAR_PILOT_OSRM_TOKEN:key,TOMTOM_ENABLED:'false',TOMTOM_API_KEY:'must-not-be-used'};
test('pilot quote uses only VPC auth and real-road inputs, through maintenance fence',async t=>{
 const internet=t.mock.method(globalThis,'fetch',async()=>{throw new Error('public fetch forbidden')});
 let matched=0,effects=0;
 const result=await drivingItinerary({...env,__maintenance:{async effect(k,fn){assert.equal(k,'provider.GET');effects++;return fn()}},MISHWAR_PILOT_OSRM_VPC:{async fetch(url,options){
  assert.match(url,/^http:\/\/127\.0\.0\.1:5101\/route\/v1\/driving\//);assert.equal(options.headers.Authorization,'Bearer '+key);assert.equal(options.redirect,'manual');matched++;
  return Response.json({code:'Ok',routes:[{distance:4196.1,duration:370,geometry:{type:'LineString',coordinates:[[46.6916,24.6877],[46.6745,24.7116]]}}]});
 }}},pickup,dest);
 assert.equal(assertPriceableRoute(env,result).distanceMeters,4196);assert.equal(result.durationSeconds,370);assert.equal(routeFare(result.distanceMeters,result.durationSeconds).fare,1000);assert.equal(matched,1);assert.equal(effects,1);assert.equal(internet.mock.callCount(),0);
 await assert.rejects(()=>drivingItinerary(env,pickup,dest),/غير مهيأة/);
 await assert.rejects(()=>drivingItinerary({...env,MISHWAR_PILOT_OSRM_VPC:{fetch:async()=>new Response(null,{status:302,headers:{location:'https://no-fallback.example'}})}},pickup,dest),/تعذر/);
 assert.equal(internet.mock.callCount(),0);
});
test('only isolated D1 can start; canonical pilot rejects unconfigured origin and payment callback',async()=>{
 const isolated={...env,MISHWAR_PILOT_OSRM_VPC:{fetch:()=>{}},MISHWAR_ORIGIN_MODE:'service-token',MISHWAR_ORIGIN_RIDER_TOKEN:'2'.repeat(64),MISHWAR_ORIGIN_CAPTAIN_TOKEN:'3'.repeat(64),MISHWAR_ORIGIN_ADMIN_TOKEN:'4'.repeat(64),MISHWAR_PILOT_RIDER_KEY:'5'.repeat(64),MISHWAR_PILOT_ADMIN_KEY:'6'.repeat(64),MOYASAR_SECRET_KEY:'test-not-a-real-key',DB:{prepare:()=>({first:async()=>({purpose:'closed_production_one_ride'})})}};
 const safe=await privatePilotBindings(isolated);assert.equal(safe.MOYASAR_ENABLED,'false');assert.equal(safe.MOYASAR_SECRET_KEY,undefined);assert.equal(safe.CLOUDFLARE_API_TOKEN,undefined);
 assert.equal(await privatePilotBindings({...isolated,BUCKET:{}}),null);
 const host='https://mishwar-api-private-pilot.abduuallah3.workers.dev';
 assert.equal((await privateOriginGuard(new Request(host+'/version.json'),{})).status,403);
 assert.equal((await privateOriginGuard(new Request(host+'/api/payments/moyasar-webhook',{method:'POST',headers:{'x-mishwar-origin-token':isolated.MISHWAR_ORIGIN_CAPTAIN_TOKEN}}),isolated)).status,403);
});
