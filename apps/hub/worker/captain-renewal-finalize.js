import {readCaptainUpload} from './captain-upload-intents.js';
import {assembleCaptainDocument} from './captain-upload-assembly.js';
import {storeVerifiedCaptainDocument} from './captain-application-finalize.js';
import {validDate} from '../public/validation.js';

const joined=`
  FROM captain_upload_intents i
  JOIN public_sessions s ON s.actor=i.actor AND s.token_hash=i.session_hash AND s.role='captain'
  JOIN public_accounts account ON account.actor=i.actor AND account.role=s.role
  JOIN captain_applications app ON app.user_id=i.actor AND app.phone=account.phone
`;
const owned=`
  WHERE i.id=? AND i.actor=? AND i.session_hash=? AND i.purpose='renewal' AND i.expires_ms>?
   AND s.expires_at>? AND account.phone_verified_at IS NOT NULL AND app.status='active'
`;
const args=(id,s,now)=>[id,s.actor,s.token_hash,now,new Date(now).toISOString()];

export async function readSavedCaptainRenewal(db,id,session,now=Date.now()){
  return db.prepare('SELECT r.id,r.kind,r.status '+joined+
    ' JOIN document_renewals r ON r.id=i.id AND r.captain_id=app.id '+owned)
    .bind(...args(id,session,now)).first();
}

export async function finalizeCaptainRenewal({db,bucket,id,session,expiresAt,clock=Date.now}){
  if(typeof expiresAt!=='string'||!validDate(expiresAt)||expiresAt<new Date(clock()).toISOString().slice(0,10))
    return {status:'invalid'};
  const grant=await readCaptainUpload(db,session,id,clock());
  if(grant?.purpose!=='renewal')return {status:'unavailable'};
  const kind=grant.manifest[0].kind;
  const app=await db.prepare('SELECT app.id '+joined+owned+
    " AND NOT EXISTS(SELECT 1 FROM document_renewals r WHERE r.captain_id=app.id AND r.kind=? AND r.status='pending')")
    .bind(...args(id,session,clock()),kind).first();
  if(!app)return {status:'unavailable'};
  const file=await assembleCaptainDocument({db,bucket,session,id,purpose:'renewal',kind,now:clock()});
  const key='renewals/'+app.id+'/'+id;
  if(!await storeVerifiedCaptainDocument(bucket,key,file))return {status:'unavailable'};
  const now=clock(),at=new Date(now).toISOString();
  if(expiresAt<at.slice(0,10))return {status:'invalid'};
  const stored=await db.prepare(`
    INSERT INTO document_renewals(id,captain_id,kind,expires_at,object_key,mime_type,size_bytes,created_at)
    SELECT i.id,app.id,?,?,?,?,?,? `+joined+owned+
    ' AND app.id=? ON CONFLICT DO NOTHING')
    .bind(kind,expiresAt,key,file.type,file.bytes.byteLength,at,...args(id,session,now),app.id).run();
  return stored.meta?.changes===1?{status:'created',id,kind}:{status:'unavailable'};
}
