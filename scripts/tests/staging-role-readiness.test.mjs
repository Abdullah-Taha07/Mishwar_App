import test from "node:test";
import assert from "node:assert/strict";
import {stagingRoleReadiness} from "../staging-role-readiness.mjs";

const features=["realtime","sms","payments","applepay","traffic","masked_calls","native_push","payouts","jobs"];
const goodHealth={ready:true,operationsReady:true,dispatchReady:true};
const workerDenied=()=>Response.json({error:"هذه البيئة مخصصة للاختبار الخاص."},{status:403});
const serviceStatus=enabled=>Response.json({features:features.map(id=>({id,ready:id===enabled}))});

function fixture(rider,admin=Response.json({error:"login required"},{status:401})){
  return async (url,options)=>{
    const p=new URL(url);
    assert.equal(p.protocol,"https:");
    assert.match(p.hostname,/-staging[.]/);
    assert.equal(options.method,"GET");
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    if(p.pathname==="/api/service-status")return rider;
    if(p.pathname==="/api/admin/session")return admin;
    assert.equal(p.pathname,"/api/health");
    if(p.hostname.endsWith(".workers.dev"))return workerDenied();
    return Response.json(goodHealth);
  };
}

test("authenticated admin acceptance is never inferred from the anonymous guard",async()=>{
  const result=await stagingRoleReadiness({fetcher:fixture(serviceStatus())});
  assert.equal(result.passed,4);
  assert.equal(result.adminSignedIn,false);
  assert.equal(result.fieldAcceptance,false);
});

test("rider bridge and an unprotected admin cause a failed release check",async()=>{
  const result=await stagingRoleReadiness({fetcher:fixture(new Response(null,{status:503}),Response.json({leak:"fixture"}))});
  assert.equal(result.passed,2);
  assert.equal(result.checks[0].status,503);
  assert.equal(result.checks[3].result,"unexpected_http");
  assert.doesNotMatch(JSON.stringify(result),/leak|fixture/);
});

test("native notifications must not be ready in the isolated stage",async()=>{
  const result=await stagingRoleReadiness({fetcher:fixture(serviceStatus("native_push"))});
  assert.equal(result.passed,3);
  assert.equal(result.checks[0].result,"provider_enabled");
});

test("road configuration is reported separately without revealing the route endpoint",async()=>{
  const body={features:features.map(id=>({id,ready:false})),stagingRoadConfigured:true,internal:'hidden.test'};
  const enabled=await stagingRoleReadiness({fetcher:fixture(Response.json(body))});
  assert.equal(enabled.stagingRoadConfigured,true);
  assert.doesNotMatch(JSON.stringify(enabled),/hidden/);
  for(const value of ['true',null,false]){
    const disabled=await stagingRoleReadiness({fetcher:fixture(Response.json({...body,stagingRoadConfigured:value}))});
    assert.equal(disabled.stagingRoadConfigured,false);
    assert.equal(disabled.passed,4);
  }
});

test("direct Worker health must deny the guest even when the Captain bridge is ready",async()=>{
  for(const [response,result] of [
    [Response.json(goodHealth),"unexpected_http"],
    [Response.json({error:"not the Worker guard"},{status:403}),"invalid_status"],
  ]){
    const other=fixture(serviceStatus());
    const report=await stagingRoleReadiness({fetcher:(url,opts)=>new URL(url).hostname.endsWith(".workers.dev")?response:other(url,opts)});
    assert.equal(report.passed,3);
    assert.equal(report.checks.find(x=>x.role==="worker_guest_guard")?.result,result);
    assert.equal(report.fieldAcceptance,false);
  }
});

test("existing app session transport never contacts the direct Worker origin",async()=>{
  const checked=[];
  const report=await stagingRoleReadiness({
    fetcher:async(url,opts)=>{
      assert.equal(new URL(url).hostname,"mishwar-api-staging.abduuallah3.workers.dev");
      assert.equal(opts.credentials,"omit");
      assert.equal(opts.headers,undefined);
      checked.push("worker");
      return workerDenied();
    },
    appFetcher:async(url,opts)=>{
      const p=new URL(url);
      assert.match(p.hostname,/^mishwar-(rider|captain|admin)-staging\.vercel\.app$/);
      assert.equal(opts.credentials,"include");
      assert.equal(opts.redirect,"error");
      checked.push(p.hostname);
      if(p.pathname==="/api/admin/session")return Response.json({error:"no application login"},{status:401});
      return p.pathname==="/api/health"?Response.json(goodHealth):serviceStatus();
    },
  });
  assert.equal(report.passed,4);
  assert.equal(checked.length,4);
  assert.equal(report.adminSignedIn,false);
});
