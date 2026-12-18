import assert from "node:assert/strict";
import test from "node:test";
import {configuredHub, configuredServiceKey, stagingGatewayHeaders} from "../../vercel-hub-policy.mjs";
import rider from "../../rider/api/[...path].js";
import admin from "../api/admin/[...path].js";
import owner from "../api/admin-auth/[action].js";
import staff from "../api/admin-auth/staff.js";

const prod = "https://mishwar-api.abduuallah3.workers.dev";
const stage = "https://mishwar-api-staging.abduuallah3.workers.dev";
const hosts = {rider:"mishwar-rider.vercel.app",admin:"mishwar-admin-gamma.vercel.app"};

const trialHosts = {rider:"mishwar-rider-staging.vercel.app",admin:"mishwar-admin-staging.vercel.app"};
const stageKeys = {rider:"MISHWAR_STAGING_RIDER_KEY",admin:"MISHWAR_STAGING_ADMIN_KEY"};
const acceptedKey = "s".repeat(48);

test("selects only the independently named Worker for staging", () => {
  for (const [role, host] of Object.entries(hosts)) {
    const route = (currentHost, env) => configuredHub({role, host: currentHost, env:{VERCEL:"1",VERCEL_ENV:"production",HUB_URL:prod,...env}});
    assert.equal(route(host),prod);
    assert.equal(route(host,{VERCEL_ENV:"preview"}),"");
    assert.equal(route(host + ".example.test"),"");
    assert.equal(route("preview.example.test",{MISHWAR_STAGING:"1"}),"");
    assert.equal(route(host,{MISHWAR_STAGING:"1",HUB_URL:stage}),"");
    assert.equal(route("preview.example.test",{HUB_URL:stage}),"");
    const trial = {MISHWAR_STAGING:"1",[stageKeys[role]]:acceptedKey};
    assert.equal(route(trialHosts[role],trial),stage);
    assert.equal(route(host,trial),"");
    assert.equal(route(trialHosts[role] + ".example.test",trial),"");
    assert.equal(route(trialHosts[role],{...trial,VERCEL_ENV:"preview"}),"");
    assert.equal(route(trialHosts[role],{...trial,[stageKeys[role]]:"short"}),"");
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

test("Vercel staging does not fall back to legacy production credentials", () => {
  for (const [role, productionName] of [["rider","HUB_SERVICE_KEY"],["admin","ADMIN_SERVICE_KEY"]]) {
    const values = {VERCEL:"1",[productionName]:"legacy-test-key"};
    assert.equal(configuredServiceKey({role,env:values}),"legacy-test-key");
    assert.equal(configuredServiceKey({role,env:{...values,MISHWAR_STAGING:"1"}}),"");
    assert.equal(configuredServiceKey({role,env:{...values,MISHWAR_STAGING:"1",[stageKeys[role]]:acceptedKey}}),acceptedKey);
  }
});

test("rider service status reaches only staging with its dedicated key and no legacy access token", async t => {
  const values = {VERCEL:"1",VERCEL_ENV:"production",MISHWAR_STAGING:"1",HUB_URL:prod,
    MISHWAR_STAGING_RIDER_KEY:acceptedKey, MISHWAR_STAGING_GATEWAY_KEY:"d".repeat(64),HUB_SERVICE_KEY:"legacy-key",HUB_ACCESS_TOKEN:"legacy-token"};
  const saved = Object.fromEntries(Object.keys(values).map(key=>[key,process.env[key]]));
  Object.assign(process.env,values);
  t.after(()=>{for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  const fetch = t.mock.method(globalThis,"fetch",async()=>Response.json({ok:true}));
  const res = {statusCode:0,setHeader(){return this;},end(body){this.body=body;return this;}};
  await rider({method:"GET",url:"/api/service-status",headers:{host:trialHosts.rider}},res);
  assert.equal(res.statusCode,200);
  assert.equal(fetch.mock.callCount(),1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url,stage+"/internal/services");
  assert.equal(new Headers(init.headers).get("x-mishwar-key"),acceptedKey);
  assert.equal(new Headers(init.headers).get("x-mishwar-stage-gateway"),"d".repeat(64));
  assert.equal(new Headers(init.headers).has("oai-sites-authorization"),false);
  assert.equal(init.redirect,"error");
});

test("staging owner login stays unavailable without distinct staging credentials", async t => {
  const stagePassword = "staging-test-fixture-password";
  const stageSecret = "staging-test-fixture-signing-material";
  const values = {VERCEL:"1",VERCEL_ENV:"production",MISHWAR_STAGING:"1",MISHWAR_STAGING_ADMIN_KEY:acceptedKey,
    ADMIN_LOGIN_PASSWORD:"existing-test-fixture-password",ADMIN_SESSION_SECRET:"existing-test-fixture-signing-material",
    MISHWAR_STAGING_OWNER_PASSWORD:stagePassword,MISHWAR_STAGING_OWNER_SESSION_SECRET:stageSecret};
  const saved = Object.fromEntries(Object.keys(values).map(key=>[key,process.env[key]]));
  Object.assign(process.env, values);
  t.after(()=>{for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  const network = t.mock.method(globalThis,"fetch",async()=>{throw new Error("network not needed");});
  const host = trialHosts.admin;
  const check = async (status) => {
    const res = {statusCode:0,setHeader(){return this;},status(code){this.statusCode=code;return this;},end(body){this.body=body;return this;}};
    await owner({method:"GET",headers:{host},query:{action:"session"}},res);
    assert.equal(res.statusCode,status);
    assert.ok(!res.body.includes(stagePassword) && !res.body.includes(stageSecret));
    if (status===200) assert.equal(JSON.parse(res.body).authenticated,false);
  };
  delete process.env.MISHWAR_STAGING_OWNER_PASSWORD;
  await check(503);
  process.env.MISHWAR_STAGING_OWNER_PASSWORD=process.env.ADMIN_LOGIN_PASSWORD;
  await check(503);
  process.env.MISHWAR_STAGING_OWNER_PASSWORD=stagePassword;
  process.env.MISHWAR_STAGING_OWNER_SESSION_SECRET=process.env.ADMIN_SESSION_SECRET;
  await check(503);
  process.env.MISHWAR_STAGING_OWNER_SESSION_SECRET=stageSecret;
  await check(200);
  assert.equal(network.mock.callCount(),0);
});


test("gateway sends only its configured key to the exact staging Worker",()=>{
  const k="d".repeat(64);
  const env={VERCEL:"1",VERCEL_ENV:"production",MISHWAR_STAGING:"1",MISHWAR_STAGING_GATEWAY_KEY:k};
  assert.deepEqual(stagingGatewayHeaders({env,hub:stage}),{"X-Mishwar-Stage-Gateway":k});
  for(const hub of [prod,stage+".example.test",""])
    assert.deepEqual(stagingGatewayHeaders({env,hub}),{});
  assert.deepEqual(stagingGatewayHeaders({env:{...env,VERCEL_ENV:"preview"},hub:stage}),{});
  assert.throws(()=>stagingGatewayHeaders({env:{...env,MISHWAR_STAGING_GATEWAY_KEY:"bad"},hub:stage}),/Invalid staging gateway/);
});

test("production Worker Access is attached server-side for rider and all admin bridges", async t => {
  const id = "fixture_client_id_01.access", secret = "fixture-service-secret-00000000";
  const values = {
    VERCEL:"1", VERCEL_ENV:"production", HUB_URL:prod, MISHWAR_STAGING:"0",
    HUB_SERVICE_KEY:"fixture-rider-key", ADMIN_SERVICE_KEY:"fixture-admin-key",
    ADMIN_LOGIN_PASSWORD:"fixture-owner-password-00000", ADMIN_SESSION_SECRET:"fixture-owner-signing-material-00000",
    MISHWAR_WORKER_ACCESS:"required", MISHWAR_WORKER_ACCESS_CLIENT_ID:id, MISHWAR_WORKER_ACCESS_CLIENT_SECRET:secret,
  };
  const saved = Object.fromEntries(Object.keys(values).map(key=>[key,process.env[key]]));
  Object.assign(process.env,values);
  t.after(()=>{for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  const fetch = t.mock.method(globalThis,"fetch",async()=>Response.json({ok:true}));
  const routes = [
    [rider, hosts.rider, "GET", "/api/service-status", "/internal/services", {}],
    [admin, hosts.admin, "GET", "/api/admin/trips", "/internal/administration/trips", {}],
    [owner, hosts.admin, "POST", "/api/admin-auth/login", "/internal/administration/staff-auth/owner-attempt", {password: values.ADMIN_LOGIN_PASSWORD}],
    [staff, hosts.admin, "POST", "/api/admin-auth/staff", "/internal/administration/staff-auth/session", {action:"session"}],
  ];
  const call = async ([handler,host,method,url,,body]) => {
    const res = {statusCode:0,setHeader(){return this;},status(code){this.statusCode=code;return this;},end(body){this.body=body;return this;}};
    await handler({method,url,headers:{host,origin:`https://${host}`,cookie:`__Host-mishwar_staff=${"a".repeat(64)}`,"cf-access-client-id":"browser-value"},query:{action:"login"},body},res);
    return res;
  };
  for(const route of routes) {
    const res = await call(route);
    assert.equal(res.statusCode,200);
    assert.ok(!String(res.body).includes(secret));
    const [target, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(target,prod+route[4]);
    assert.equal(options.redirect,"error");
    const headers = new Headers(options.headers);
    assert.equal(headers.get("CF-Access-Client-Id"),id);
    assert.equal(headers.get("CF-Access-Client-Secret"),secret);
    assert.ok(headers.get("x-mishwar-key"));
  }
  delete process.env.MISHWAR_WORKER_ACCESS_CLIENT_SECRET;
  for(const route of routes) assert.ok((await call(route)).statusCode>=500);
  assert.equal(fetch.mock.callCount(),routes.length);
});
