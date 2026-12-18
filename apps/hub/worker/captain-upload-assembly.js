import {readCaptainUpload} from './captain-upload-intents.js';
import {matchesCaptainUpload} from './captain-upload-manifest.js';

export const captainChunkSize=2*1024*1024;
export const captainPartKey=(id,kind,index)=>'uncommitted-captain-upload/v1/'+id+'/'+kind+'/'+index;
const fail=code=>Object.assign(new Error(code),{code});

async function readPart(bucket,key,target,offset,expected) {
  const item=await bucket.get(key);
  if(!item) throw fail('UPLOAD_PART_MISSING');
  if(item.size!==expected||!item.body) throw fail('UPLOAD_SIZE_MISMATCH');
  const reader=item.body.getReader();
  let length=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(!(value instanceof Uint8Array)||length+value.byteLength>expected){
        await reader.cancel();
        throw fail('UPLOAD_SIZE_MISMATCH');
      }
      target.set(value,offset+length);
      length+=value.byteLength;
    }
  }finally{reader.releaseLock();}
  if(length!==expected)throw fail('UPLOAD_SIZE_MISMATCH');
}

// Server-internal: this does not approve a submission or return a public storage URL.
// Consumers must recheck the live session and bind the reservation to an atomic
// application/renewal write. Assemble one document at a time (max 5 MiB in memory).
export async function assembleCaptainDocument({db,bucket,session,id,purpose,kind,now}) {
  const reservation=await readCaptainUpload(db,session,id,now);
  const file=reservation?.purpose===purpose&&reservation.manifest.find(item=>item.kind===kind);
  if(!file)throw fail('UPLOAD_UNAVAILABLE');
  const bytes=new Uint8Array(file.size);
  for(let offset=0,index=0;offset<file.size;offset+=captainChunkSize,index++){
    const count=Math.min(captainChunkSize,file.size-offset);
    await readPart(bucket,captainPartKey(reservation.id,file.kind,index),bytes,offset,count);
  }
  if(!await matchesCaptainUpload(file,bytes))throw fail('UPLOAD_CONTENT_MISMATCH');
  return {kind:file.kind,type:file.type,sha256:file.sha256,bytes};
}
