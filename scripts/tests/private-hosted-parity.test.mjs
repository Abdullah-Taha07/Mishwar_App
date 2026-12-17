import test from 'node:test';
import assert from 'node:assert/strict';
import {privateHostedParity as verify,targets} from '../private-hosted-parity.mjs';
const revision='a'.repeat(40);
const version='v-abcdef012345';
const manifest={revision,versions:Object.fromEntries(Object.keys(targets).map(r=>[r,version]))};
const token='b'.repeat(64),cookie='synthetic-session';
const deniedWorker=()=>Response.json({code:'PRIVATE_ORIGIN_REQUIRED'},{status:403});
const deniedUI=()=>new Response(null,{status:302,headers:{location:'https://vercel.com/sso-api?test=1'}});
test('four authorized fingerprints only count after refusal of anonymous reads on the exact same endpoint',async()=>{
 const out=await verify({manifest,workerToken:token,cookies:{rider:cookie,captain:cookie,admin:cookie},fetcher:async(url,init)=>{
  assert.equal(init.redirect,'manual');
  assert.ok(Object.values(targets).includes(url));
  if(url===targets.worker){
   if(!init.headers['X-Mishwar-Origin-Token'])return deniedWorker();
   assert.deepEqual(init.headers,{'X-Mishwar-Origin-Token':token});
  }else{
   assert.equal(init.headers['X-Mishwar-Origin-Token'],undefined);
   if(!init.headers.Cookie)return deniedUI();
  }
  return Response.json({version});
 }});
 assert.equal(out.denied,4);
 assert.equal(out.matched,4);
 assert.equal(out.fieldAcceptance,false);
 assert.ok(!JSON.stringify(out).includes(token));
 assert.ok(!JSON.stringify(out).includes(cookie));
});
test('an anonymous 200 or stale version cannot pass; no authorized credential is sent to an open endpoint',async()=>{
 const out=await verify({manifest,workerToken:token,cookies:{rider:cookie},fetcher:async(url,{headers})=>{
  if(url===targets.worker){assert.deepEqual(headers,{});return Response.json({version});}
  return headers.Cookie?Response.json({version:'v-000000000000'}):deniedUI();
 }});
 assert.equal(out.denied,3);
 assert.equal(out.matched,0);
 assert.equal(out.results.find(r=>r.role==='rider').fingerprint,'mismatch');
});
