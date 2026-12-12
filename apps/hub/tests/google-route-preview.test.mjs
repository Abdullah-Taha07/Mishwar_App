import assert from "node:assert/strict";
import test from "node:test";
import {googleRoutePreview,decodeGoogleRouteLine} from "../worker/google-route-preview.js";
import {assertPriceableRoute} from "../worker/road-data.js";

const pickup={lat:38.5,lng:-120.2,name:"synthetic name not sent"};
const destination={lat:43.252,lng:-126.453};
const stops=[{lat:40.7,lng:-120.95}];
const env={MISHWAR_STAGING:"1",MISHWAR_GOOGLE_ROUTE_PREVIEW:"1",MISHWAR_STAGE_GOOGLE_ROUTES_KEY:"synthetic-fixture-key"};
const line="_p~iF~ps|U_ulLnnqC_mqNvxq\`@";
const route={distanceMeters:2500,duration:"390.25s",polyline:{encodedPolyline:line}};

test("Google preview is off unless staging, flag and credential are all present",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>{throw Error("should not be called");});
  for(const override of [{MISHWAR_STAGING:"0"},{MISHWAR_GOOGLE_ROUTE_PREVIEW:"0"},{MISHWAR_STAGE_GOOGLE_ROUTES_KEY:""}]){
    await assert.rejects(googleRoutePreview({...env,...override},{pickup,destination}),/غير مفعّلة/);
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("sends only location waypoints to the fixed Google endpoint; output cannot enter priceable routes",async t=>{
  const mocked=t.mock.method(globalThis,"fetch",async()=>Response.json({routes:[route]}));
  const result=await googleRoutePreview(env,{pickup,destination,stops,riderEmail:"ignored@example.test"});
  assert.equal(mocked.mock.callCount(),1);
  const [url,init]=mocked.mock.calls[0].arguments;
  assert.equal(url,"https://routes.googleapis.com/directions/v2:computeRoutes");
  assert.equal(init.method,"POST");
  assert.equal(init.redirect,"manual");
  assert.equal(new Headers(init.headers).get("x-goog-api-key"),env.MISHWAR_STAGE_GOOGLE_ROUTES_KEY);
  assert.deepEqual(JSON.parse(init.body).intermediates,[{location:{latLng:{latitude:40.7,longitude:-120.95}}}]);
  assert.doesNotMatch(init.body,/ignored|synthetic name|fixture-key/);
  assert.deepEqual(result.geometry.coordinates[0],[-120.2,38.5]);
  assert.equal(result.durationSeconds,390.25);
  assert.equal(result.bookable,false);
  assert.throws(()=>assertPriceableRoute({},result));
});

test("invalid points are refused before outbound provider I/O",async t=>{
  const mocked=t.mock.method(globalThis,"fetch",async()=>{throw Error("should not be called");});
  for(const args of [{pickup,destination:pickup},{pickup,destination:{lat:91,lng:46}},{pickup,destination,stops:[pickup,pickup,pickup]}]){
    await assert.rejects(googleRoutePreview(env,args),/غير مكتملة/);
  }
  assert.equal(mocked.mock.callCount(),0);
});

test("invalid snap data, fallback metadata and empty routes do not produce a preview",async t=>{
  let payload;
  t.mock.method(globalThis,"fetch",async()=>Response.json(payload));
  for(const bad of [{routes:[]},{routes:[route],fallbackInfo:{}},
    {routes:[{...route,duration:"1h"}]},{routes:[{...route,polyline:{encodedPolyline:"malformed"}}]}]){
    payload=bad;
    await assert.rejects(googleRoutePreview(env,{pickup,destination}),/غير مكتملة/);
  }
  payload={routes:[route]};
  await assert.rejects(googleRoutePreview(env,{pickup,destination:{lat:24.71,lng:46.61}}),/غير مكتملة/);
  assert.throws(()=>decodeGoogleRouteLine(line.slice(0,-1)));
});

test("provider errors and redirects never leak provider response or trigger a fallback call",async t=>{
  let response;
  const mocked=t.mock.method(globalThis,"fetch",async()=>response);
  for(const r of [Response.json({detail:"secret-fixture-response"},{status:403}),
    new Response(null,{status:302,headers:{Location:"https://unapproved.example.test"}})]){
    response=r;
    await assert.rejects(googleRoutePreview(env,{pickup,destination}),{message:"خدمة مسار Google غير متاحة الآن."});
  }
  assert.equal(mocked.mock.callCount(),2);
});
