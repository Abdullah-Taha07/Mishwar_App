import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {makeEnv} from '../../hub/tests/fixtures.mjs';
import {freeAuth} from '../../hub/worker/free-auth.js';
import {handleRiderAuth} from '../../hub/worker/rider-auth.js';

test('name-only Rider write uses signed-in owner, origin and stale-name checks without changing other fields',async t=>{
 const env=makeEnv();t.after(()=>env.db.close());
 const secret='local-profile-fixture-service-key';env.RIDER_SERVICE_KEY=secret;
 const ridOrigin='https://rider.local.test';
 const riderEnv={HUB_URL:'https://hub.local.test',HUB_SERVICE_KEY:secret};
 const nativeFetch=globalThis.fetch;
 let forwarded=0;
 globalThis.fetch=async (url,options)=>{
  assert.equal(String(url),'https://hub.local.test/internal/rider-auth');
  forwarded++;
  return handleRiderAuth(new Request(url,options),env);
 };
 t.after(()=>{globalThis.fetch=nativeFetch});
 async function account(name,phone,email,n){
  const response=await freeAuth(env,'rider',{action:'register',name,phone,email,password:'Fixture-password',clientIp:'192.0.2.'+n});
  assert.equal(response.status,201);
  const token=(await response.json()).sessionToken;
  return {token};
 }
 const a=await account('اسم تجريبي أول','0501234567','first@fixture.test',40);
 const b=await account('اسم تجريبي ثان','0509876543','second@fixture.test',41);
 async function call(path,{token=a.token,method='POST',body={},origin=ridOrigin}={}){
  const headers=new Headers({origin,'content-type':'application/json'});
  if(token)headers.set('cookie','__Host-mishwar_sid='+token);
  return worker.fetch(new Request(ridOrigin+'/api/auth/'+path,{method,headers,...(method==='GET'?{}:{body:JSON.stringify(body)})}),riderEnv,{});
 }
 const snapshot=async token=>(await (await call('session',{method:'GET',token})).json());
 assert.equal((await snapshot(a.token)).phoneVerified,false);
 assert.equal((await call('profile-name',{body:{name:'اسم جديد'}})).status,401);
 env.db.prepare('UPDATE public_accounts SET phone_verified_at=?').run(new Date().toISOString());
 const before=await snapshot(a.token), other=await snapshot(b.token);
 const intended={expectedAccountKey:before.accountKey,previousName:before.profile.name,name:'اسم تجريبي جديد'};
 const initial=forwarded;
 assert.equal((await call('profile-name',{method:'GET'})).status,405);
 assert.equal((await call('profile-name',{origin:'https://other.local.test',body:intended})).status,403);
 assert.equal(forwarded,initial,'gateway blocks unsafe method and unrelated origin before forwarding');
 assert.equal((await call('profile-name',{token:'',body:intended})).status,401);
 assert.equal((await call('profile-name',{token:b.token,body:intended})).status,409);
 assert.equal((await call('profile-name',{body:{...intended,previousName:'اسم قديم غير مطابق'}})).status,409);
 for(const malformed of ['اب','رقم 0501234567','ا'.repeat(101)]){
  assert.equal((await call('profile-name',{body:{...intended,name:malformed}})).status,400);
 }
 assert.deepEqual((await snapshot(a.token)).profile,before.profile);
 const response=await call('profile-name',{body:{...intended,email:'diff@fixture.test',phone:'+966511111111'}});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,accountKey:before.accountKey,name:intended.name});
 assert.deepEqual((await snapshot(a.token)).profile,{...before.profile,name:intended.name});
 assert.deepEqual((await snapshot(b.token)).profile,other.profile);
 assert.deepEqual({...env.db.prepare('SELECT name,email,phone FROM public_accounts WHERE email=?').get(before.profile.email)},{...before.profile,name:intended.name});
 assert.equal((await call('profile-name',{body:{...intended,name:'اسم تجريبي مختلف'}})).status,409,'old draft cannot overwrite a subsequent name');
});
