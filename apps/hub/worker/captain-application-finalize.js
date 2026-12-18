import {readCaptainUpload} from './captain-upload-intents.js';
import {assembleCaptainDocument} from './captain-upload-assembly.js';
import {commitCaptainApplication,committedCaptainDocumentKey,validateCaptainApplicationInput} from './captain-application-commit.js';
import {phoneNumber} from '../public/validation.js';

async function matchesStored(bucket,key,snapshot){
  const item=await bucket.get(key);
  if(!item||item.size!==snapshot.bytes.byteLength||item.httpMetadata?.contentType!==snapshot.type||!item.body)return false;
  const reader=item.body.getReader();
  let offset=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)return offset===snapshot.bytes.byteLength;
      if(!(value instanceof Uint8Array)||offset+value.length>snapshot.bytes.length){
        await reader.cancel();
        return false;
      }
      for(let i=0;i<value.length;i++){
        if(value[i]!==snapshot.bytes[offset+i]){
          await reader.cancel();
          return false;
        }
      }
      offset+=value.length;
    }
  }finally{reader.releaseLock();}
}

export async function storeVerifiedCaptainDocument(bucket,key,snapshot){
  const stored=await bucket.put(key,snapshot.bytes,{
    onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:snapshot.type},
  });
  return !!stored||await matchesStored(bucket,key,snapshot);
}

/** Internal only. A failed attempt leaves unreferenced objects private; never deletes or overwrites them. */
export async function finalizeCaptainApplication({db,bucket,session,id,personal,vehicle,consent,clock=Date.now}){
  const invalid=validateCaptainApplicationInput(personal,vehicle,consent);
  if(invalid)return invalid;
  if(phoneNumber(personal.phone)!==session?.phone)return {status:'unavailable'};
  const reservation=await readCaptainUpload(db,session,id,clock());
  if(reservation?.purpose!=='application')return {status:'unavailable'};

  const receipts=[];
  for(const file of reservation.manifest){
    const snapshot=await assembleCaptainDocument({db,bucket,session,id,purpose:'application',kind:file.kind,now:clock()});
    const key=committedCaptainDocumentKey(id,file.kind);
    if(!await storeVerifiedCaptainDocument(bucket,key,snapshot))return {status:'unavailable'};
    receipts.push({key,kind:snapshot.kind,type:snapshot.type,size:snapshot.bytes.byteLength,sha256:snapshot.sha256});
  }
  return commitCaptainApplication({db,session,id,personal,vehicle,consent,receipts,clock});
}
