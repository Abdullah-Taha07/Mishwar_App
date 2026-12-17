import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {handleCaptainUpload as route,captainUploadPath as path} from '../worker/captain-upload-route.js';
import {createHash} from 'node:crypto';
import {assembleCaptainDocument as assemble} from '../worker/captain-upload-assembly.js';
import {tokenHash} from '../worker/rider-auth.js';

const origin='https://mishwar-captain.vercel.app';
const worker='https://mishwar-api.abduuallah3.workers.dev';
const token='1'.repeat(64),other='2'.repeat(64);
const size=2*1024*1024;
const document=new Uint8Array(size+10);
document.set(new TextEncoder().encode('%PDF-1.4'));
const file={kind:'license',type:'application/pdf',size:document.length,
 sha256:createHash('sha256').update(document).digest('hex')};
const now='2090-01-01T00:00:00Z';

async function setup(t){
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 for(const migration of ['0000_captain_applications','0014_document_renewals','0026_captain_upload_intents'])
    sql.exec(readFileSync(new URL('../drizzle/'+migration+'.sql',import.meta.url),'utf8'));
 sql.exec('CREATE TABLE public_accounts(role,phone,actor,name,email,phone_verified_at,verification_method); CREATE TABLE public_sessions(token_hash,role,actor,expires_at);');
 for(const [credential,actor] of [[token,'synthetic-first'],[other,'synthetic-other']]){
   sql.prepare('INSERT INTO public_accounts VALUES(?,?,?,?,?,?,?)').run('captain','',actor,'','',now,'fixture');
   sql.prepare('INSERT INTO public_sessions VALUES(?,?,?,?)').run(await tokenHash(credential),'captain',actor,now);
 }
 const db={prepare:statement=>({bind:(...args)=>({
   run:async()=>({meta:{changes:sql.prepare(statement).run(...args).changes}}),
   first:async()=>sql.prepare(statement).get(...args),
 })})};
 const objects=new Map();
 const bucket={get:async key=>{
   const bytes=objects.get(key);
   if(!bytes)return null;
   return {size:bytes.length,body:new Response(bytes).body};
 },put:async(key,bytes,{onlyIf})=>{
   assert.equal(onlyIf.get('if-none-match'),'*');
   if(objects.has(key))return null;
   objects.set(key,bytes);
   return {size:bytes.length};
 }};
 const env={DB:db,BUCKET:bucket,MISHWAR_CAPTAIN_PRIVATE_UPLOAD:'1'};
 const request=(url,method,body,type,options={})=>new Request(worker+url,{method,body,headers:{
   'Content-Type':type,Origin:options.origin??origin,Cookie:'__Host-mishwar_captain='+(options.token??token)
 }});
 const reserve=(opts)=>request(path,'POST',JSON.stringify({purpose:'renewal',files:[file]}),'application/json',opts);
 const upload=(id,index,bytes,opts)=>request(path+'/'+id+'/license/'+index,'PUT',bytes,'application/octet-stream',opts);
 return {env,objects,reserve,upload,
   session:{role:'captain',actor:'synthetic-first',phoneVerified:true,token_hash:await tokenHash(token)}};
}

test('authenticated transport splits a document across two private, non-overwritable bounded objects',async t=>{
 const {env,objects,reserve,upload}=await setup(t);
 const res=await route(reserve(),env);
 assert.equal(res.status,201);
 const {id,chunkSize}=await res.json();
 assert.equal(chunkSize,size);
 assert.equal((await route(upload(id,0,new Uint8Array(size)),env)).status,201);
 assert.equal((await route(upload(id,1,new Uint8Array(10)),env)).status,201);
 assert.equal((await route(upload(id,1,new Uint8Array(10).fill(7)),env)).status,409);
 assert.deepEqual([...objects.values()].map(b=>b.length),[size,10]);
 assert.equal([...objects.values()][1][0],0);
});
test('wrong session, oversized parts, cross-site requests and disabled mode do not create storage objects',async t=>{
 const {env,objects,reserve,upload}=await setup(t);
 assert.equal((await route(reserve(),{...env,MISHWAR_CAPTAIN_PRIVATE_UPLOAD:undefined})).status,404);
 assert.equal((await route(reserve({origin:'https://test.invalid'}),env)).status,403);
 const {id}=await (await route(reserve(),env)).json();
 assert.equal((await route(upload(id,1,new Uint8Array(10),{token:other}),env)).status,404);
 assert.equal((await route(upload(id,1,new Uint8Array(11)),env)).status,413);
 assert.equal(objects.size,0);
});

test('assembly reads only the original owner parts and verifies complete bytes before downstream use',async t=>{
 const {env,objects,reserve,upload,session}=await setup(t);
 const {id}=await(await route(reserve(),env)).json();
 const args={db:env.DB,bucket:env.BUCKET,session,id,purpose:'renewal',kind:'license'};
 await assert.rejects(assemble(args),{code:'UPLOAD_PART_MISSING'});
 assert.equal((await route(upload(id,0,document.subarray(0,size)),env)).status,201);
 assert.equal((await route(upload(id,1,document.subarray(size)),env)).status,201);
 const snapshot=await assemble(args);
 assert.deepEqual(snapshot.bytes,document);
 assert.equal(snapshot.type,'application/pdf');
 await assert.rejects(assemble({...args,purpose:'application'}),{code:'UPLOAD_UNAVAILABLE'});
 await assert.rejects(assemble({...args,session:{...session,actor:'synthetic-other'}}),{code:'UPLOAD_UNAVAILABLE'});
 [...objects.values()][1][9]=1;
 await assert.rejects(assemble(args),{code:'UPLOAD_CONTENT_MISMATCH'});
});
