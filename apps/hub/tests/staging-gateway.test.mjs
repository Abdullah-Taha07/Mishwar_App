import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {proxyCaptain} from '../api/staging-gateway.js';

const host='mishwar-captain-staging.vercel.app';
const key='a'.repeat(64);
const session='__Host-mishwar_captain='+'b'.repeat(64);
const env={VERCEL:'1',MISHWAR_STAGING:'1',MISHWAR_STAGING_GATEWAY_KEY:key};
const req=(url='/api/driver?action=state')=>({method:'GET',url,headers:{host}});
const noFetch=()=>assert.fail('unexpected outbound request');

test('only canonical staging and configured credential can forward',async()=>{
  for(const [request,config] of [
    [req(),{}],[req(),{...env,MISHWAR_STAGING_GATEWAY_KEY:'x'}],
    [{...req(),headers:{host:'mishwar-captain.vercel.app'}},env],
    [req('/api/staging-gateway'),env],[req('/api/../internal/admin'),env]
  ]){
    // The proxy's catch block also handles transport errors, so count attempts explicitly.
    let touched=false;
    const response=await proxyCaptain(request,{env:config,fetcher:()=>{touched=true;return noFetch()}});
    assert.equal(response.status,503);
    assert.equal(touched,false);
  }
});

test('normal app auth and raw JSON survive; caller gateway credentials do not',async()=>{
  const request=Object.assign(Readable.from([Buffer.from('{"action":"status"}')]),req('/api/driver?a=b'),{method:'POST'});
  Object.assign(request.headers,{cookie:'cf_authorization=bad; '+session,origin:'https://'+host,'content-type':'application/json','x-mishwar-stage-gateway':'caller-key','cf-access-client-secret':'caller-secret'});
  let forwarded;
  const response=await proxyCaptain(request,{env,fetcher:async(url,options)=>{
    const body=await new Response(options.body).text();
    forwarded={url,options,body};
    return new Response('{"ok":true}',{headers:[
      ['Content-Type','application/json'],['Set-Cookie',session+'; Secure; HttpOnly; Path=/; SameSite=None'],
      ['Set-Cookie','CF_Authorization=ignored; Path=/'],['X-Mishwar-Stage-Gateway',key]
    ]});
  }});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true});
  assert.equal(forwarded.url,'https://mishwar-api-staging.abduuallah3.workers.dev/api/driver?a=b');
  assert.equal(forwarded.options.redirect,'error');
  assert.equal(forwarded.options.headers.get('x-mishwar-stage-gateway'),key);
  assert.equal(forwarded.options.headers.has('cf-access-client-secret'),false);
  assert.equal(forwarded.options.headers.get('cookie'),session);
  assert.equal(forwarded.options.headers.get('origin'),'https://'+host);
  assert.equal(forwarded.body,'{"action":"status"}');
  assert.deepEqual(response.headers.getSetCookie(),[session+'; Secure; HttpOnly; Path=/; SameSite=None']);
  assert.equal(response.headers.has('x-mishwar-stage-gateway'),false);
});

test('provider rejection or redirect returns a generic non-cacheable failure',async()=>{
  for(const upstream of [
    new Response(key,{status:403,headers:{'Content-Type':'text/html'}}),
    new Response(key,{status:302,headers:{Location:'https://example.test/'}}),
  ]){
    const response=await proxyCaptain(req(),{env,fetcher:async()=>upstream});
    assert.equal(response.status,503);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    assert.equal(response.headers.has('location'),false);
    assert.doesNotMatch(await response.text(),new RegExp(key));
  }
});

test('Vercel rewritten URL carries the matched endpoint and preserves ordinary query fields', async()=>{
  const forwarded=[];
  const fetcher=async url=>{forwarded.push(url);return Response.json({ok:true})};
  const response=await proxyCaptain(req('/api/staging-gateway?__mishwar_route=driver%2Fstate&lang=ar&x=1&x=2'),{env,fetcher});
  assert.equal(response.status,200);
  assert.deepEqual(forwarded,['https://mishwar-api-staging.abduuallah3.workers.dev/api/driver/state?lang=ar&x=1&x=2']);
  for(const path of ['/api/staging-gateway?__mishwar_route=..%2Finternal','/api/staging-gateway?__mishwar_route=health&__mishwar_route=driver','/api/health?__mishwar_route=driver','/api/staging-gateway?__mishwar_route=staging-gateway']){
    assert.equal((await proxyCaptain(req(path),{env,fetcher})).status,503);
  }
  assert.equal(forwarded.length,1);
});
