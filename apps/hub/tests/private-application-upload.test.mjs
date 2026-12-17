import assert from 'node:assert/strict';
import test from 'node:test';
import {DOCUMENTS} from '../public/validation.js';
import {privateApplicationUpload,privateRenewalUpload} from '../public/private-application-upload.js';

const id='00000000-0000-4000-8000-000000000001';
const part=2*1024*1024;
const files=Object.fromEntries(DOCUMENTS.map(([kind],i)=>[kind,new File([new Uint8Array(i===0?part+1:8)],kind,{type:'image/png'})]));
const response=(status,data)=>Response.json(data,{status});
const personal={phone:'+966500000001'},vehicle={},consent=true;
const draft={personal,vehicle,consent};
const grant=()=>response(201,{code:'UPLOAD_RESERVED',id,chunkSize:part,expiresAt:2000,purpose:'application'});

test('lost part and final responses resume same page and only server confirmation returns a reference',async()=>{
 let reserves=0,finalizes=0;
 const calls=new Map(), progress=[];
 const client=privateApplicationUpload(files,{now:()=>1000,fetcher:async(path,req)=>{
   assert.equal(req.mode,'same-origin');
   const n=(calls.get(path)||0)+1;
   calls.set(path,n);
   if(path.endsWith('captain-upload-intent')){
     reserves++;
     assert.equal(JSON.parse(req.body).files.length,9);
     return grant();
   }
   if(path.endsWith('/application')){
     if(++finalizes===1)throw new Error('interruption after save');
     return response(200,{code:'APPLICATION_ALREADY_SAVED',id,status:'pending'});
   }
   assert.equal(req.method,'PUT');
   assert.ok(req.body.size<=part);
   if(path.endsWith('identity/1')){
     if(n===1)throw new Error('interruption after part stored');
     return response(409,{code:'UPLOAD_PART_ALREADY_STORED'});
   }
   const [kind,index]=path.split('/').slice(-2);
   return response(201,{code:'UPLOAD_PART_STORED',kind,index:Number(index)});
 }});
 assert.ok(client.matches(files));
 assert.ok(!client.matches({...files,identity:null}));
 await assert.rejects(client.submit(draft),{code:'UPLOAD_TRANSPORT'});
 await assert.rejects(client.submit(draft),{code:'UPLOAD_TRANSPORT'});
 assert.equal((await client.submit(draft,x=>progress.push(x))).status,'pending');
 assert.equal(reserves,1);
 assert.equal(finalizes,2);
 assert.equal([...calls].find(([k])=>k.endsWith('identity/0'))[1],1);
 assert.deepEqual(progress,[{sent:10,total:10}]);
});

test('existing chunks cannot mark the application as saved when final content verification fails',async()=>{
 const client=privateApplicationUpload(files,{now:()=>1000,fetcher:async(path,req)=>{
   if(path.endsWith('captain-upload-intent'))return grant();
   if(req.method==='PUT')return response(409,{code:'UPLOAD_PART_ALREADY_STORED'});
   return response(422,{code:'UPLOAD_CONTENT_MISMATCH'});
 }});
 await assert.rejects(client.submit(draft),{code:'UPLOAD_CONTENT_MISMATCH'});
});

test('renewing a five MiB file resumes the same reservation using three chunks and sends only the expiry',async()=>{
 let grants=0,finals=0;
 const sizes=[];
 const file=new File([new Uint8Array(5*1024*1024)],'synthetic.pdf',{type:'application/pdf'});
 const client=privateRenewalUpload('license',file,{now:()=>1000,fetcher:async(path,req)=>{
   if(path.endsWith('captain-upload-intent')){
     grants++;
     const body=JSON.parse(req.body);
     assert.equal(body.purpose,'renewal');
     assert.equal(body.files.length,1);
     assert.equal(body.files[0].kind,'license');
     return response(201,{code:'UPLOAD_RESERVED',id,chunkSize:part,expiresAt:2000,purpose:'renewal'});
   }
   if(path.endsWith('/renewal')){
     assert.deepEqual(JSON.parse(req.body),{expiresAt:'2099-01-01'});
     if(++finals===1)throw new Error('lost response');
     return response(200,{code:'RENEWAL_ALREADY_SAVED',id,kind:'license',status:'pending'});
   }
   const index=Number(path.split('/').at(-1));
   sizes.push(req.body.size);
   return response(201,{code:'UPLOAD_PART_STORED',kind:'license',index});
 }});
 await assert.rejects(client.submit({expiresAt:'2099-01-01'}),{code:'UPLOAD_TRANSPORT'});
 assert.deepEqual(await client.submit({expiresAt:'2099-01-01'}),{id,status:'pending'});
 assert.deepEqual(sizes,[part,part,1024*1024]);
 assert.equal(grants,1);
});

test('private renewal rejects unsupported document kinds without transport',()=>{
 assert.throws(()=>privateRenewalUpload('portrait',files.portrait,{fetcher:()=>assert.fail('unexpected request')}));
});
