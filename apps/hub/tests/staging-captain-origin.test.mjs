import test from 'node:test';
import assert from 'node:assert/strict';
import hub from '../worker/index.js';
import {sameEnvironmentCaptainOrigin,allowedApiOrigin} from '../worker/request-policy.js';
const stage="https://mishwar-api-staging.abduuallah3.workers.dev";
const production="https://mishwar-api.abduuallah3.workers.dev";
const stageCaptain="https://mishwar-captain-staging.vercel.app";
const productionCaptain="https://mishwar-captain.vercel.app";
const req=(target,origin)=>new Request(target+"/api/captain-presence",{method:"OPTIONS",headers:{
  origin,"access-control-request-method":"POST","access-control-request-headers":"content-type"
}});
test("actual Worker preflight isolates captain presence across production and staging",async()=>{
  for(const [target,origin,expected] of [
    [stage,stageCaptain,204],[stage,productionCaptain,403],
    [production,productionCaptain,204],[production,stageCaptain,403],
    [stage,stageCaptain+".example.test",403],[stage,stage,204]
  ]){
    const request=req(target,origin);
    const env={PUBLIC_API_ORIGINS:stageCaptain+","+productionCaptain};
    if(target===stage){
      const key="a".repeat(64);
      Object.assign(env,{MISHWAR_STAGING:"1",MISHWAR_STAGING_REQUIRE_GATEWAY:"1",MISHWAR_STAGING_GATEWAY_KEY:key});
      request.headers.set("X-Mishwar-Stage-Gateway",key);
    }
    const response=await hub.fetch(request,env,{});
    assert.equal(response.status,expected);
    assert.equal(response.headers.get("access-control-allow-origin"),expected===204?origin:null);
  }
});
test("staging marker supports its own deployment alias but does not extend mutation origins",()=>{
  const alias="https://deployment.example.test";
  const env={MISHWAR_STAGING:"1",PUBLIC_API_ORIGINS:productionCaptain};
  assert.equal(sameEnvironmentCaptainOrigin(req(alias,stageCaptain),env),true);
  assert.equal(sameEnvironmentCaptainOrigin(req(alias,alias),env),true);
  assert.equal(sameEnvironmentCaptainOrigin(req(alias,productionCaptain),env),false);
  assert.equal(allowedApiOrigin(req(alias,productionCaptain),env),null);
  assert.equal(sameEnvironmentCaptainOrigin(req(production,"https://custom.example.test"),{PUBLIC_API_ORIGINS:"https://custom.example.test"}),false);
});

test("private staging Worker rejects missing and incorrect gateway keys before normal routing", async()=>{
  const key="a".repeat(64);
  const env={MISHWAR_STAGING:"1",MISHWAR_STAGING_REQUIRE_GATEWAY:"1",MISHWAR_STAGING_GATEWAY_KEY:key};
  for(const supplied of ["","b".repeat(64),"wrong"]){
    const request=req(stage,stageCaptain);
    if(supplied)request.headers.set("X-Mishwar-Stage-Gateway",supplied);
    const response=await hub.fetch(request,env,{});
    assert.equal(response.status,403);
    assert.ok(!((await response.text()).includes(key)));
  }
  const request=req(stage,stageCaptain);
  request.headers.set("X-Mishwar-Stage-Gateway",key);
  assert.equal((await hub.fetch(request,{...env,MISHWAR_STAGING_GATEWAY_KEY:undefined},{})).status,403);
  assert.equal((await hub.fetch(request,env,{})).status,204);
  assert.equal((await hub.fetch(req(production,productionCaptain),{MISHWAR_STAGING_REQUIRE_GATEWAY:"1"},{})).status,204);
});

test("staging release fingerprint requires the protected Worker and a valid gateway key", async(t)=>{
  const key="a".repeat(64);
  const env={MISHWAR_STAGING:"1",MISHWAR_STAGING_REQUIRE_GATEWAY:"1",MISHWAR_STAGING_GATEWAY_KEY:key,
    get DB(){assert.fail("fingerprint route touched DB");}};
  const version="v-012345abcdef";
  t.mock.method(globalThis,"atob",()=>JSON.stringify({version,unexpected:key}));
  const req=(origin,method="GET",secret=key)=>new Request(origin+"/api/staging-release",{method,
    headers:secret?{"X-Mishwar-Stage-Gateway":secret}:{}});
  assert.equal((await hub.fetch(req(stage,"GET",""),env,{})).status,403);
  assert.equal((await hub.fetch(req(stage,"GET","b".repeat(64)),env,{})).status,403);
  assert.equal((await hub.fetch(req(production),{},{})).status,404);
  assert.equal((await hub.fetch(req(stage),{MISHWAR_STAGING:"1"},{})).status,403);
  assert.equal((await hub.fetch(req(stage,"POST"),env,{})).status,405);
  assert.equal((await hub.fetch(req(stage),env,{})).status,503);
  try{
    globalThis.ASSETS={"/version.json":{data:"test"}};
    const response=await hub.fetch(req(stage),env,{});
    assert.equal(response.status,200);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.deepEqual(await response.json(),{version});
  }finally{delete globalThis.ASSETS;}
});

test("canonical staging rejects every route if hosting omits the gate configuration", async()=>{
  for(const flags of [{},{MISHWAR_STAGING:"1"},{MISHWAR_STAGING_REQUIRE_GATEWAY:"1"},
    {MISHWAR_STAGING:"1",MISHWAR_STAGING_REQUIRE_GATEWAY:"0"}]){
    const env={...flags,get DB(){assert.fail("private gate must run before storage");}};
    for(const path of ["/","/version.json","/api/staging-release"]){
      const response=await hub.fetch(new Request(stage+path),env,{});
      assert.equal(response.status,403);
    }
  }
});
