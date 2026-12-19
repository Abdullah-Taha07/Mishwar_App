import test from 'node:test';
import assert from 'node:assert/strict';
import {configuredHub,configuredServiceKey,configuredOwnerCredentials,workerGatewayHeaders} from '../../vercel-hub-policy.mjs';
const hub='https://mishwar-api-private-pilot.abduuallah3.workers.dev';
const old='https://mishwar-api.abduuallah3.workers.dev';
const env={VERCEL:'1',VERCEL_ENV:'production',HUB_URL:hub,MISHWAR_PRIVATE_PILOT:'1',
  MISHWAR_WORKER_ACCESS:'service-token',MISHWAR_PILOT_ORIGIN_TOKEN:'a'.repeat(64),
  MISHWAR_PILOT_ACCESS_CLIENT_ID:'i'.repeat(18)+'.access',MISHWAR_PILOT_ACCESS_CLIENT_SECRET:'s'.repeat(32),
  MISHWAR_PILOT_RIDER_KEY:'b'.repeat(64),MISHWAR_PILOT_ADMIN_KEY:'c'.repeat(64)};
const hosts={rider:'mishwar-rider.vercel.app',captain:'mishwar-captain.vercel.app',admin:'mishwar-admin-gamma.vercel.app'};
test('closed production pilot accepts exactly one backend and canonical Vercel hosts',()=>{
 for(const [role,host] of Object.entries(hosts)){
  assert.equal(configuredHub({role,host,env}),hub);
  assert.deepEqual(workerGatewayHeaders({role,host,env,hub}),{'X-Mishwar-Origin-Token':env.MISHWAR_PILOT_ORIGIN_TOKEN,
   'CF-Access-Client-Id':env.MISHWAR_PILOT_ACCESS_CLIENT_ID,'CF-Access-Client-Secret':env.MISHWAR_PILOT_ACCESS_CLIENT_SECRET});
  assert.throws(()=>workerGatewayHeaders({role,host,hub,env:{...env,MISHWAR_PILOT_ACCESS_CLIENT_SECRET:undefined}}));
  for(const bad of [{HUB_URL:old},{VERCEL_ENV:'preview'},{MISHWAR_STAGING:'1'},{MISHWAR_PILOT_ORIGIN_TOKEN:undefined}]){
   assert.equal(configuredHub({role,host,env:{...env,...bad}}),'');
   assert.throws(()=>workerGatewayHeaders({role,host,hub,env:{...env,...bad}}));
  }
  assert.equal(configuredHub({role,host:'preview.example.test',env}),'');
 }
 assert.equal(configuredServiceKey({role:'rider',env:{...env,MISHWAR_PILOT_RIDER_KEY:undefined,HUB_SERVICE_KEY:'real'}}),'');
 assert.equal(configuredOwnerCredentials({env:{...env,ADMIN_LOGIN_PASSWORD:'production-only'}}),null);
 assert.equal(configuredHub({role:'rider',host:hosts.rider,env:{...env,MISHWAR_PRIVATE_PILOT:undefined,HUB_URL:old}}),old);
});

import {privateOriginGuard} from '../worker/private-origin.js';
import {privatePilotBindings} from '../worker/private-pilot-bindings.js';
test('pilot Worker rejects anonymous/wrong-role requests and a non-pilot database',async()=>{
 const db={prepare:()=>({first:async()=>({purpose:'closed_production_one_ride'})})};
 const e={...env, DB:db, MISHWAR_ORIGIN_MODE:'service-token',
  MISHWAR_ORIGIN_CAPTAIN_TOKEN:'d'.repeat(64),MISHWAR_ORIGIN_RIDER_TOKEN:'e'.repeat(64),
  MISHWAR_ORIGIN_ADMIN_TOKEN:'f'.repeat(64),MISHWAR_PILOT_OSRM_TOKEN:'0'.repeat(64),
  OSRM_BASE_URL:'https://router.example.test',MISHWAR_PILOT_OSRM_ORIGIN:'https://router.example.test',
  MOYASAR_SECRET_KEY:'not-a-real-secret',AUTHENTICA_API_KEY:'not-a-real-secret'};
 const req=(path,token,method='GET')=>new Request(hub+path,{method,headers:token?{'X-Mishwar-Origin-Token':token}:{}});
 assert.equal((await privateOriginGuard(req('/version.json'),e)).status,403);
 assert.equal((await privateOriginGuard(req('/version.json',e.MISHWAR_ORIGIN_RIDER_TOKEN),e)).status,403);
 assert.equal(await privateOriginGuard(req('/version.json',e.MISHWAR_ORIGIN_CAPTAIN_TOKEN),e),null);
 assert.equal((await privateOriginGuard(req('/api/payments/moyasar-webhook',e.MISHWAR_ORIGIN_CAPTAIN_TOKEN,'POST'),e)).status,403);
 assert.equal((await privateOriginGuard(req('/version.json'),{})).status,403);
 assert.equal(await privatePilotBindings({...e,DB:{prepare(){throw Error('missing marker')}}}),null);
 assert.equal(await privatePilotBindings({...e,BUCKET:{}}),null);
 const bindings=await privatePilotBindings(e);
 assert.equal(bindings.DB,db);
 assert.equal(bindings.REQUIRE_COMMERCIAL_ROUTES,'false');
 for(const name of ['MOYASAR_SECRET_KEY','AUTHENTICA_API_KEY','BUCKET'])assert.equal(bindings[name],undefined);
});
