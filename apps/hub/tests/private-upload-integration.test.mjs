import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import test from 'node:test';
import {makeEnv} from './fixtures.mjs';
import {tokenHash} from '../worker/rider-auth.js';
import {transitionMaintenance} from '../worker/maintenance.js';
import {proxyCaptainProduction} from '../api/production-gateway.js';
import worker from '../worker/index.js';
import {DOCUMENTS} from '../public/validation.js';
import {privateApplicationUpload,privateRenewalUpload} from '../public/private-application-upload.js';

const host='mishwar-captain.vercel.app',origin='https://'+host;
const environment={HUB_URL:'https://mishwar-api.abduuallah3.workers.dev',VERCEL:'1',VERCEL_ENV:'production',MISHWAR_WORKER_ACCESS:'required',
  MISHWAR_CAPTAIN_PRIVATE_UPLOAD:'1',MISHWAR_WORKER_ACCESS_CLIENT_ID:'synthetic_fixture_client.access',
  MISHWAR_WORKER_ACCESS_CLIENT_SECRET:'synthetic_fixture_secret_000000'};
const makeFile=(size)=>{const bytes=new Uint8Array(size);bytes.set([137,80,78,71,13,10,26,10]);return new File([bytes],'synthetic.png',{type:'image/png'});};

async function scenario(t,role){
  const env=makeEnv();
  t.after(()=>env.db.close());
  const {db,objects}=env;
  env.MISHWAR_CAPTAIN_PRIVATE_UPLOAD='1';
  env.BUCKET={
    put:async(key,bytes,{onlyIf,httpMetadata})=>{
      assert.equal(onlyIf.get('if-none-match'),'*');
      if(objects.has(key))return null;
      objects.set(key,{bytes:new Uint8Array(bytes),httpMetadata});return {size:bytes.length};
    },
    get:async key=>{
      const item=objects.get(key);
      return item&&{size:item.bytes.length,httpMetadata:item.httpMetadata,body:new Response(item.bytes).body};
    },
  };
  const token='1'.repeat(64),actor='integration-captain',phone='+966500000001',email='integration@example.invalid';
  db.prepare("INSERT INTO public_accounts VALUES('captain',?,?,?,?,'','','2020-01-01','fixture','2020-01-01')")
    .run(phone,actor,'Integration Captain',email);
  db.prepare("INSERT INTO public_sessions VALUES(?,?,'captain','2099-01-01T00:00:00.000Z')").run(await tokenHash(token),actor);
  if(role==='renewal')db.prepare("INSERT INTO captain_applications(id,user_id,phone,email,personal_json,vehicle_json,documents_json,status,submitted_at) VALUES('existing-application',?,?,?,'{}','{}','{}','active','2025-01-01')")
    .run(actor,phone,email);
  let drop=true,parts=0;
  const fetcher=async(path,opt)=>{
    const payload=typeof opt.body==='string'?Buffer.from(opt.body):Buffer.from(await opt.body.arrayBuffer());
    const req=Object.assign(Readable.from([payload]),{method:opt.method,url:path,headers:{
      host,origin,cookie:'__Host-mishwar_captain='+token,...Object.fromEntries(new Headers(opt.headers)),
    }});
    return proxyCaptainProduction(req,{env:environment,fetcher:async(url,options)=>{
      assert.equal(options.headers.get('cf-access-client-id'),environment.MISHWAR_WORKER_ACCESS_CLIENT_ID);
      if(options.method==='PUT')parts++;
      const result=await worker.fetch(new Request(url,{method:options.method,headers:options.headers,body:options.body}),env);
      if(drop&&path.endsWith('/'+role)&&result.status===201){drop=false;throw Error('lost final response')}
      return result;
    }});
  };
  return {db,env,fetcher,parts:()=>parts,personal:{name:'Integration Captain',phone,email,birthDate:'1990-01-01',nationality:'fixture',
    identityType:'national',identityNumber:'1000000001',city:'Fixture',district:'Fixture',street:'Fixture'},
    vehicle:{make:'Fixture',model:'Fixture',color:'Fixture',plate:'ABC123',seats:'4',year:'2020',ownership:'owner',
      ...Object.fromEntries(['identityExpiry','licenseExpiry','registrationExpiry','insuranceExpiry'].map(key=>[key,'2099-01-01']))}};
}

test('full 25 MiB registration uses client, protected gateway and Worker with durable maintenance fences',async t=>{
  const {fetcher,db,parts,personal,vehicle}=await scenario(t,'application');
  const files=Object.fromEntries(DOCUMENTS.map(([kind],i)=>[kind,makeFile((i<5?4:1.25)*1024*1024)]));
  const job=privateApplicationUpload(files,{fetcher});
  await assert.rejects(job.submit({personal,vehicle,consent:true}));
  const saved=await job.submit({personal,vehicle,consent:true});
  assert.equal(saved.status,'pending');
  assert.equal(parts(),14);
  assert.equal(db.prepare('SELECT id FROM captain_applications').get().id,saved.id);
  assert.equal(db.prepare("SELECT count(*) AS n FROM maintenance_effects WHERE kind='r2.put' AND state='settled'").get().n,23);
  assert.equal(db.prepare('SELECT count(*) AS n FROM maintenance_leases').get().n,0);
});

test('full 5 MiB renewal recovers the result and maintenance denies new calls without writes',async t=>{
  const {fetcher,env,db,parts}=await scenario(t,'renewal');
  const job=privateRenewalUpload('license',makeFile(5*1024*1024),{fetcher});
  const input={expiresAt:'2099-01-01'};
  await assert.rejects(job.submit(input));
  const saved=await job.submit(input);
  assert.equal(saved.status,'pending');
  assert.equal(parts(),3);
  await transitionMaintenance(env.DB,{expectedMode:'open',expectedEpoch:1,targetMode:'draining'});
  await transitionMaintenance(env.DB,{expectedMode:'draining',expectedEpoch:1,targetMode:'frozen'});
  await assert.rejects(job.submit(input));
  assert.equal(parts(),3);
  assert.deepEqual({...db.prepare('SELECT id,status FROM document_renewals').get()},{id:saved.id,status:'pending'});
  assert.equal(db.prepare('SELECT count(*) AS n FROM maintenance_effects').get().n,4);
});

test('captain may renew another document immediately after a saved renewal',async t=>{
  const {fetcher,db}=await scenario(t,'renewal');
  const input={expiresAt:'2099-01-01'};
  const first=privateRenewalUpload('license',makeFile(256),{fetcher});
  await assert.rejects(first.submit(input));
  assert.equal(db.prepare('SELECT count(*) AS n FROM document_renewals').get().n,1);
  const next=privateRenewalUpload('insurance',makeFile(256),{fetcher});
  const second=await next.submit(input);
  const recovered=await first.submit(input);
  assert.notEqual(second.id,recovered.id);
  assert.equal(recovered.status,'pending');
  assert.deepEqual(db.prepare('SELECT kind FROM document_renewals ORDER BY kind').all().map(r=>r.kind),['insurance','license']);
});
