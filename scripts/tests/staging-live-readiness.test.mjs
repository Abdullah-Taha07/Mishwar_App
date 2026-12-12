import test from "node:test";
import assert from "node:assert/strict";
import {checkStaging} from "../staging-live-readiness.mjs";

const version = "v-abcdef123456";
function fixture({health = {ready:true,operationsReady:true,dispatchReady:true}, landing = "<title>كابتن مشوار</title>", redirect = false} = {}) {
  const paths = [];
  return {paths, fetcher: async (url, options) => {
    assert.equal(url.origin,"https://mishwar-api-staging.abduuallah3.workers.dev");
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    assert.equal(options.credentials,"omit");
    paths.push(url.pathname);
    if (url.pathname === "/launch") return new Response(landing, {
      status:redirect?302:200,headers:{"content-type":"text/html; charset=UTF-8"}
    });
    return Response.json(url.pathname==="/api/health"?health:{version});
  }};
}
test("healthy staging responses do not count as proof of field acceptance or isolation", async()=>{
  const f = fixture();
  const got = await checkStaging({fetcher:f.fetcher,expected:version});
  assert.equal(got.candidateMatched,true);
  assert.equal(got.resourceIsolation,"not_verified");
  assert.equal(got.fieldAcceptance,false);
  assert.deepEqual(f.paths.sort(),["/api/health","/launch","/version.json"]);
});
test("refuses redirected, unrelated, unhealthy and out-of-date staging", async()=>{
  await assert.rejects(checkStaging(fixture({redirect:true})), /HTTP 302/);
  await assert.rejects(checkStaging(fixture({landing:"<title>Unrelated</title>"})), /captain page/);
  await assert.rejects(checkStaging(fixture({health:{ready:true}})), /operational readiness/);
  await assert.rejects(checkStaging({...fixture(), expected:"v-000000000000"}), /build mismatch/);
});
