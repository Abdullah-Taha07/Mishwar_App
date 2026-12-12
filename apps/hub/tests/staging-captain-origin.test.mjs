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
