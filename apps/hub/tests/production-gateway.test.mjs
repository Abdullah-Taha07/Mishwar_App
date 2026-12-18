import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import test from 'node:test';
import {makeEnv} from './fixtures.mjs';
import worker from '../worker/index.js';
import {transitionMaintenance} from '../worker/maintenance.js';
import {proxyCaptainProduction as proxy} from '../api/production-gateway.js';

const host='mishwar-captain.vercel.app';
const origin='https://'+host;
const upstream='https://mishwar-api.abduuallah3.workers.dev';
const env={VERCEL:'1',VERCEL_ENV:'production',HUB_URL:upstream,MISHWAR_WORKER_ACCESS:'required',
  MISHWAR_WORKER_ACCESS_CLIENT_ID:'synthetic_client_fixture.access',
  MISHWAR_WORKER_ACCESS_CLIENT_SECRET:'synthetic_service_secret_fixture_000'};
const cookie='__Host-mishwar_captain='+ 'a'.repeat(64);

test('captain forwards the application session with service authentication only at the Worker',async()=>{
  const req={method:'GET',url:'/api/production-gateway?__mishwar_route=auth%2Fsession',headers:{host,cookie:cookie+'; another=private','cf-access-client-id':'browser-input'}};
  const result=await proxy(req,{env,fetcher:async(url,init)=>{
    assert.equal(url,upstream+'/api/auth/session');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.get('cf-access-client-id'),env.MISHWAR_WORKER_ACCESS_CLIENT_ID);
    assert.equal(init.headers.get('cf-access-client-secret'),env.MISHWAR_WORKER_ACCESS_CLIENT_SECRET);
    assert.equal(init.headers.get('cookie'),cookie);
    const headers=new Headers();
    headers.append('set-cookie',cookie+'; Path=/; Secure; HttpOnly; SameSite=Strict');
    headers.append('set-cookie','CF_Authorization=provider; Path=/; Secure; HttpOnly');
    return Response.json({authenticated:true},{headers});
  }});
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{authenticated:true});
  assert.equal(result.headers.getSetCookie().length,1);
  assert.match(result.headers.getSetCookie()[0],/^__Host-mishwar_captain=/);
  assert.equal(result.headers.get('cache-control'),'no-store');
});

test('captain live JSON body and throttle guidance pass through',async()=>{
  const body='{"action":"realtime"}';
  const req=Object.assign(Readable.from([body]),{method:'POST',url:'/api/driver',headers:{host,origin,'content-type':'application/json',cookie}});
  const result=await proxy(req,{env,fetcher:async(url,{body:received,headers})=>{
    assert.equal(url,upstream+'/api/driver');
    assert.equal(headers.get('origin'),origin);
    assert.equal(received.toString(),body);
    return Response.json({status:'wait'},{status:429,headers:{'retry-after':'8'}});
  }});
  assert.equal(result.status,429);
  assert.equal(result.headers.get('retry-after'),'8');
});

test('non-captain services and unconfigured routes are not connected by the gateway',async()=>{
  const fetcher=()=>assert.fail('no request should be sent');
  for(const [method,url,headers,config] of [
    ['GET','/api/auth/session',{host:'mishwar-captain-staging.vercel.app'},env],
    ['GET','/api/auth/session',{host},{...env,MISHWAR_WORKER_ACCESS_CLIENT_SECRET:undefined}],
    ['POST','/api/driver',{host,origin:'https://example.test','content-type':'application/json'},env],
    ['POST','/api/payments/moyasar-webhook',{host,origin,'content-type':'application/json'},env],
    ['POST','/api/application',{host,origin,'content-type':'multipart/form-data; boundary=test'},env],
    ['GET','/api/admin/applications',{host},env],
  ]) assert.equal((await proxy({method,url,headers},{env:config,fetcher})).status,503,url);
});

const uploadEnv={...env,MISHWAR_CAPTAIN_PRIVATE_UPLOAD:'1'};
const reservation='00000000-0000-4000-8000-000000000000';
const upload='/api/captain-upload-intent';
const part=upload+'/'+reservation+'/license/0';
const finalize=upload+'/'+reservation+'/application';
const json='application/json',binary='application/octet-stream';
function reqFor(method,url,type,body,extra={}){
  return Object.assign(Readable.from(body),{method,url,headers:{host,origin,cookie,'content-type':type,...extra}});
}

test('private upload forwards only three bounded contracts to the fixed Worker host',async()=>{
  for(const {method,path,type,buffer} of [
    {method:'POST',path:upload,type:json,buffer:Buffer.from('{"purpose":"application"}')},
    {method:'PUT',path:part,type:binary,buffer:Buffer.alloc(2*1024*1024,7)},
    {method:'POST',path:finalize,type:json,buffer:Buffer.from('{"consent":true}')},
  ]){
    const url='/api/production-gateway?__mishwar_route='+encodeURIComponent(path.slice(5));
    const result=await proxy(reqFor(method,url,type,[buffer],{'cf-access-client-secret':'untrusted browser value'}),{
      env:uploadEnv,fetcher:async(destination,init)=>{
        assert.equal(destination,upstream+path);
        assert.equal(init.method,method);
        assert.equal(init.headers.get('content-length'),String(buffer.length));
        assert.equal(init.headers.get('cookie'),cookie);
        assert.equal(init.headers.get('cf-access-client-secret'),env.MISHWAR_WORKER_ACCESS_CLIENT_SECRET);
        assert.deepEqual(init.body,buffer);
        return Response.json({ok:true},{status:201});
      },
    });
    assert.equal(result.status,201);
  }
});

test('private upload rejects wrong scope, request metadata and actual over-limit bytes without forwarding',async()=>{
  const full=Buffer.alloc(2*1024*1024);
  const fetcher=()=>assert.fail('invalid request reached origin');
  for(const [req,config,status] of [
    [reqFor('POST',upload,json,['{}']),env,503],
    [reqFor('PUT',part,binary,[full,Buffer.from([1])]),uploadEnv,413],
    [reqFor('PUT',part,binary,[Buffer.from([1])],{'content-length':'2'}),uploadEnv,413],
    [reqFor('POST',finalize,json,[Buffer.alloc(8193)]),uploadEnv,413],
    [reqFor('PUT',part,binary,[Buffer.alloc(1)],{origin:'https://fixture.invalid'}),uploadEnv,503],
    [reqFor('PUT',part,binary,[Buffer.alloc(1)],{cookie:cookie+'; __Host-mishwar_captain=invalid'}),uploadEnv,401],
    [reqFor('PUT',part+'?x=1',binary,[Buffer.alloc(1)]),uploadEnv,503],
    [reqFor('PUT',part+'0',binary,[Buffer.alloc(1)]),uploadEnv,503],
    [reqFor('PUT',part,json,['{}']),uploadEnv,415],
    [reqFor('PUT','/api/application',binary,[Buffer.alloc(1)]),uploadEnv,503],
  ])assert.equal((await proxy(req,{env:config,fetcher})).status,status);
});

test('oversized captain JSON and ambiguous sessions stop before the Worker',async()=>{
  const fetcher=()=>assert.fail('invalid request reached Worker');
  for(const [req,code] of [
    [reqFor('POST','/api/auth/login',json,[Buffer.alloc(24*1024),Buffer.from('x')]),413],
    [reqFor('POST','/api/driver',json,[Buffer.from('{}')],{'content-length':'1'}),413],
    [reqFor('POST','/api/driver',json,[Buffer.from('{}')],{cookie:cookie+'; __Host-mishwar_captain=invalid'}),401],
  ])assert.equal((await proxy(req,{env,fetcher})).status,code);
});

test('protected captain bridge authenticates, polls, checks realtime readiness and logs out with the actual Worker',async t=>{
  const fixture=makeEnv();
  t.after(()=>fixture.db.close());
  const bridge=async(path,{body,session}={})=>{
    const req=reqFor(body?'POST':'GET',path,json,body?[Buffer.from(JSON.stringify(body))]:[],{cookie:session||''});
    return proxy(req,{env,fetcher:async(url,opts)=>{
      assert.equal(new URL(url).origin,upstream);
      assert.equal(opts.headers.get('cf-access-client-id'),env.MISHWAR_WORKER_ACCESS_CLIENT_ID);
      return worker.fetch(new Request(url,opts),fixture);
    }});
  };
  const account={name:'Fixture Captain',phone:'0500000092',email:'fixture-captain@example.invalid',password:'Fixture-2026-password'};
  const registered=await bridge('/api/auth/register',{body:account});
  assert.equal(registered.status,201,await registered.clone().text());
  const session=registered.headers.getSetCookie()[0].split(';')[0];
  assert.match(session,/^__Host-mishwar_captain=[a-f0-9]{64}$/);
  const action=(action,session)=>bridge('/api/driver',{body:{action},session});
  assert.equal((await action('watch',session)).status,401);
  const {actor,phone}=fixture.db.prepare("SELECT actor,phone FROM public_accounts WHERE role='captain'").get();
  fixture.db.prepare("UPDATE public_accounts SET phone_verified_at='2025-01-01' WHERE actor=?").run(actor);
  fixture.db.prepare("INSERT INTO captain_applications(id,user_id,phone,email,personal_json,vehicle_json,documents_json,status,submitted_at) VALUES('fixture-app',?,?,?,'{}','{}','{}','active','2025-01-01')").run(actor,phone,account.email);
  const current=await bridge('/api/auth/session',{session});
  assert.equal((await current.json()).phoneVerified,true);
  const watch=await action('watch',session);
  assert.equal(watch.status,200,await watch.clone().text());
  const realtime=await action('realtime_token',session);
  assert.equal(realtime.status,200);
  assert.equal((await realtime.json()).transport,'polling');
  const logout=await bridge('/api/auth/logout',{body:{},session});
  assert.equal(logout.status,200);
  assert.match(logout.headers.getSetCookie()[0],/Max-Age=0/);
  assert.equal((await action('watch',session)).status,401);
});

test('protected readiness probes preserve availability without forwarding session data or diagnostics',async()=>{
  for(const [path,requestUrl] of [
    ['/api/health','/api/production-gateway?__mishwar_route=health'],
    ['/api/maintenance','/api/maintenance'],
  ]){
    const req={method:'GET',url:requestUrl,headers:{host,cookie,origin,'x-mishwar-origin-token':'not trusted'}};
    const response=await proxy(req,{env,fetcher:async(url,init)=>{
      assert.equal(url,upstream+path);
      assert.equal(init.headers.get('accept'),'application/json');
      assert.equal(init.headers.get('cookie'),null);
      assert.equal(init.headers.get('origin'),null);
      assert.equal(init.headers.get('cf-access-client-secret'),env.MISHWAR_WORKER_ACCESS_CLIENT_SECRET);
      return Response.json({ready:true,adminConfigured:true,mode:'open'},{headers:{'set-cookie':cookie+'; Path=/; Secure; HttpOnly','x-diagnostics':'internal'}});
    }});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{ready:true});
    assert.deepEqual(response.headers.getSetCookie(),[]);
    assert.equal(response.headers.get('x-diagnostics'),null);
    assert.equal(response.headers.get('cache-control'),'no-store');
  }
});

test('readiness rejects noncanonical scope before fetch',async()=>{
  for(const [method,url,headers,config] of [
    ['POST','/api/health',{host,origin,'content-type':'application/json'},env],
    ['HEAD','/api/maintenance',{host},env],
    ['GET','/api/health?verbose=1',{host},env],
    ['GET','/api/production-gateway?__mishwar_route=health&__mishwar_route=maintenance',{host},env],
    ['GET','/api/health',{host:'mishwar-captain-staging.vercel.app'},env],
    ['GET','/api/health',{host},{...env,MISHWAR_WORKER_ACCESS_CLIENT_SECRET:undefined}],
  ]){
    assert.equal((await proxy({method,url,headers},{env:config,fetcher:()=>assert.fail('unexpected upstream request')})).status,503);
  }
});

test('readiness never treats access denial, maintenance, or invalid or oversized responses as ready',async()=>{
  const req={method:'GET',url:'/api/health',headers:{host}};
  for(const upstreamResponse of [
    Response.json({ready:true},{status:403}),
    Response.json({ready:false,mode:'maintenance'},{status:503}),
    Response.json({ready:false}),
    Response.json({ready:'true'}),
    Response.json({ready:true,pad:'x'.repeat(1024)}),
    new Response('invalid',{headers:{'content-type':'application/json'}}),
    new Response('login',{headers:{'content-type':'text/html'}}),
  ]){
    const response=await proxy(req,{env,fetcher:async()=>upstreamResponse});
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{ready:false});
  }
});

test('both readiness probes reach the actual protected Worker without writes',async t=>{
  const fixture=Object.assign(makeEnv(),{
    MISHWAR_ORIGIN_MODE:'service-token',
    MISHWAR_ORIGIN_CAPTAIN_TOKEN:'1'.repeat(64),
    MISHWAR_ORIGIN_RIDER_TOKEN:'2'.repeat(64),
    MISHWAR_ORIGIN_ADMIN_TOKEN:'3'.repeat(64),
  });
  t.after(()=>fixture.db.close());
  const service={...env,MISHWAR_WORKER_ACCESS:'service-token',MISHWAR_ORIGIN_TOKEN:fixture.MISHWAR_ORIGIN_CAPTAIN_TOKEN};
  const fetcher=(url,init)=>worker.fetch(new Request(url,init),fixture,{waitUntil(){assert.fail('readiness must not schedule background work');}});
  const changes=()=>fixture.db.prepare('SELECT total_changes() AS n').get().n;
  const read=(url,config)=>proxy({method:'GET',url,headers:{host,cookie}},{env:config,fetcher});
  const start=changes();
  for(const path of ['/api/health','/api/maintenance']){
    assert.equal((await worker.fetch(new Request(upstream+path),fixture)).status,403);
    const response=await read(path,service);
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{ready:true});
  }
  assert.equal(changes(),start);
  for(const targetMode of ['draining','frozen']){
    const {mode,epoch}=fixture.db.prepare('SELECT mode,epoch FROM maintenance_state').get();
    await transitionMaintenance(fixture.DB,{expectedMode:mode,expectedEpoch:epoch,targetMode});
  }
  const frozen=changes();
  for(const path of ['/api/health','/api/maintenance']){
    const response=await read(path,service);
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{ready:false});
  }
  assert.equal(changes(),frozen);
});
