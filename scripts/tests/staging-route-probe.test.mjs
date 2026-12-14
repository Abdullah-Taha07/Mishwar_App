import test from 'node:test';
import assert from 'node:assert/strict';
import {stagingRouteProbe} from '../staging-route-probe.mjs';
import {stagingReleasePreflight} from '../staging-release-preflight.mjs';

const points={approvedTestPoints:true,pickup:{lat:24.7,lng:46.6,name:'not forwarded'},destination:{lat:24.71,lng:46.61,other:'not forwarded'}};
const probeTime=Date.parse('2026-12-13T20:00:00.000Z');
const now=()=>probeTime;
const route={calculatedAt:new Date(probeTime).toISOString(),provider:'OSRM',demoProvider:false,fallbackUsed:false,distanceMeters:1700,durationSeconds:240,fare:1200,providerHost:'redacted.test'};
test('only the isolated anonymous estimate is sent and no provider details are reported',async()=>{
 const result=await stagingRouteProbe(points,{now,fetcher:async(url,options)=>{
   assert.equal(url,'https://mishwar-rider-staging.vercel.app/api/estimate');
   assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
   const body=JSON.parse(options.body);
   assert.equal(body.action,'estimate');
   assert.doesNotMatch(options.body,/not forwarded/);
   return Response.json(route);
 }});
 assert.deepEqual(result,{result:'estimate_verified',distanceMeters:1700,durationSeconds:240,fareHalalas:1200});
});
test('an unapproved fixture sends no request; stale, demo or fallback data is rejected',async()=>{
 assert.equal((await stagingRouteProbe({...points,approvedTestPoints:false},{fetcher:()=>assert.fail()})).result,'test_points_not_approved');
 assert.equal((await stagingRouteProbe({...points,pickup:points.destination},{fetcher:()=>assert.fail()})).result,'invalid_test_points');
 for(const changed of [{stale:true},{demoProvider:true},{fallbackUsed:true},{fare:0}]){
  assert.equal((await stagingRouteProbe(points,{now,fetcher:async()=>Response.json({...route,...changed})})).result,'untrusted_estimate');
 }
});
test('preflight only probes an opted-in route after parity, role safety and route configuration',async()=>{
 const manifest={revision:'fixture'};
 const options={parity:async()=>({total:4,matched:4}),probeRoles:async()=>({total:4,passed:4,stagingRoadConfigured:false}),routeFixture:points,probeRoute:async()=>assert.fail()};
 assert.equal((await stagingReleasePreflight(manifest,options)).status,'staging_road_not_configured');
 const out=await stagingReleasePreflight(manifest,{...options,probeRoles:async()=>({total:4,passed:4,stagingRoadConfigured:true}),
   probeRoute:async fixture=>{assert.equal(fixture,points);return {result:'estimate_verified'}}});
 assert.equal(out.status,'route_estimate_verified_accounts_unverified');
 assert.equal(out.fieldAcceptance,false);
});

test('a cached, undated or future quote is not proof of a current provider response',async()=>{
 for(const calculatedAt of [undefined,'invalid',new Date(probeTime-60000).toISOString(),new Date(probeTime+3000).toISOString()]){
  const result=await stagingRouteProbe(points,{now,fetcher:async()=>Response.json({...route,calculatedAt})});
  assert.deepEqual(result,{result:'estimate_freshness_unverified'});
 }
});

test('provider configuration withdrawn between health and estimate blocks preflight without exposing the response body',async()=>{
 const options={parity:async()=>({total:4,matched:4}),probeRoles:async()=>({total:4,passed:4,stagingRoadConfigured:true}),routeFixture:points};
 const run=code=>stagingReleasePreflight({}, {...options,
  probeRoute:fixture=>stagingRouteProbe(fixture,{fetcher:async()=>Response.json({code,error:'private fixture'},{status:503})})});
 const blocked=await run('STAGING_ROUTE_NOT_CONFIGURED');
 assert.equal(blocked.status,'staging_road_not_configured');
 assert.deepEqual(blocked.routeProbe,{result:'staging_road_not_configured',httpStatus:503});
 assert.equal(blocked.fieldAcceptance,false);
 const unknown=await run('another_failure');
 assert.equal(unknown.status,'stage_route_probe_failed');
 assert.deepEqual(unknown.routeProbe,{result:'estimate_rejected',httpStatus:503});
});
