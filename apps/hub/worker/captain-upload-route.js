import {finalizeCaptainRenewal,readSavedCaptainRenewal} from './captain-renewal-finalize.js';
import {finalizeCaptainApplication} from './captain-application-finalize.js';
import {logEvent} from './operations.js';
import {publicSession} from './free-auth.js';
import {sameEnvironmentCaptainOrigin} from './request-policy.js';
import {readCaptainUpload,reserveCaptainUpload} from './captain-upload-intents.js';

export const captainUploadPath='/api/captain-upload-intent';
import {captainChunkSize as chunkSize,captainPartKey} from './captain-upload-assembly.js';
const reply=(status,code,details={})=>Response.json({code,...details},{status,headers:{'Cache-Control':'no-store'}});
const fail=(code)=>Object.assign(new Error(code),{code});

async function limitedBody(request,max) {
  const declared=request.headers.get('content-length');
  if (declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>max)) throw fail('UPLOAD_TOO_LARGE');
  if(!request.body) throw fail('UPLOAD_INVALID');
  const reader=request.body.getReader(), chunks=[];
  let length=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>max){await reader.cancel();throw fail('UPLOAD_TOO_LARGE');}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const body=new Uint8Array(length);
  let offset=0;
  for(const piece of chunks){body.set(piece,offset);offset+=piece.byteLength;}
  return body;
}

async function readJson(request,limit){
  const raw=await limitedBody(request,limit);
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}
  catch{throw fail('UPLOAD_INVALID');}
}

async function priorApplication(db,id,session){
  const now=Date.now();
  return db.prepare(`
    SELECT app.id,app.status,app.submitted_at AS submittedAt
    FROM captain_applications app JOIN captain_upload_intents i ON i.id=app.id AND i.actor=app.user_id
    JOIN public_sessions s ON s.actor=i.actor AND s.token_hash=i.session_hash AND s.role='captain'
    JOIN public_accounts a ON a.actor=i.actor AND a.role=s.role
    WHERE i.id=? AND i.actor=? AND i.session_hash=? AND i.purpose='application' AND i.expires_ms>?
      AND s.expires_at>? AND a.phone_verified_at IS NOT NULL AND a.phone=app.phone
  `).bind(id,session.actor,session.token_hash,now,new Date(now).toISOString()).first();
}

async function finalizeRequest(request,env,session,id){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reply(415,'UPLOAD_MEDIA_TYPE');
  const form=await readJson(request,8192);
  const fields=['personal','vehicle','consent'];
  if(!form||Object.keys(form).length!==fields.length||!fields.every(key=>Object.hasOwn(form,key)))
    throw fail('UPLOAD_INVALID');
  const existing=()=>priorApplication(env.DB,id,session);
  let row=await existing();
  if(row)return reply(200,'APPLICATION_ALREADY_SAVED',row);
  const saved=await finalizeCaptainApplication({db:env.DB,bucket:env.BUCKET,session,id,
    personal:form.personal,vehicle:form.vehicle,consent:form.consent});
  if(saved.status==='invalid')return reply(400,'APPLICATION_INVALID',saved.fields?{fields:saved.fields}:{});
  if(saved.status==='created'){
    await logEvent(env,'captain','captain_registered',session.actor,id).catch(()=>{});
    return reply(201,'APPLICATION_SAVED',{id,status:'pending',submittedAt:saved.submittedAt});
  }
  row=await existing();
  return row?reply(200,'APPLICATION_ALREADY_SAVED',row):reply(409,'APPLICATION_NOT_SAVED');
}

async function renewRequest(request,env,session,id){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reply(415,'UPLOAD_MEDIA_TYPE');
  const form=await readJson(request,1024);
  if(!form||Object.keys(form).length!==1||!Object.hasOwn(form,'expiresAt'))throw fail('UPLOAD_INVALID');
  const existing=()=>readSavedCaptainRenewal(env.DB,id,session);
  let row=await existing();
  if(row)return reply(200,'RENEWAL_ALREADY_SAVED',{ok:true,...row});
  const saved=await finalizeCaptainRenewal({db:env.DB,bucket:env.BUCKET,session,id,expiresAt:form.expiresAt});
  if(saved.status==='invalid')return reply(400,'RENEWAL_INVALID_DATE');
  if(saved.status==='created'){
    await logEvent(env,'captain','document_renewal_requested',session.actor,id,{kind:saved.kind}).catch(()=>{});
    return reply(201,'RENEWAL_SAVED',{ok:true,id,kind:saved.kind,status:'pending'});
  }
  row=await existing();
  return row?reply(200,'RENEWAL_ALREADY_SAVED',{ok:true,...row}):reply(409,'RENEWAL_NOT_SAVED');
}

export async function handleCaptainUpload(request,env) {
  // No live routes until storage, retention and atomic finalization are approved.
  if(env.MISHWAR_CAPTAIN_PRIVATE_UPLOAD!=='1'||!env.DB||!env.BUCKET) return reply(404,'UPLOAD_UNAVAILABLE');
  const url=new URL(request.url);
  if(!sameEnvironmentCaptainOrigin(request,env)) return reply(403,'UPLOAD_ORIGIN_REQUIRED');
  const cookies=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-mishwar_captain='));
  const token=cookies.length===1?/^__Host-mishwar_captain=([a-f0-9]{64})$/.exec(cookies[0])?.[1]:undefined;
  if(!token) return reply(401,'CAPTAIN_SESSION_REQUIRED');
  try {
    const session=await publicSession(env,token,'captain');
    if(!session?.phoneVerified) return reply(401,'CAPTAIN_SESSION_REQUIRED');
    if(url.pathname===captainUploadPath&&request.method==='POST'&&!url.search) {
      if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reply(415,'UPLOAD_MEDIA_TYPE');
      const form=await readJson(request,4096);
      if(!form||Object.keys(form).length!==2||!Object.hasOwn(form,'purpose')||!Object.hasOwn(form,'files'))throw fail('UPLOAD_INVALID');
      const grant=await reserveCaptainUpload(env.DB,session,form.purpose,form.files);
      return reply(201,'UPLOAD_RESERVED',{...grant,chunkSize});
    }
    const finalize=/^\/api\/captain-upload-intent\/([a-f0-9-]{36})\/application$/.exec(url.pathname);
    if(finalize&&request.method==='POST'&&!url.search)return await finalizeRequest(request,env,session,finalize[1]);
    const renewal=/^\/api\/captain-upload-intent\/([a-f0-9-]{36})\/renewal$/.exec(url.pathname);
    if(renewal&&request.method==='POST'&&!url.search)return await renewRequest(request,env,session,renewal[1]);
    const path=/^\/api\/captain-upload-intent\/([a-f0-9-]{36})\/([a-zA-Z]+)\/([0-2])$/.exec(url.pathname);
    if(!path||request.method!=='PUT'||url.search)return reply(404,'UPLOAD_UNAVAILABLE');
    if(request.headers.get('content-type')!=='application/octet-stream')return reply(415,'UPLOAD_MEDIA_TYPE');
    const [,id,kind,indexText]=path,index=Number(indexText);
    const reservation=await readCaptainUpload(env.DB,session,id);
    const file=reservation?.manifest.find(entry=>entry.kind===kind);
    const size=Math.min(chunkSize,(file?.size||0)-index*chunkSize);
    if(size<1)return reply(404,'UPLOAD_UNAVAILABLE');
    const bytes=await limitedBody(request,size);
    if(bytes.byteLength!==size)return reply(400,'UPLOAD_SIZE_MISMATCH');
    // Caller-supplied paths, filenames, media types and metadata never enter R2.
    // Conditional create prevents retries from replacing an existing part.
    const key=captainPartKey(reservation.id,file.kind,index);
    const saved=await env.BUCKET.put(key,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:'application/octet-stream'}});
    if(!saved)return reply(409,'UPLOAD_PART_ALREADY_STORED');
    return reply(201,'UPLOAD_PART_STORED',{kind,index});
  }catch(e){
    if(e?.code==='CAPTAIN_UPLOAD_RESERVATION_ACTIVE')return reply(409,e.code);
    if(e?.code==='UPLOAD_TOO_LARGE')return reply(413,e.code);
    if(e?.code==='UPLOAD_INVALID'||e?.message==='CAPTAIN_UPLOAD_MANIFEST_INVALID')return reply(400,'UPLOAD_INVALID');
    if(e?.code==='UPLOAD_PART_MISSING')return reply(409,e.code);
    if(['UPLOAD_CONTENT_MISMATCH','UPLOAD_SIZE_MISMATCH'].includes(e?.code))return reply(422,e.code);
    return reply(503,'UPLOAD_UNAVAILABLE');
  }
}
