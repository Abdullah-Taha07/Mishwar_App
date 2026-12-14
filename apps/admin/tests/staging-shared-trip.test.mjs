import assert from "node:assert/strict";
import test from "node:test";
import {backup,DatabaseSync} from "node:sqlite";
import {mkdtemp,rm} from "node:fs/promises";
import {Readable} from "node:stream";
import {proxyCaptain} from "../../hub/api/staging-gateway.js";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {makeEnv} from "../../hub/tests/fixtures.mjs";
import worker from "../../hub/worker/index.js";
import riderGateway from "../../rider/api/[...path].js";
import adminGateway from "../api/admin/[...path].js";
import ownerLogin from "../api/admin-auth/[action].js";

const riderOrigin="https://mishwar-rider-staging.vercel.app";
const captainOrigin="https://mishwar-captain-staging.vercel.app";
const adminOrigin="https://mishwar-admin-staging.vercel.app";
const workerOrigin="https://mishwar-api-staging.abduuallah3.workers.dev";
const routeFixture="https://road-fixture.example.test";
const pickup={name:"Synthetic pickup",lat:24.7,lng:46.6};
const destination={name:"Synthetic destination",lat:24.71,lng:46.61};
const captainAccount={name:"Synthetic QA captain",phone:"0500000092",email:"trip-captain@example.test",password:"offline-fixture-captain-only"};
const ownerPassword="offline-fixture-owner-only-passphrase";

function nodeCall(handler,origin,path,{body,cookie,query}={}){
  const headers=new Map();
  const req={method:body?"POST":"GET",url:path,headers:{host:new URL(origin).host,
    ...(body?{origin,"content-type":"application/json"}:{}),...(cookie?{cookie}:{}),
    "x-vercel-forwarded-for":"198.51.100.3"},body,query};
  const res={
    statusCode:200, status(n){this.statusCode=n;return this;},
    setHeader(k,v){headers.set(k.toLowerCase(),v);return this;},
    end(value){this.body=value;}
  };
  return handler(req,res).then(()=>({status:res.statusCode,body:JSON.parse(String(res.body)),
    cookie:String(headers.get("set-cookie")||"").split(";")[0]}));
}

test("staging gateways show one trip through signed-in rider, captain and administration",async t=>{
  const db=makeEnv(true);
  let originalOpen=true;
  t.after(()=>{if(originalOpen)db.db.close();});
  const workerEnv={...db,MISHWAR_STAGING:"1",MISHWAR_STAGING_OSRM_BASE_URL:routeFixture,ALLOW_PUBLIC_ROUTE_QUOTES:"false",
    MISHWAR_STAGING_REQUIRE_GATEWAY:"1",MISHWAR_STAGING_GATEWAY_KEY:"9".repeat(64),
    MISHWAR_STAGING_RIDER_KEY:"r".repeat(48),MISHWAR_STAGING_ADMIN_KEY:"a".repeat(48)};
  const values={VERCEL:"1",VERCEL_ENV:"production",MISHWAR_STAGING:"1",
    MISHWAR_STAGING_GATEWAY_KEY:workerEnv.MISHWAR_STAGING_GATEWAY_KEY,
    MISHWAR_STAGING_RIDER_KEY:workerEnv.MISHWAR_STAGING_RIDER_KEY,
    MISHWAR_STAGING_ADMIN_KEY:workerEnv.MISHWAR_STAGING_ADMIN_KEY,MISHWAR_STAGING_OWNER_PASSWORD:ownerPassword,
    MISHWAR_STAGING_OWNER_SESSION_SECRET:"local-ephemeral-signing-material-for-stage-fixture"};
  const restore=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]));
  Object.assign(process.env,values);
  t.after(()=>{for(const [k,v] of Object.entries(restore)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});

  // No actual HTTP. Only the exact stage Worker and fixed road-fixture request
  // are served in memory; an unexpected destination fails the test.
  const outbound=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    const endpoint=new URL(url);
    outbound.push(endpoint.origin);
    if(endpoint.origin===workerOrigin){
      assert.equal(new Headers(options.headers).get("X-Mishwar-Stage-Gateway"),workerEnv.MISHWAR_STAGING_GATEWAY_KEY);
      return worker.fetch(new Request(url,options),workerEnv,{});
    }
    assert.equal(endpoint.origin,routeFixture);
    assert.match(endpoint.pathname,/^\/route\/v1\/driving\/(?:46\.6,24\.7|46\.61,24\.71);(?:46\.6,24\.7|46\.61,24\.71)$/);
    return Response.json({code:"Ok",routes:[{distance:2200,duration:480,
      geometry:{type:"LineString",coordinates:[[46.6,24.7],[46.61,24.71]]}}]});
  });

  const pass=(value,status,label)=>{assert.equal(value.status,status,label+" : "+(value.body?.error||""));return value.body;};
  // Prove the guest-facing gateway propagates the blocked state, then resume
  // with the explicitly configured synthetic route before any booking.
  const riderCookie="__Host-mishwar_sid="+db.verifiedToken("stage-fixture-rider");
  const rider=body=>nodeCall(riderGateway,riderOrigin,"/api/live",{body,cookie:riderCookie});
  const estimate=()=>nodeCall(riderGateway,riderOrigin,"/api/estimate",{
    body:{action:"estimate",pickup,destination,category:"economy"}});
  delete workerEnv.MISHWAR_STAGING_OSRM_BASE_URL;
  assert.equal((await worker.fetch(new Request(workerOrigin+"/version.json"),workerEnv,{})).status,403);
  const blocked=await estimate();
  assert.equal(pass(blocked,503,"unconfigured staging estimate").code,"STAGING_ROUTE_NOT_CONFIGURED");
  const signedInBlocked=await rider({action:"live_quote",pickup,destination,category:"economy"});
  assert.equal(pass(signedInBlocked,503,"signed-in rider blocked price").code,"STAGING_ROUTE_NOT_CONFIGURED");
  assert.deepEqual(outbound,[workerOrigin,workerOrigin]);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM route_rate_limits").get().n,0);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM ride_quotes").get().n,0);
  workerEnv.MISHWAR_STAGING_OSRM_BASE_URL=routeFixture;
  const preview=pass(await estimate(),200,"configured staging estimate");
  assert.equal(preview.provider,"OSRM");
  assert.equal(preview.demoProvider,false);
  assert.equal(preview.fallbackUsed,false);
  assert.equal(preview.distanceMeters,2200);
  assert.ok(preview.fare>0);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM ride_quotes").get().n,0);

  const login=await nodeCall(ownerLogin,adminOrigin,"/api/admin-auth/login",
    {body:{password:ownerPassword},query:{action:"login"}});
  assert.equal(pass(login,200,"admin normal login").authenticated,true);
  assert.match(login.cookie,/^__Host-mishwar_admin=/);
  assert.equal(pass(await nodeCall(ownerLogin,adminOrigin,"/api/admin-auth/session",
    {query:{action:"session"},cookie:login.cookie}),200,"signed admin session").authenticated,true);

  let captainCookie="";
  const captain=async(path,body)=>{
    const request=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
      method:"POST",url:path,headers:{host:new URL(captainOrigin).host,origin:captainOrigin,
        "content-type":"application/json",...(captainCookie?{cookie:captainCookie}:{})}});
    const reply=await proxyCaptain(request);
    const cookie=reply.headers.get("set-cookie");
    if(cookie)captainCookie=cookie.split(";")[0];
    return {status:reply.status,body:await reply.json()};
  };
  pass(await captain("/api/auth/register",captainAccount),201,"captain normal registration");
  assert.match(captainCookie,/^__Host-mishwar_captain=[a-f0-9]{64}$/);
  // Authorized local fixture only: model proof of ownership and approval
  // without invoking any public verification or using customer documents.
  const captainActor=db.db.prepare("SELECT actor FROM public_accounts WHERE role='captain' AND email=?").get(captainAccount.email).actor;
  db.db.prepare("UPDATE public_accounts SET phone_verified_at=?,verification_method='synthetic-fixture' WHERE actor=?").run(new Date().toISOString(),captainActor);
  db.db.prepare("UPDATE captain_applications SET user_id=?,status='active' WHERE id=?").run(captainActor,"11111111-1111-4111-8111-111111111111");
  const driver=body=>captain("/api/driver",body);
  pass(await driver({action:"available",available:true,lat:pickup.lat,lng:pickup.lng,accuracy:5,observedAt:new Date().toISOString()}),200,"captain online");

  const quote=pass(await rider({action:"live_quote",pickup,destination,category:"economy"}),200,"rider quote");
  assert.ok(quote.id);
  const {trip}=pass(await rider({action:"live_book",quoteId:quote.id,method:"cash",safetyPin:true}),201,"rider book");
  const id=trip.id;
  assert.ok(id);
  const path="/api/admin/operations/trips?id="+encodeURIComponent(id);
  pass(await nodeCall(adminGateway,adminOrigin,path),401,"no guest read");
  const snapshot=async expected=>{
    const a=pass(await nodeCall(adminGateway,adminOrigin,path,{cookie:login.cookie}),200,"admin detail");
    const r=pass(await rider({action:"live_watch",tripId:id}),200,"rider watch");
    assert.equal(a.id,id);assert.equal(a.status,expected);
    const view=r.trip||r.recentTrip;
    assert.equal(view?.id,id);assert.equal(view?.status,expected);
    return view;
  };
  pass(await driver({action:"accept",tripId:id}),200,"captain accept");
  await snapshot("arriving");
  pass(await driver({action:"trip_status",tripId:id,status:"arrived"}),200,"captain arrived");
  const atPickup=await snapshot("arrived");
  assert.match(String(atPickup.startPin),/^\d{4,6}$/);
  pass(await driver({action:"trip_status",tripId:id,status:"riding",pin:atPickup.startPin}),200,"captain starts with PIN");
  await snapshot("riding");
  pass(await driver({action:"trip_status",tripId:id,status:"completed",cashReceived:true}),200,"captain completes");
  await snapshot("completed");
  const history=pass(await driver({action:"history"}),200,"captain history");
  assert.ok(history.trips.some(x=>x.id===id&&x.status==="completed"));
  assert.equal(db.db.prepare("SELECT count(*) AS total FROM trip_settlements WHERE trip_id=?").get(id).total,1);
  assert.ok(outbound.includes(routeFixture));
  // Use a fresh on-disk backup made only from this synthetic fixture. Close
  // the source first, then reopen via a separate connection and exercise the same gateways.
  await t.test("completed trip survives a disk backup and is readable by all roles after restore",async()=>{
    const folder=await mkdtemp(join(tmpdir(),"mishwar-local-restore-"));
    let restored;
    try{
      const image=join(folder,"fixture.sqlite");
      await backup(db.db,image);
      db.db.close();originalOpen=false;
      restored=new DatabaseSync(image);
      assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
      assert.deepEqual(restored.prepare("PRAGMA foreign_key_check").all(),[]);
      workerEnv.DB=makeEnv(false,{existingDatabase:restored}).DB;
      await snapshot("completed");
      const history=pass(await driver({action:"history"}),200,"captain history after restore");
      assert.ok(history.trips.some(x=>x.id===id&&x.status==="completed"));
      assert.equal(restored.prepare("SELECT count(*) AS total FROM trip_settlements WHERE trip_id=?").get(id).total,1);
      pass(await nodeCall(adminGateway,adminOrigin,path),401,"no guest read after restore");
    }finally{
      restored?.close();
      await rm(folder,{recursive:true,force:true});
    }
  });
  assert.ok(outbound.every(origin=>[workerOrigin,routeFixture].includes(origin)));
});
