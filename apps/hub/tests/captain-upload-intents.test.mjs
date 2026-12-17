import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {reserveCaptainUpload as reserve,readCaptainUpload as lookup} from '../worker/captain-upload-intents.js';

const session={role:'captain',phoneVerified:true,actor:'fixture-captain',token_hash:'a'.repeat(64)};
const document={kind:'license',type:'application/pdf',size:100,sha256:'b'.repeat(64)};
const start=1760000000000;
function database(t){
  const local=new DatabaseSync(':memory:');
  t.after(()=>local.close());
  for(const migration of ['0000_captain_applications','0014_document_renewals','0026_captain_upload_intents'])
    local.exec(readFileSync(new URL('../drizzle/'+migration+'.sql',import.meta.url),'utf8'));
  return {prepare:sql=>({bind:(...args)=>({
    run:async()=>({meta:{changes:local.prepare(sql).run(...args).changes}}),
    first:async()=>local.prepare(sql).get(...args),
  })})};
}

test('a verified session reserves only once even with simultaneous submissions',async t=>{
  const db=database(t);
  const results=await Promise.allSettled([reserve(db,session,'renewal',[document],start),
    reserve(db,{...session,token_hash:'c'.repeat(64)},'renewal',[document],start)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.code,'CAPTAIN_UPLOAD_RESERVATION_ACTIVE');
});
test('only the original verified owner and session can read an unexpired intent',async t=>{
  const db=database(t);
  const q=await reserve(db,session,'renewal',[document],start);
  assert.deepEqual((await lookup(db,session,q.id,start)).manifest,[document]);
  assert.equal(await lookup(db,{...session,actor:'other'},q.id,start),null);
  assert.equal(await lookup(db,{...session,token_hash:'c'.repeat(64)},q.id,start),null);
  assert.equal(await lookup(db,session,q.id,q.expiresAt),null);
  const fresh=await reserve(db,session,'renewal',[document],q.expiresAt);
  assert.notEqual(fresh.id,q.id);
});
test('unverified accounts and non-captains cannot reserve a place',async t=>{
  const db=database(t);
  for (const wrong of [{...session,role:'rider'},{...session,phoneVerified:false}]){
    await assert.rejects(reserve(db,wrong,'renewal',[document],start),{code:'CAPTAIN_VERIFIED_SESSION_REQUIRED'});
  }
  assert.ok((await reserve(db,session,'renewal',[document],start)).id);
});
