import {tokenHash} from '../worker/rider-auth.js';
import {handleCaptainUpload,captainUploadPath} from '../worker/captain-upload-route.js';
import {createHash} from 'node:crypto';
import {captainChunkSize,captainPartKey} from '../worker/captain-upload-assembly.js';
import {finalizeCaptainApplication} from '../worker/captain-application-finalize.js';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {DOCUMENTS} from '../public/validation.js';
import {reserveCaptainUpload} from '../worker/captain-upload-intents.js';
import {commitCaptainApplication,committedCaptainDocumentKey} from '../worker/captain-application-commit.js';

async function fixture(t,purpose='application',large=false){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  const path=new URL('../drizzle/',import.meta.url);
  for(const file of readdirSync(path).filter(x=>/^000[0-6]_.*\.sql$/.test(x)||x.startsWith('0014_')||x.startsWith('0026_')).sort())
    sql.exec(readFileSync(new URL(file,path),'utf8'));
  const db={prepare:statement=>({bind:(...args)=>({
    run:async()=>({meta:{changes:sql.prepare(statement).run(...args).changes}}),
    first:async()=>sql.prepare(statement).get(...args),
  })})};
  const token='1'.repeat(64);
  const phone='+966500000001',actor='test-captain',email='example@example.invalid',token_hash=await tokenHash(token);
  sql.prepare(`INSERT INTO public_accounts VALUES('captain',?,?,'Fixture Captain',?,'','',?,'fixture',?)`)
    .run(phone,actor,email,'2000-01-01T00:00:00.000Z','2000-01-01T00:00:00.000Z');
  sql.prepare(`INSERT INTO public_sessions VALUES(?,?,'captain','2099-01-01T00:00:00.000Z')`).run(token_hash,actor);
  const session={role:'captain',phoneVerified:true,actor,token_hash,phone};
  const contents=new Map();
  const files=DOCUMENTS.slice(0,purpose==='application'?9:1).map(([kind],i)=>{
    const bytes=new Uint8Array(large?(i<5?4:1.25)*1024*1024:10);
    bytes.set([137,80,78,71,13,10,26,10,i]);
    contents.set(kind,bytes);
    return {kind,size:bytes.length,type:'image/png',sha256:createHash('sha256').update(bytes).digest('hex')};
  });
  const now=Date.now();
  const {id,expiresAt}=await reserveCaptainUpload(db,session,purpose,files,now);
  const receipts=files.map(file=>({...file,key:committedCaptainDocumentKey(id,file.kind)}));
  const personal={name:'Fixture Captain',phone,email,birthDate:'1990-01-01',nationality:'fixture',identityType:'national',
    identityNumber:'1000000001',city:'Fixture',district:'Fixture',street:'Fixture'};
  const vehicle={make:'Fixture',model:'Fixture',color:'Fixture',plate:'ABC123',seats:'4',year:'2020',ownership:'owner'};
  for(const key of ['identityExpiry','licenseExpiry','registrationExpiry','insuranceExpiry'])vehicle[key]='2099-01-01';
  return {sql,args:{db,session,id,personal,vehicle,consent:true,receipts,clock:()=>now},now,expiresAt,contents,token};
}

test('concurrent commits create only one pending application, with its verified references',async t=>{
  const {sql,args}=await fixture(t);
  const results=await Promise.all([commitCaptainApplication(args),commitCaptainApplication(args)]);
  assert.deepEqual(results.map(x=>x.status).sort(),['created','unavailable']);
  const [row]=sql.prepare('SELECT * FROM captain_applications').all();
  assert.equal(row.id,args.id);
  assert.equal(row.status,'pending');
  assert.deepEqual(Object.values(JSON.parse(row.documents_json)).map(x=>x.key),args.receipts.map(x=>x.key));
});

test('missing or changed receipt, foreign session, invalid phone and expired reservation never insert',async t=>{
  const {sql,args,now,expiresAt}=await fixture(t);
  const bad=[{receipts:args.receipts.slice(1)},
    {receipts:args.receipts.map((r,i)=>i? r:{...r,sha256:'0'.repeat(64)})},
    {session:{...args.session,token_hash:'b'.repeat(64)}},
    {personal:{...args.personal,phone:'+966500000002'}},
    {clock:(()=>{let reads=0;return ()=>reads++===0?now:expiresAt})()}];
  for(const change of bad)assert.equal((await commitCaptainApplication({...args,...change})).status,'unavailable');
  assert.equal(sql.prepare('SELECT count(*) AS n FROM captain_applications').get().n,0);
});

test('the final write rechecks session revocation and verified phone',async t=>{
  const {sql,args,now}=await fixture(t);
  let reads=0;
  const revoked=await commitCaptainApplication({...args,clock:()=>{
    if(reads++===1)sql.prepare('DELETE FROM public_sessions WHERE token_hash=?').run(args.session.token_hash);
    return now;
  }});
  assert.equal(revoked.status,'unavailable');
  assert.equal(sql.prepare('SELECT count(*) AS n FROM captain_applications').get().n,0);
});

test('a renewal reservation cannot create an application',async t=>{
  const {sql,args}=await fixture(t,'renewal');
  assert.equal((await commitCaptainApplication(args)).status,'unavailable');
  assert.equal(sql.prepare('SELECT count(*) AS n FROM captain_applications').get().n,0);
});

function privateBucket(id,contents){
  const table=new Map();
  for(const [kind,bytes] of contents){
    for(let offset=0,i=0;offset<bytes.length;offset+=captainChunkSize,i++)
      table.set(captainPartKey(id,kind,i),{bytes:bytes.subarray(offset,offset+captainChunkSize)});
  }
  return {table,bucket:{
    async get(key){
      const item=table.get(key);
      return item&&{size:item.bytes.length,httpMetadata:item.httpMetadata,body:new Response(item.bytes).body};
    },
    async put(key,bytes,{onlyIf,httpMetadata}){
      assert.equal(onlyIf.get('if-none-match'),'*');
      assert.ok(bytes.length<=5*1024*1024);
      if(table.has(key))return null;
      table.set(key,{bytes,httpMetadata});
      return {size:bytes.length};
    },
  }};
}

test('a full 25 MiB across nine documents is assembled and committed to one pending application',async t=>{
  const {sql,args,contents}=await fixture(t,'application',true);
  const {bucket,table}=privateBucket(args.id,contents);
  assert.equal([...contents.values()].reduce((sum,bytes)=>sum+bytes.length,0),25*1024*1024);
  assert.equal((await finalizeCaptainApplication({...args,bucket,receipts:[]})).status,'created');
  const row=sql.prepare('SELECT documents_json FROM captain_applications').get();
  for(const [kind,doc] of Object.entries(JSON.parse(row.documents_json))){
    assert.equal(doc.size,contents.get(kind).length);
    assert.deepEqual(table.get(doc.key).bytes,contents.get(kind));
  }
});

test('interruption before the database write is recoverable without overwriting the first stored file',async t=>{
  const {sql,args,contents}=await fixture(t);
  const {bucket,table}=privateBucket(args.id,contents);
  const firstKey=committedCaptainDocumentKey(args.id,'identity');
  const put=bucket.put;
  bucket.put=async(...params)=>{
    if(params[0]===committedCaptainDocumentKey(args.id,'license'))throw new Error('fixture interrupted');
    return put(...params);
  };
  await assert.rejects(finalizeCaptainApplication({...args,bucket}),/fixture interrupted/);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM captain_applications').get().n,0);
  const original=table.get(firstKey);
  bucket.put=put;
  assert.equal((await finalizeCaptainApplication({...args,bucket})).status,'created');
  assert.equal(table.get(firstKey),original);
});

test('an existing final object with different bytes is never overwritten or attached',async t=>{
  const {sql,args,contents}=await fixture(t);
  const {bucket,table}=privateBucket(args.id,contents);
  const key=committedCaptainDocumentKey(args.id,'identity');
  const old={bytes:new Uint8Array(10),httpMetadata:{contentType:'image/png'}};
  table.set(key,old);
  assert.equal((await finalizeCaptainApplication({...args,bucket})).status,'unavailable');
  assert.equal(table.get(key),old);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM captain_applications').get().n,0);
});

test('private application endpoint saves once and recovers the result without reopening storage',async t=>{
  const {sql,args,contents,token}=await fixture(t);
  const {bucket}=privateBucket(args.id,contents);
  const host='https://mishwar-api.abduuallah3.workers.dev';
  const origin='https://mishwar-captain.vercel.app';
  const url=host+captainUploadPath+'/'+args.id+'/application';
  const data={personal:args.personal,vehicle:args.vehicle,consent:true};
  const request=(body=data,options={})=>new Request(url,{method:'POST',headers:{
    Origin:options.origin??origin,'Content-Type':'application/json',
    Cookie:'__Host-mishwar_captain='+(options.token??token),
  },body:JSON.stringify(body)});
  const env={DB:args.db,BUCKET:bucket,MISHWAR_CAPTAIN_PRIVATE_UPLOAD:'1'};
  assert.equal((await handleCaptainUpload(request(),{...env,MISHWAR_CAPTAIN_PRIVATE_UPLOAD:'0'})).status,404);
  assert.equal((await handleCaptainUpload(request(data,{origin:'https://fixture.invalid'}),env)).status,403);
  assert.equal((await handleCaptainUpload(request({...data,receipts:args.receipts}),env)).status,400);
  assert.equal((await handleCaptainUpload(request({...data,personal:{name:'x'.repeat(8193)}}),env)).status,413);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM captain_applications').get().n,0);
  const first=await handleCaptainUpload(request(),env);
  assert.equal(first.status,201);
  assert.equal((await first.json()).id,args.id);
  const failStorage={get:()=>{throw new Error('unexpected storage access')},put:()=>{throw new Error('unexpected storage access')}};
  const retry=await handleCaptainUpload(request(),{...env,BUCKET:failStorage});
  assert.equal(retry.status,200);
  assert.equal((await retry.json()).id,args.id);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM operation_events WHERE action='captain_registered'").get().n,1);
  const rotated='2'.repeat(64);
  sql.prepare("INSERT INTO public_sessions VALUES(?,?,'captain','2099-01-01T00:00:00.000Z')")
    .run(await tokenHash(rotated),args.session.actor);
  assert.equal((await handleCaptainUpload(request(data,{token:rotated}),env)).status,409);
});

async function renewalFixture(t){
  const {sql,args,contents,token}=await fixture(t,'renewal');
  const {bucket,table}=privateBucket(args.id,contents);
  const appId='fixture-id';
  sql.prepare("INSERT INTO captain_applications(id,user_id,phone,email,personal_json,vehicle_json,documents_json,status,submitted_at) VALUES(?,?,?,'a@fixture.invalid','{}','{}','{}','pending','2026-01-01')")
    .run(appId,args.session.actor,args.session.phone);
  const env={DB:args.db,BUCKET:bucket,MISHWAR_CAPTAIN_PRIVATE_UPLOAD:'1'};
  const submit=(input={expiresAt:'2099-12-31'})=>handleCaptainUpload(new Request(
    'https://mishwar-api.abduuallah3.workers.dev'+captainUploadPath+'/'+args.id+'/renewal',{method:'POST',headers:{
      Origin:'https://mishwar-captain.vercel.app','Content-Type':'application/json',
      Cookie:'__Host-mishwar_captain='+token,
    },body:JSON.stringify(input)}),env);
  return {sql,args,table,appId,submit};
}
test('renewal requires an active captain, records one pending request and returns it on retry',async t=>{
  const {sql,args,table,appId,submit}=await renewalFixture(t);
  assert.equal((await submit()).status,409);
  assert.equal(table.size,1);
  sql.exec("UPDATE captain_applications SET status='active'");
  assert.equal((await submit({expiresAt:'2000-01-01'})).status,400);
  const one=await submit();
  assert.equal(one.status,201);
  assert.equal((await one.json()).kind,'identity');
  const retry=await submit();
  assert.equal(retry.status,200);
  assert.equal((await retry.json()).id,args.id);
  const row=sql.prepare('SELECT * FROM document_renewals').get();
  assert.equal(row.object_key,'renewals/'+appId+'/'+args.id);
  assert.equal(row.status,'pending');
  assert.equal(sql.prepare('SELECT documents_json FROM captain_applications').get().documents_json,'{}');
});
test('a pending renewal of the same document prevents a second upload or record',async t=>{
  const {sql,table,appId,submit}=await renewalFixture(t);
  sql.exec("UPDATE captain_applications SET status='active'");
  sql.prepare("INSERT INTO document_renewals(id,captain_id,kind,expires_at,object_key,mime_type,size_bytes,created_at) VALUES('prior',?,'identity','2099-01-01','private-fixture','image/png',10,'2026-01-01')")
    .run(appId);
  assert.equal((await submit()).status,409);
  assert.equal(table.size,1);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM document_renewals').get().n,1);
});
