import test from 'node:test';
import assert from 'node:assert/strict';
import {makeEnv} from './fixtures.mjs';
import worker from '../worker/index.js';
import {privateOriginGuard} from '../worker/private-origin.js';
import {workerGatewayHeaders} from '../../vercel-hub-policy.mjs';

const hub='https://mishwar-api.abduuallah3.workers.dev';
const keys={rider:'a'.repeat(64),captain:'b'.repeat(64),admin:'c'.repeat(64)};
const env={MISHWAR_ORIGIN_MODE:'service-token',...Object.fromEntries(Object.entries(keys).map(([r,k])=>['MISHWAR_ORIGIN_'+r.toUpperCase()+'_TOKEN',k]))};
const req=(path,key,method='GET',origin=hub)=>new Request(origin+path,{method,headers:key?{'x-mishwar-origin-token':key}:{}});
test('only each Vercel role can reach its Worker paths; originals and previews reject anonymous access',async()=>{
 for(const [role,path] of [['rider','/internal/services'],['captain','/api/auth/session'],['admin','/internal/administration/operations/trips']]){
  assert.equal(await privateOriginGuard(req(path,keys[role]),env),null);
  for(const token of Object.values(keys).filter(x=>x!==keys[role]))assert.equal((await privateOriginGuard(req(path,token),env)).status,403);
  assert.equal((await worker.fetch(req(path),env)).status,403);
 }
 assert.equal((await worker.fetch(req('/'),env)).status,403);
 assert.equal((await worker.fetch(req('/api/health',keys.captain,'GET','https://preview-mishwar-api.example.test'),env)).status,403);
 assert.equal((await worker.fetch(req('/api/auth/session',null,'OPTIONS'),env)).status,403);
});
test('incomplete or shared credentials refuse traffic and the sole callback still requires authentication',async t=>{
 for(const config of [{...env,MISHWAR_ORIGIN_ADMIN_TOKEN:undefined},{...env,MISHWAR_ORIGIN_ADMIN_TOKEN:keys.rider}])
   assert.equal((await worker.fetch(req('/api/auth/session',keys.captain),config)).status,403);
 const path='/api/payments/moyasar-webhook';
 assert.equal(await privateOriginGuard(req(path,null,'POST'),env),null);
 assert.equal((await privateOriginGuard(req(path,null,'GET'),env)).status,403);
 assert.equal((await privateOriginGuard(req(path+'?unknown=1',null,'POST'),env)).status,403);
 const db=makeEnv();t.after(()=>db.db.close());
 t.mock.method(globalThis,'fetch',()=>assert.fail('missing signature must not contact a payment provider'));
 const response=await worker.fetch(new Request(hub+path,{method:'POST',body:'{}'}),
   {...db,...env,MOYASAR_ENABLED:'true',MOYASAR_SECRET_KEY:'sk_live_fixture_only',
     MOYASAR_PUBLIC_KEY:'pk_live_fixture_only',MOYASAR_WEBHOOK_SECRET:'f'.repeat(64)});
 assert.equal(response.status,403);
 assert.equal((await response.json()).error,'Missing signature');
 assert.equal(await privateOriginGuard(req('/api/auth/session'),{}),null);
});
test('the outbound token is only returned for the correct production role, host and Worker',()=>{
 const values={VERCEL:'1',VERCEL_ENV:'production',HUB_URL:hub,MISHWAR_WORKER_ACCESS:'service-token',MISHWAR_ORIGIN_TOKEN:keys.rider};
 const scope={role:'rider',host:'mishwar-rider.vercel.app',env:values,hub};
 assert.deepEqual(workerGatewayHeaders(scope),{'X-Mishwar-Origin-Token':keys.rider});
 assert.throws(()=>workerGatewayHeaders({...scope,host:'mishwar-rider-staging.vercel.app'}));
 assert.throws(()=>workerGatewayHeaders({...scope,hub:'https://unrelated.example.test'}));
});
