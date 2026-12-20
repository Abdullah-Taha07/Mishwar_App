import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeEnv} from './fixtures.mjs';
import {PILOT_OSRM_ORIGIN} from '../worker/routing.js';
import worker,{handleApi} from '../worker/index.js';
import {captainAuth,freeAuth,passwordDigest,publicSession} from '../worker/free-auth.js';
import {riderSession,handleRiderAuth} from '../worker/rider-auth.js';

const privateHost='https://mishwar-api-private-pilot.abduuallah3.workers.dev';
const phone='+966500000001', actor='qa-applicant', pass='local-ephemeral-secret';
const loginReq=(path,body,headers={})=>new Request(privateHost+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json',...headers}:headers,body:body?JSON.stringify(body):undefined});

async function seed(env,role,verify='private_pilot'){
  const at=new Date().toISOString(),salt='1'.repeat(64);
  const identity=role==='captain'?actor:'rider:local-fixture';
  env.db.prepare('INSERT INTO public_accounts(role,phone,actor,name,email,salt,password_hash,created_at,phone_verified_at,verification_method) VALUES(?,?,?,?,?,?,?,?,?,?)').run(role,phone,identity,'Test User',role+'@example.test',salt,await passwordDigest(pass,salt),at,at,verify);
  return identity;
}

test('D1-only pilot Captain login/read accepts only the active preseeded application, no onboarding',async t=>{
  const env=makeEnv(true);t.after(()=>env.db.close());delete env.BUCKET;env.MISHWAR_PRIVATE_PILOT='1';
  await seed(env,'captain');
  assert.equal((await captainAuth(loginReq('/api/auth/register',{phone,password:pass}),env)).status,403);
  assert.equal((await captainAuth(loginReq('/api/auth/phone-otp-start',{}),env)).status,403);
  assert.equal((await captainAuth(loginReq('/api/auth/password-login',{email:'captain@example.test',password:'not-correct'}),env)).status,400);
  const initial=await captainAuth(loginReq('/api/auth/session',null,{'oai-authenticated-user-id':actor}),env);
  assert.equal((await initial.json()).authenticated,false);
  env.db.prepare("UPDATE captain_applications SET status='active' WHERE user_id=?").run(actor);
  const signIn=await captainAuth(loginReq('/api/auth/password-login',{email:'captain@example.test',password:pass}),env);
  const cookie=signIn.headers.get('set-cookie').split(';')[0];
  assert.match(cookie,/^__Host-mishwar_captain=[a-f0-9]{64}$/);
  assert.equal((await signIn.json()).phoneVerified,true);
  assert.equal((await (await captainAuth(loginReq('/api/auth/session',null,{cookie}),env)).json()).application.status,'active');
  const headers={'oai-authenticated-user-id':actor};
  assert.equal((await handleApi(loginReq('/api/login',{phone},headers),env)).status,200);
  assert.equal((await handleApi(loginReq('/api/login',{phone:'+966500000002'},headers),env)).status,403);
  assert.equal((await handleApi(loginReq('/api/application',null,headers),env)).status,200);
  assert.equal((await handleApi(loginReq('/api/application',{phone},headers),env)).status,503);
  assert.equal((await handleApi(loginReq('/api/login',{phone}),env)).status,401);
  assert.equal((await handleApi(loginReq('/api/login',{phone},headers),{...env,MISHWAR_PRIVATE_PILOT:undefined})).status,503);
  env.db.prepare("UPDATE captain_applications SET status='rejected' WHERE user_id=?").run(actor);
  assert.equal((await handleApi(loginReq('/api/login',{phone},headers),env)).status,403);
  assert.equal((await handleApi(loginReq('/api/application',null,headers),env)).status,404);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM trips').get().n,0);
});

test('pilot Rider only accepts seeded private credentials, no legacy or SMS paths',async t=>{
  const env=makeEnv();t.after(()=>env.db.close());delete env.BUCKET;env.MISHWAR_PRIVATE_PILOT='1';
  const actor=await seed(env,'rider','manual_call');
  const p={action:'password-login',email:'rider@example.test',password:pass};
  assert.equal((await freeAuth(env,'rider',p)).status,400);
  const legacy=env.verifiedToken(actor);
  assert.equal(await riderSession(env,legacy),null);
  env.db.prepare("UPDATE public_accounts SET verification_method='private_pilot'").run();
  const fresh=await freeAuth(env,'rider',p);
  assert.equal(fresh.status,200);
  const data=await fresh.json();
  assert.equal(data.phoneVerified,true);
  assert.equal((await publicSession(env,data.sessionToken,'rider')).actor,actor);
  assert.equal((await riderSession(env,data.sessionToken)).actor,actor);
  for(const action of ['register','start','check','profile','phone-otp-start','email-start']){
    const blocked=await handleRiderAuth(loginReq('/internal/rider-auth',{action,sessionToken:data.sessionToken},{'x-mishwar-key':env.RIDER_SERVICE_KEY}),env);
    assert.equal(blocked.status,403);
    assert.equal((await blocked.json()).code,'PILOT_AUTH_DISABLED');
  }
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM trips').get().n,0);
});

test('isolated pilot health uses D1 and no storage and keeps the signed origin fence',async t=>{
  const e=makeEnv();t.after(()=>e.db.close());delete e.BUCKET;
  e.db.exec("CREATE TABLE mishwar_private_pilot_scope(singleton INTEGER,purpose TEXT);INSERT INTO mishwar_private_pilot_scope VALUES(1,'closed_production_one_ride')");
  Object.assign(e,{MISHWAR_PRIVATE_PILOT:'1',MISHWAR_ORIGIN_MODE:'service-token',
    MISHWAR_PILOT_RIDER_KEY:'1'.repeat(64),MISHWAR_PILOT_ADMIN_KEY:'2'.repeat(64),MISHWAR_PILOT_OSRM_TOKEN:'3'.repeat(64),
    MISHWAR_ORIGIN_RIDER_TOKEN:'4'.repeat(64),MISHWAR_ORIGIN_CAPTAIN_TOKEN:'5'.repeat(64),MISHWAR_ORIGIN_ADMIN_TOKEN:'6'.repeat(64),
    MISHWAR_PILOT_OSRM_VPC:{fetch:async()=>{throw Error('health must not call OSRM')}}});
  assert.equal(PILOT_OSRM_ORIGIN,'http://127.0.0.1:5101');
  assert.equal((await worker.fetch(loginReq('/api/health',null),e,{})).status,403);
  const signed=loginReq('/api/health',null,{'x-mishwar-origin-token':e.MISHWAR_ORIGIN_CAPTAIN_TOKEN});
  const ready=await worker.fetch(signed,e,{});
  assert.equal(ready.status,200);
  assert.equal((await ready.json()).ready,true);
  assert.equal((await worker.fetch(signed,{...e,BUCKET:{}},{})).status,503);
});
