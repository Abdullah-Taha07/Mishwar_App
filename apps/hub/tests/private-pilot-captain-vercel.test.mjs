import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {proxyPrivateCaptainPilot} from '../api/private-pilot-gateway.js';

import {proxyCaptainProduction} from '../api/production-gateway.js';

const captain='mishwar-captain.vercel.app';
const pilot='https://mishwar-api-private-pilot.abduuallah3.workers.dev';
const normal='https://mishwar-api.abduuallah3.workers.dev';
const secret='a'.repeat(64);
const clientId='b'.repeat(32)+'.access';
const clientSecret='c'.repeat(64);
const req={method:'GET',url:'/api/private-pilot-gateway?__mishwar_route=auth/session',headers:{host:captain}};

test('pilot Vercel config only changes the Captain production destination and disables git auto-deploy',()=>{
  const load=file=>JSON.parse(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
  const canonical=load('vercel.json'), rider=load('../rider/vercel.json'), admin=load('../admin/vercel.json');
  const branch='review/private-production-unified-20261220';
  assert.equal(canonical.rewrites[0].destination,'/api/private-pilot-gateway?__mishwar_route=:path*');
  assert.equal(canonical.rewrites[1].destination,'/api/staging-gateway?__mishwar_route=:path*');
  assert.equal(canonical.rewrites[2].destination,'/api/backend-unavailable');
  for (const config of [canonical,rider]) assert.equal(config.git.deploymentEnabled[branch],false);
  assert.equal(admin.git.deploymentEnabled,false);
  assert.ok(!JSON.stringify(canonical).includes(normal));
});

test('pilot gateway never falls back to the normal Worker on missing flag or an incorrect upstream',async()=>{
  const env={VERCEL:'1',VERCEL_ENV:'production',MISHWAR_WORKER_ACCESS:'service-token',HUB_URL:normal,
    MISHWAR_ORIGIN_TOKEN:secret,MISHWAR_PILOT_ORIGIN_TOKEN:secret};
  const fetcher=async()=>assert.fail('no normal upstream call');
  for(const e of [env,{...env,MISHWAR_PRIVATE_PILOT:'1'}]){
    assert.equal((await proxyPrivateCaptainPilot(req,{env:e,fetcher})).status,503);
  }
});

test('canonical Captain request hits only the private Worker with server credentials',async()=>{
  const env={VERCEL:'1',VERCEL_ENV:'production',MISHWAR_PRIVATE_PILOT:'1',MISHWAR_WORKER_ACCESS:'service-token',
    HUB_URL:pilot,MISHWAR_PILOT_ORIGIN_TOKEN:secret,MISHWAR_PILOT_ACCESS_CLIENT_ID:clientId,MISHWAR_PILOT_ACCESS_CLIENT_SECRET:clientSecret};
  let calls=0;
  const result=await proxyPrivateCaptainPilot(req,{env,fetcher:async (url,init)=>{
    ++calls;
    assert.equal(url,pilot+'/api/auth/session');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.get('X-Mishwar-Origin-Token'),secret);
    assert.equal(init.headers.get('CF-Access-Client-Id'),clientId);
    assert.equal(init.headers.get('CF-Access-Client-Secret'),clientSecret);
    return Response.json({authenticated:false});
  }});
  assert.equal(calls,1);
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{authenticated:false});
});

test('shared gateway keeps normal production behavior, and normal entry cannot reinterpret the pilot alias',async()=>{
 const env={VERCEL:'1',VERCEL_ENV:'production',MISHWAR_WORKER_ACCESS:'service-token',
   HUB_URL:normal,MISHWAR_ORIGIN_TOKEN:secret};
 let count=0;
 const fetcher=async (url,init)=>{
   ++count;
   assert.equal(url,normal+'/api/auth/session');
   assert.equal(init.headers.get('X-Mishwar-Origin-Token'),secret);
   assert.equal(init.headers.has('CF-Access-Client-Id'),false);
   return Response.json({authenticated:false});
 };
 const legacy={...req,url:'/api/production-gateway?__mishwar_route=auth/session'};
 assert.equal((await proxyCaptainProduction(legacy,{env,fetcher})).status,200);
 assert.equal((await proxyCaptainProduction(req,{env,fetcher})).status,503);
 assert.equal(count,1);
});
