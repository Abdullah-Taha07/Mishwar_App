import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {captainUploadManifest as manifest,matchesCaptainUpload as matches} from '../worker/captain-upload-manifest.js';
import {DOCUMENTS} from '../public/validation.js';

const MiB=1024*1024;
const digest='b'.repeat(64);
const files=()=>DOCUMENTS.map(([kind],i)=>({kind,sha256:digest,type:'image/jpeg',size:i<4?5*MiB:MiB}));

test('all nine documents retain the existing exact per-file and aggregate limits',()=>{
  const candidate=files();
  assert.equal(manifest(candidate,'application').length,9);
  assert.throws(()=>manifest(candidate.map((f,i)=>i===8?{...f,size:f.size+1}:f),'application'),/INVALID/);
  assert.throws(()=>manifest(candidate.map((f,i)=>i===0?{...f,size:5*MiB+1}:f),'application'),/INVALID/);
});

test('upload declaration rejects duplicates, missing slots, names, disallowed MIME and invalid renewal kinds',()=>{
  const candidate=files();
  assert.throws(()=>manifest([...candidate.slice(0,-1),candidate[0]],'application'));
  assert.throws(()=>manifest(candidate.slice(1),'application'));
  assert.throws(()=>manifest(candidate.map((f,i)=>i===0?{...f,filename:'x'}:f),'application'));
  assert.throws(()=>manifest(candidate.map((f,i)=>i===4?{...f,type:'application/pdf'}:f),'application'));
  assert.throws(()=>manifest([candidate[4]],'renewal'));
  assert.equal(manifest([candidate[0]],'renewal')[0].kind,'identity');
});

test('finalization matches both actual file signature and bytes rather than metadata alone',async()=>{
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const bytes=new TextEncoder().encode('%PDF-fake fixture');
  const f=manifest([{kind:'identity',type:'application/pdf',size:bytes.length,sha256:sha(bytes)}],'renewal')[0];
  assert.equal(await matches(f,bytes),true);
  const changed=bytes.slice(); changed[changed.length-1]=0;
  assert.equal(await matches(f,changed),false);
  assert.equal(await matches(f,bytes.subarray(0,8)),false);
  assert.equal(await matches({...f,type:'image/png'},bytes),false);
});
