import assert from "node:assert/strict";
import test from "node:test";
import {configuredHub} from "../../vercel-hub-policy.mjs";
import rider from "../../rider/api/[...path].js";
import admin from "../api/admin/[...path].js";
import owner from "../api/admin-auth/[action].js";
import staff from "../api/admin-auth/staff.js";

const prod = "https://mishwar-api.abduuallah3.workers.dev";
const stage = "https://mishwar-api-staging.abduuallah3.workers.dev";
const hosts = {rider:"mishwar-rider.vercel.app",admin:"mishwar-admin-gamma.vercel.app"};

test("selects only the independently named Worker for staging", () => {
  for (const [role, host] of Object.entries(hosts)) {
    const route = (currentHost, env) => configuredHub({role, host: currentHost, env:{VERCEL:"1",VERCEL_ENV:"production",HUB_URL:prod,...env}});
    assert.equal(route(host),prod);
    assert.equal(route(host,{VERCEL_ENV:"preview"}),"");
    assert.equal(route(host + ".example.test"),"");
    assert.equal(route("preview.example.test",{MISHWAR_STAGING:"1"}),"");
    assert.equal(route(host,{MISHWAR_STAGING:"1",HUB_URL:stage}),"");
    assert.equal(route("preview.example.test",{HUB_URL:stage}),"");
    assert.equal(route("preview.example.test",{MISHWAR_STAGING:"1",HUB_URL:stage + "/"}),stage);
    assert.equal(route("preview.example.test",{MISHWAR_STAGING:"1",HUB_URL:stage + ".example.test"}),"");
  }
});

test("all four server entry points reject a preview pointed at production before fetch", async t => {
  const values = {VERCEL:"1",VERCEL_ENV:"preview",HUB_URL:prod,MISHWAR_STAGING:"1",ADMIN_SERVICE_KEY:"synthetic-test-key"};
  const saved = Object.fromEntries(Object.keys(values).map(key=>[key,process.env[key]]));
  Object.assign(process.env,values);
  t.after(()=>{for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  const fetch = t.mock.method(globalThis,"fetch",async()=>{throw new Error("outbound calls are forbidden in this test");});
  const host = "preview.example.test";
  for (const [handler, url] of [[rider,"/api/auth/session"],[admin,"/api/admin/trips"],[owner,"/api/admin-auth/login"],[staff,"/api/admin-auth/staff"]]) {
    const res = {statusCode:200,setHeader(){return this;},status(code){this.statusCode=code;return this;},end(body){this.body=body;return this;}};
    await handler({method:"POST",url,headers:{host,origin:`https://${host}`,cookie:`__Host-mishwar_staff=${"a".repeat(64)}`},body:{action:"login"},query:{action:"login"}},res);
    assert.equal(res.statusCode,503,url);
  }
  assert.equal(fetch.mock.callCount(),0);
});
