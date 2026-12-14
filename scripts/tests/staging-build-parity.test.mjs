import test from "node:test";
import assert from "node:assert/strict";
import {stagingBuildParity} from "../staging-build-parity.mjs";

const readBuild=async()=>"v-abcdef123456";
const good=()=>Response.json({version:"v-abcdef123456"});
test("fixed staging probes omit credentials, reject redirects and never grant field acceptance",async()=>{
  const observed=[];
  const report=await stagingBuildParity({readBuild,fetcher:async(url,options)=>{
    observed.push(url.hostname+url.pathname);
    assert.equal(options.method,"GET");
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    return good();
  }});
  assert.deepEqual(observed.sort(),[
    "mishwar-admin-staging.vercel.app/version.json",
    "mishwar-captain-staging.vercel.app/api/staging-release",
    "mishwar-captain-staging.vercel.app/version.json","mishwar-rider-staging.vercel.app/version.json"
  ]);
  assert.equal(report.matched,4);
  assert.equal(report.fieldAcceptance,false);
});
test("distinguishes an old build, missing endpoint and unrelated content",async()=>{
  const report=await stagingBuildParity({readBuild,fetcher:async url=>{
    if(url.hostname.includes("admin")) return new Response(null,{status:404});
    if(url.hostname.includes("captain") && url.pathname==="/version.json") return Response.json({version:"v-123456abcdef"});
    if(url.hostname.includes("rider")) return new Response("<html/>",{headers:{"content-type":"text/html"}});
    return good();
  }});
  assert.deepEqual(report.results.map(r=>r.result),["invalid_version","mismatch","http_error","match"]);
  assert.equal(report.matched,1);
});
test("bad local build is rejected before contacting any service",async()=>{
  let count=0;
  await assert.rejects(stagingBuildParity({readBuild:async()=>"invalid",fetcher:async()=>{count++;return good()}}),/invalid local/);
  assert.equal(count,0);
});

test("a pinned manifest ignores rebuilt local dist and checks each host against its own version",async()=>{
  const revision="657e077af1e809ec88b0f3a552fd5a1d6e0f3c0d";
  const versions={rider:"v-111111111111",captain:"v-222222222222",admin:"v-333333333333",worker:"v-444444444444"};
  const report=await stagingBuildParity({
    manifest:{revision,versions},
    readBuild:async()=>assert.fail("local dist must not be consulted"),
    fetcher:async url=>Response.json({version:url.pathname==="/api/staging-release" ? versions.captain :
      versions[url.hostname.split("-")[1]]})
  });
  assert.equal(report.expectedRevision,revision);
  assert.equal(report.revisionVerifiedByProbe,false);
  assert.equal(report.fieldAcceptance,false);
  assert.equal(report.matched,3);
  assert.deepEqual(report.results[3],{role:"worker",expected:versions.worker,observed:versions.captain,result:"mismatch"});
});

test("an incomplete, malformed or unexpected manifest fails closed without contacting staging",async()=>{
  const validVersions={rider:"v-111111111111",captain:"v-222222222222",admin:"v-333333333333",worker:"v-444444444444"};
  const revision="a".repeat(40);
  const options={fetcher:async()=>assert.fail("network should not be contacted")};
  for(const manifest of [null,{revision:"657e077",versions:validVersions},
    {revision,versions:{...validVersions,worker:"bad"}},{revision,versions:{...validVersions,production:validVersions.rider}},
    {revision,versions:{rider:validVersions.rider}}]){
    await assert.rejects(stagingBuildParity({...options,manifest}),/Expected manifest/);
  }
});

test("private Worker denial never falls back to a public fingerprint", async()=>{
  const requests=[];
  const report=await stagingBuildParity({readBuild,fetcher:async url=>{
    requests.push(url.href);
    return url.pathname==="/api/staging-release" ? new Response(null,{status:403}) : good();
  }});
  assert.equal(report.matched,3);
  assert.equal(report.results[3].status,403);
  assert.equal(requests.length,4);
  assert.ok(requests.every(url=>new URL(url).hostname.endsWith("-staging.vercel.app")));
});
