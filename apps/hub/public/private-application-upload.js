import {DOCUMENTS,fileError} from './validation.js';

const endpoint='/api/captain-upload-intent';
const chunkSize=2*1024*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const date=()=>Date.now();
const texts={
  CAPTAIN_SESSION_REQUIRED:'انتهت جلسة الكابتن. سجّل الدخول ثم أعد المحاولة.',
  CAPTAIN_UPLOAD_RESERVATION_ACTIVE:'هناك رفع قائم. أكمله من الصفحة نفسها أو أعد المحاولة بعد انتهاء صلاحيته.',
  UPLOAD_CONTENT_MISMATCH:'لم تتطابق إحدى الدفعات مع مستندك. لا يوجد طلب محفوظ من هذه المحاولة.',
  UPLOAD_PART_MISSING:'لم تصل كل الدفعات. اضغط إرسال مرة أخرى لإعادة التحقق.',
  RENEWAL_INVALID_DATE:'حدد تاريخ انتهاء صحيحًا للمستند.',
  RENEWAL_NOT_SAVED:'تعذر حفظ التجديد. تحقق من حالة الحساب أو وجود طلب معلق لنفس المستند.',
  UPLOAD_TRANSPORT:'انقطع الاتصال أثناء الإرسال. أبقِ الصفحة مفتوحة واضغط إرسال للمحاولة مجددًا.',
};

const renewalKinds=new Set(['identity','license','registration','insurance']);

export function privateApplicationUpload(files,options){
  return privateUpload('application',DOCUMENTS.map(([kind])=>[kind,files[kind]]),options);
}

export function privateRenewalUpload(kind,file,options){
  if(!renewalKinds.has(kind))throw Error('اختر نوع المستند الصحيح.');
  return privateUpload('renewal',[[kind,file]],options);
}

function privateUpload(purpose,originals,{fetcher=fetch,now=date}={}){
  const renewal=purpose==='renewal';
  let grant,manifest,active=false;
  const sent=new Set();
  const matches=next=>originals.every(([kind,file])=>next[kind]===file);
  const problem=code=>Object.assign(new Error(texts[code]||'لم يُحفظ الطلب. تحقق من البيانات وأعد المحاولة.'),{code});

  async function call(path,method,body,isBinary=false){
    let result,payload;
    try{
      result=await fetcher(path,{method,body:isBinary?body:JSON.stringify(body),credentials:'same-origin',
        mode:'same-origin',redirect:'error',cache:'no-store',
        headers:{'Content-Type':isBinary?'application/octet-stream':'application/json'},
        ...(typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(25000)}:{})});
      payload=await result.json();
    }catch{throw problem('UPLOAD_TRANSPORT');}
    return [result.status,payload];
  }

  async function submit({personal,vehicle,consent,expiresAt},progress=()=>{}){
    if(active)throw problem('UPLOAD_ACTIVE');
    active=true;
    try{
      if(!manifest){
        let total=0;
        const declarations=[];
        for(const [i,[kind,file]] of originals.entries()){
          if(fileError(file,!renewal&&i>=4)||typeof file?.arrayBuffer!=='function')throw problem('UPLOAD_INVALID');
          total+=file.size;
          if(total>25*1024*1024)throw problem('UPLOAD_INVALID');
          const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
          const sha256=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
          declarations.push({kind,type:file.type,size:file.size,sha256});
        }
        manifest=declarations;
      }
      if(grant&&grant.expiresAt<=now()){grant=undefined;sent.clear();}
      if(!grant){
        const [status,data]=await call(endpoint,'POST',{purpose,files:manifest});
        if(status!==201||data?.code!=='UPLOAD_RESERVED'||!uuid.test(data.id)||data.purpose!==purpose||
           data.chunkSize!==chunkSize||!Number.isFinite(data.expiresAt)||data.expiresAt<=now())throw problem(data?.code);
        grant=data;
      }
      const total=manifest.reduce((count,file)=>count+Math.ceil(file.size/chunkSize),0);
      progress({sent:sent.size,total});
      for(const [kind,file] of originals){
        for(let offset=0,index=0;offset<file.size;offset+=chunkSize,index++){
          const key=kind+'/'+index;
          if(sent.has(key))continue;
          const [status,data]=await call(endpoint+'/'+grant.id+'/'+key,'PUT',file.slice(offset,offset+chunkSize),true);
          if(!((status===201&&data?.code==='UPLOAD_PART_STORED'&&data.kind===kind&&data.index===index)||
               (status===409&&data?.code==='UPLOAD_PART_ALREADY_STORED')))throw problem(data?.code);
          // Acknowledgement is not content verification. Only the final response may confirm a saved application.
          sent.add(key);
          progress({sent:sent.size,total});
        }
      }
      const [status,data]=await call(endpoint+'/'+grant.id+'/'+purpose,'POST',renewal?{expiresAt}:{personal,vehicle,consent});
      if(status===409&&data?.code==='UPLOAD_PART_MISSING')sent.clear();
      if(renewal){
        if(!((status===201&&data?.code==='RENEWAL_SAVED')||
             (status===200&&data?.code==='RENEWAL_ALREADY_SAVED'))||data.id!==grant.id||
           data.kind!==originals[0][0]||!['pending','approved','rejected'].includes(data.status))
          throw problem(data?.code);
        return {id:data.id,status:data.status};
      }
      if(!((status===201&&data?.code==='APPLICATION_SAVED')||
           (status===200&&data?.code==='APPLICATION_ALREADY_SAVED'))||data.id!==grant.id||
         !['pending','active','rejected'].includes(data.status))throw problem(data?.code);
      return {id:data.id,reference:'KM-'+data.id.slice(0,8).toUpperCase(),status:data.status,submittedAt:data.submittedAt};
    }finally{active=false;}
  }
  return {matches,submit};
}
