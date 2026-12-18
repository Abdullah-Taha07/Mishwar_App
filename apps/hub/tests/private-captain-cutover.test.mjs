import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {renderPrivateCaptainRouting} from '../../../scripts/render-private-captain-routing.mjs';
import {proxyCaptainProduction} from '../api/production-gateway.js';
import worker from '../worker/index.js';
import {makeEnv} from './fixtures.mjs';

test('captain can switch to the authenticated gateway before enforcement, but cannot roll back to direct routing after enforcement',async t=>{
  const hub='https://mishwar-api.abduuallah3.workers.dev';
  const host='mishwar-captain.vercel.app';
  const tokens={MISHWAR_ORIGIN_CAPTAIN_TOKEN:'a'.repeat(64),MISHWAR_ORIGIN_RIDER_TOKEN:'b'.repeat(64),MISHWAR_ORIGIN_ADMIN_TOKEN:'c'.repeat(64)};
  const unguarded=makeEnv(),guarded={...unguarded,...tokens,MISHWAR_ORIGIN_MODE:'service-token'};
  t.after(()=>unguarded.db.close());
  const oldConfig=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
  const protectedConfig=renderPrivateCaptainRouting(oldConfig);
  const env={VERCEL:'1',VERCEL_ENV:'production',HUB_URL:hub,MISHWAR_WORKER_ACCESS:'service-token',MISHWAR_ORIGIN_TOKEN:tokens.MISHWAR_ORIGIN_CAPTAIN_TOKEN};
  // Derive the destination from the actual and proposed production rewrite.
  // Only the substitution is simulated: requests exercise the Worker and proxy code.
  const use=(config,fixture)=>{
    const destination=config.rewrites[0].destination.replace(':path*','auth/session');
    const fetcher=(url,init)=>worker.fetch(new Request(url,init),fixture);
    if(destination.startsWith(hub+'/'))return fetcher(destination);
    return proxyCaptainProduction({method:'GET',url:destination,headers:{host}},{env,fetcher});
  };
  assert.equal(oldConfig.rewrites[0].destination,hub+'/api/:path*');
  for(const fixture of [unguarded,guarded]){
    const response=await use(protectedConfig,fixture);
    assert.equal(response.status,200);
    assert.equal((await response.json()).authenticated,false);
  }
  assert.equal((await use(oldConfig,unguarded)).status,200);
  const rejected=await use(oldConfig,guarded);
  assert.equal(rejected.status,403);
  assert.equal((await rejected.json()).code,'PRIVATE_ORIGIN_REQUIRED');
});
