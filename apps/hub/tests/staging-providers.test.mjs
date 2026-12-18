import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import {makeEnv} from './fixtures.mjs';
import {isIsolatedStage, isolatedStageBindings} from '../worker/staging-providers.js';

const stage = 'https://mishwar-api-staging.abduuallah3.workers.dev';
const production = 'https://mishwar-api.abduuallah3.workers.dev';

function throughStageGateway(request, env) {
  const key='a'.repeat(64);
  request.headers.set('X-Mishwar-Stage-Gateway',key);
  return worker.fetch(request,{...env,MISHWAR_STAGING:'1',
    MISHWAR_STAGING_REQUIRE_GATEWAY:'1',MISHWAR_STAGING_GATEWAY_KEY:key},{});
}

test('the exact stage and deployment marker retain service bindings but discard provider settings', () => {
  const db = {};
  const env = {DB: db, RIDER_SERVICE_KEY: 'fixture', ADMIN_SERVICE_KEY: 'fixture', AUTHENTICA_API_KEY: 'fixture',
    TWILIO_AUTH_TOKEN: 'fixture', RESEND_API_KEY: 'fixture', MOYASAR_SECRET_KEY: 'fixture',
    GOOGLE_MAPS_BROWSER_KEY: 'fixture', TOMTOM_MAPS_BROWSER_KEY: 'fixture', ABLY_API_KEY: 'fixture',
    VAPID_PRIVATE_JWK: 'fixture', FCM_SERVICE_ACCOUNT_JSON: 'fixture', NATIVE_PUSH_ENABLED: 'true',
    MOYASAR_ENABLED: 'true', TOMTOM_ENABLED: 'true', APPLE_PAY_ENABLED: 'true', SCHEDULER_ENABLED: 'true'};
  const stageEnv = isolatedStageBindings({...env,MISHWAR_STAGING_RIDER_KEY:'r'.repeat(48),MISHWAR_STAGING_ADMIN_KEY:'a'.repeat(48)});
  assert.equal(stageEnv.DB, db);
  assert.equal(stageEnv.RIDER_SERVICE_KEY, 'r'.repeat(48));
  assert.equal(stageEnv.ADMIN_SERVICE_KEY, 'a'.repeat(48));
  assert.equal(isolatedStageBindings(env).RIDER_SERVICE_KEY, undefined);
  assert.equal(isolatedStageBindings(env).ADMIN_SERVICE_KEY, undefined);
  for (const key of Object.keys(env).filter(key => !['DB','ADMIN_SERVICE_KEY','RIDER_SERVICE_KEY'].includes(key))) {
    assert.equal(stageEnv[key], key.endsWith('_ENABLED') ? 'false' : undefined, key);
    assert.ok(env[key], key);
  }
  assert.equal(isIsolatedStage(env, new Request(stage)), true);
  assert.equal(isIsolatedStage(env, new Request(production)), false);
  assert.equal(isIsolatedStage(env, new Request(stage + '.example.test')), false);
  assert.equal(isIsolatedStage({MISHWAR_STAGING:'1'}), true);
});

test('real stage dispatch refuses payment callbacks and background schedules before accessing storage', async () => {
  let storageCalls = 0;
  const guarded = {MOYASAR_SECRET_KEY:'fixture', SCHEDULER_ENABLED:'true',
    DB:{prepare(){storageCalls++; throw Error('storage touched')}}};
  const r = await throughStageGateway(new Request(stage + '/api/payments/moyasar-webhook', {method:'POST'}), guarded);
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /المدفوعات غير مفعّلة/);
  await worker.scheduled({}, {...guarded, MISHWAR_STAGING:'1'}, {});
  assert.equal(storageCalls,0);
  assert.equal(guarded.MOYASAR_SECRET_KEY,'fixture');
});

test('staging service-status reports inherited native-push and payment flags inactive', async t => {
  const env = makeEnv();
  t.after(() => env.db.close());
  const key = 'r'.repeat(48);
  const response = await throughStageGateway(new Request(stage + '/internal/services', {
    headers: {'x-mishwar-key': key},
  }), {
    ...env, MISHWAR_STAGING_RIDER_KEY: key, NATIVE_PUSH_ENABLED: 'true', FCM_SERVICE_ACCOUNT_JSON: 'fixture',
    MOYASAR_ENABLED: 'true', APPLE_PAY_ENABLED: 'true', MOYASAR_SECRET_KEY: 'sk_live_fixture',
    MOYASAR_PUBLIC_KEY: 'pk_live_fixture',
  });
  assert.equal(response.status, 200);
  const status = Object.fromEntries((await response.json()).features.map(x => [x.id, x.ready]));
  assert.equal(status.native_push, false);
  assert.equal(status.payments, false);
  assert.equal(status.applepay, false);
});


test('stage accepts only its dedicated HTTPS route endpoint, never inherited routing or public demos',()=>{
  const env={OSRM_BASE_URL:'https://inherited.example.test',OSRM_FALLBACK_URL:'https://fallback.example.test'};
  for(const value of [undefined,'http://route.example.test','https://router.project-osrm.org.','https://routing.openstreetmap.de/routed-car','https://route.example.test/?key=test']){
    const stage=isolatedStageBindings({...env,MISHWAR_STAGING_OSRM_BASE_URL:value});
    assert.equal(stage.MISHWAR_STAGING,'1');
    assert.equal(stage.OSRM_BASE_URL,undefined);
    assert.equal(stage.OSRM_FALLBACK_URL,undefined);
  }
  assert.equal(isolatedStageBindings({...env,MISHWAR_STAGING_OSRM_BASE_URL:'https://stage-route.example.test/router'}).OSRM_BASE_URL,'https://stage-route.example.test/router');
});

test('stage status exposes only a routing configuration flag, not the endpoint',async t=>{
  const env=makeEnv(),key='r'.repeat(48);t.after(()=>env.db.close());
  const read=async settings=>throughStageGateway(new Request(stage+'/internal/services',{headers:{'x-mishwar-key':key}}),{...env,MISHWAR_STAGING_RIDER_KEY:key,...settings});
  for(const [settings,configured] of [[{OSRM_BASE_URL:'https://private.example.test'},false],[{MISHWAR_STAGING_OSRM_BASE_URL:'https://private.example.test'},true]]){
    const reply=await read(settings);
    assert.equal(reply.status,200);
    const value=await reply.text();
    assert.equal(JSON.parse(value).stagingRoadConfigured,configured);
    assert.doesNotMatch(value,/private[.]example/);
  }
});

test('the staging fare gateway reports unconfigured routes before writing rate limits or calling a provider',async t=>{
 const env=makeEnv(),key='r'.repeat(48);t.after(()=>env.db.close());
 const input={pickup:{name:'Test start',lat:24.7,lng:46.6},destination:{name:'Test end',lat:24.71,lng:46.61}};
 const read=k=>throughStageGateway(new Request(stage+'/internal/route-estimate',{method:'POST',
  headers:{'x-mishwar-key':k,'content-type':'application/json'},body:JSON.stringify(input)}),
  {...env,MISHWAR_STAGING_RIDER_KEY:key,OSRM_BASE_URL:'https://inherited.example.test'});
 assert.equal((await read('not-authorized')).status,403);
 const response=await read(key);
 assert.equal(response.status,503);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.equal((await response.json()).code,'STAGING_ROUTE_NOT_CONFIGURED');
 assert.equal(env.db.prepare('SELECT count(*) AS n FROM route_rate_limits').get().n,0);
 assert.equal(env.db.prepare('SELECT count(*) AS n FROM road_route_cache').get().n,0);
});
