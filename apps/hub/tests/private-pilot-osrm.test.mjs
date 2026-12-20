import test from 'node:test';
import assert from 'node:assert/strict';
import { drivingItinerary, routeFare, PILOT_OSRM_ORIGIN } from '../worker/routing.js';
import { assertPriceableRoute } from '../worker/road-data.js';

const origin=PILOT_OSRM_ORIGIN;
const env={MISHWAR_PRIVATE_PILOT:'1',OSRM_BASE_URL:origin,
  MISHWAR_PILOT_OSRM_TOKEN:'a'.repeat(64), REQUIRE_COMMERCIAL_ROUTES:'false',
  ALLOW_PUBLIC_ROUTE_QUOTES:'false',TOMTOM_ENABLED:'false'};
const a={lng:46.67,lat:24.70}, b={lng:46.68,lat:24.71};
const request=e=>drivingItinerary(e,a,b,[],{cache:false});
test('closed pilot prices authenticated dedicated OSRM; no fallback or redirect',async t=>{
 const calls=[];
 const internet=t.mock.method(globalThis,'fetch',async()=>{throw Error('public routing forbidden')});
 const vpc={async fetch(url,init){
  calls.push([url,init]);
  return Response.json({code:'Ok',routes:[{distance:2100,duration:240}]});
 }};
 const scoped={...env,MISHWAR_PILOT_OSRM_VPC:vpc};
 const route=assertPriceableRoute(scoped,await request(scoped));
 assert.equal(route.provider,'OSRM');
 assert.equal(routeFare(route.distanceMeters,route.durationSeconds).fare,1000);
 assert.equal(calls.length,1);
 assert.equal(new URL(calls[0][0]).origin,origin);
 assert.equal(calls[0][1].redirect,'manual');
 assert.equal(calls[0][1].headers.Authorization,'Bearer '+env.MISHWAR_PILOT_OSRM_TOKEN);
 for(const bad of [
  {MISHWAR_PILOT_OSRM_TOKEN:undefined},{TOMTOM_ENABLED:'true'},
  {REQUIRE_COMMERCIAL_ROUTES:'true'}, {OSRM_FALLBACK_URL:'https://fallback.example.test'},
  {OSRM_BASE_URL:'https://router.project-osrm.org'},{MISHWAR_PILOT_OSRM_VPC:undefined},
  {OSRM_BASE_URL:'https://bad.example.test'}, {OSRM_BASE_URL:origin+'?q=1'}
 ])await assert.rejects(request({...scoped,...bad}),/مسارات التجربة الخاصة/);
 assert.equal(calls.length,1);
 assert.equal(internet.mock.callCount(),0);
});
