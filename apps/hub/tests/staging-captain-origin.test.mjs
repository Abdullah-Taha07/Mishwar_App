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
    const response=await hub.fetch(req(target,origin),{PUBLIC_API_ORIGINS:stageCaptain+","+productionCaptain},{});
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
