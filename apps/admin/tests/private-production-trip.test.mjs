import assert from "node:assert/strict";
import test from "node:test";
import {Readable} from "node:stream";
import {proxyCaptainProduction} from "../../hub/api/production-gateway.js";
import {makeEnv} from "../../hub/tests/fixtures.mjs";
import worker from "../../hub/worker/index.js";
import riderGateway from "../../rider/api/[...path].js";
import adminGateway from "../api/admin/[...path].js";
import ownerLogin from "../api/admin-auth/[action].js";

const riderOrigin="https://mishwar-rider.vercel.app";
const captainOrigin="https://mishwar-captain.vercel.app";
const adminOrigin="https://mishwar-admin-gamma.vercel.app";
const workerOrigin="https://mishwar-api.abduuallah3.workers.dev";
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

test("protected production gateway code shows one synthetic trip through signed-in rider, captain and administration",async t=>{
  const db=makeEnv(true);
  t.after(()=>db.db.close());
  const originKeys={rider:'a'.repeat(64),captain:'b'.repeat(64),admin:'c'.repeat(64)};
  const workerEnv={...db,OSRM_BASE_URL:routeFixture,ALLOW_PUBLIC_ROUTE_QUOTES:"true",
    MISHWAR_ORIGIN_MODE:"service-token",MISHWAR_ORIGIN_RIDER_TOKEN:originKeys.rider,
    MISHWAR_ORIGIN_CAPTAIN_TOKEN:originKeys.captain,MISHWAR_ORIGIN_ADMIN_TOKEN:originKeys.admin};
  const values={VERCEL:"1",VERCEL_ENV:"production",HUB_URL:workerOrigin,MISHWAR_WORKER_ACCESS:"service-token",
    MISHWAR_ORIGIN_TOKEN:originKeys.admin,HUB_SERVICE_KEY:workerEnv.RIDER_SERVICE_KEY,
    ADMIN_SERVICE_KEY:workerEnv.ADMIN_SERVICE_KEY,ADMIN_LOGIN_PASSWORD:ownerPassword,
    ADMIN_SESSION_SECRET:"local-ephemeral-signing-material-for-closed-fixture"};
  const restore=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]));
  Object.assign(process.env,values);
  t.after(()=>{for(const [k,v] of Object.entries(restore)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});

  // No actual HTTP. Only the exact production-shaped Worker and fixed road-fixture request
  // are served in memory; an unexpected destination fails the test.
  const outbound=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    const endpoint=new URL(url);
    outbound.push(endpoint.origin);
    if(endpoint.origin===workerOrigin){
      const headers=new Headers(options.headers);
      const role=endpoint.pathname.startsWith('/internal/administration/')?'admin':endpoint.pathname.startsWith('/internal/')?'rider':'captain';
      assert.equal(headers.get('x-mishwar-origin-token'),originKeys[role]);
      assert.equal(headers.get('cf-access-client-id'),null);
      return worker.fetch(new Request(url,options),workerEnv,{});
    }
    assert.equal(endpoint.origin,routeFixture);
    assert.match(endpoint.pathname,/^\/route\/v1\/driving\/(?:46\.6,24\.7|46\.61,24\.71);(?:46\.6,24\.7|46\.61,24\.71)$/);
    return Response.json({code:"Ok",routes:[{distance:2200,duration:480,
      geometry:{type:"LineString",coordinates:[[46.6,24.7],[46.61,24.71]]}}]});
  });

  const pass=(value,status,label)=>{assert.equal(value.status,status,label+" : "+(value.body?.error||""));return value.body;};
  const riderCookie="__Host-mishwar_sid="+db.verifiedToken("protected-fixture-rider");
  const rider=async body=>{
    process.env.MISHWAR_ORIGIN_TOKEN=originKeys.rider;
    try{return await nodeCall(riderGateway,riderOrigin,"/api/live",{body,cookie:riderCookie});}
    finally{process.env.MISHWAR_ORIGIN_TOKEN=originKeys.admin;}
  };
  const at=new Date().toISOString();
  db.db.prepare("INSERT INTO platform_settings VALUES('commission_bps','1500',?,'local-test-fixture')").run(at);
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
    const reply=await proxyCaptainProduction(request,{env:{...values,MISHWAR_ORIGIN_TOKEN:originKeys.captain}});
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
  pass(await driver({action:"trip_status",tripId:id,status:"completed",cashReceived:true}),409,"duplicate completion denied");
  const history=pass(await driver({action:"history"}),200,"captain history");
  assert.ok(history.trips.some(x=>x.id===id&&x.status==="completed"));
  assert.equal(db.db.prepare("SELECT count(*) AS total FROM trip_settlements WHERE trip_id=?").get(id).total,1);
  assert.ok(outbound.includes(routeFixture));
  const bill=db.db.prepare("SELECT t.fare_halalas,t.commission_bps,t.driver_id,c.discount_halalas,c.cash_due_halalas FROM trips t JOIN trip_commerce c ON c.trip_id=t.id WHERE t.id=?").get(id);
  const captainId=bill.driver_id;
  const fee=Math.round(bill.fare_halalas*bill.commission_bps/10000);
  const net=bill.fare_halalas-bill.discount_halalas-fee;
  assert.equal(bill.commission_bps,1500);
  assert.equal(bill.discount_halalas,0);
  assert.equal(bill.cash_due_halalas,bill.fare_halalas);
  assert.ok(fee>0&&net>0);
  assert.equal(db.db.prepare("SELECT balance_halalas FROM wallet_accounts WHERE account_id='commission'").get().balance_halalas,fee);
  assert.equal(db.db.prepare("SELECT balance_halalas FROM wallet_accounts WHERE account_id=?").get("captain:"+captainId).balance_halalas,-fee);
  assert.equal(db.db.prepare("SELECT SUM(amount_halalas) AS n FROM wallet_entries").get().n,0);
  assert.ok(outbound.every(origin=>[workerOrigin,routeFixture].includes(origin)));
  t.diagnostic(JSON.stringify({fareHalalas:bill.fare_halalas,feeHalalas:fee,netCashAfterFeeHalalas:net}));
});
