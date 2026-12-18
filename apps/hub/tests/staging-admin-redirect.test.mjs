import test from "node:test";
import assert from "node:assert/strict";
import hub from "../worker/index.js";
import {makeEnv} from "./fixtures.mjs";

test("admin links stay in their own environment and do not trust forwarded headers",async t=>{
  const env=makeEnv();
  t.after(()=>env.db.close());
  const cases=[
    ["mishwar-api-staging.abduuallah3.workers.dev","https://mishwar-admin-staging.vercel.app/"],
    ["mishwar-captain-staging.vercel.app","https://mishwar-admin-staging.vercel.app/"],
    ["mishwar-api.abduuallah3.workers.dev","https://mishwar-admin-gamma.vercel.app/"],
    ["mishwar-captain.vercel.app","https://mishwar-admin-gamma.vercel.app/"],
    ["mishwar-unknown-preview.vercel.app",null],
    ["mishwar-api-staging.abduuallah3.workers.dev.example.test",null]
  ];
  for (const [host,target] of cases) for (const path of ["/admin","/admin/","/admin.html"]) {
    const key="a".repeat(64);
    const stage=host==="mishwar-api-staging.abduuallah3.workers.dev";
    const headers={"x-forwarded-host":"mishwar-api.abduuallah3.workers.dev"};
    if(stage)headers["X-Mishwar-Stage-Gateway"]=key;
    const response=await hub.fetch(new Request(`https://${host}${path}?next=https://example.test`,{
      headers
    }),stage?{...env,MISHWAR_STAGING:"1",MISHWAR_STAGING_REQUIRE_GATEWAY:"1",MISHWAR_STAGING_GATEWAY_KEY:key}:env,{});
    assert.equal(response.status,target?302:404,host+path);
    assert.equal(response.headers.get("location"),target,host+path);
    assert.equal(response.headers.get("cache-control"),"no-store");
  }
});
