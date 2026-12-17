import {captainUploadManifest} from './captain-upload-manifest.js';

const ttlMs=15*60*1000;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const error=(code)=>Object.assign(new Error(code),{code});

function requireVerifiedCaptain(session) {
  // The route must pass the server-resolved live publicSession, never JSON or request headers.
  if (session?.role!=='captain'||session.phoneVerified!==true||
      typeof session.actor!=='string'||!session.actor||session.actor.length>200||
      typeof session.token_hash!=='string'||!/^[a-f0-9]{64}$/.test(session.token_hash)) {
    throw error('CAPTAIN_VERIFIED_SESSION_REQUIRED');
  }
  return session;
}

export async function reserveCaptainUpload(db,session,purpose,files,now=Date.now()) {
  const {actor,token_hash}=requireVerifiedCaptain(session);
  const manifest=captainUploadManifest(files,purpose);
  const id=crypto.randomUUID(), expiresAt=now+ttlMs;
  // Keep a single unfinished upload across devices. The final row commits
  // atomically, so finding it frees the slot without deleting the retry receipt.
  const result=await db.prepare(`
    INSERT INTO captain_upload_intents(id,actor,session_hash,purpose,manifest_json,created_ms,expires_ms)
    SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (
      SELECT 1 FROM captain_upload_intents i
      WHERE i.actor=? AND i.expires_ms>?
        AND NOT (
          (i.purpose='application' AND EXISTS (
            SELECT 1 FROM captain_applications a WHERE a.id=i.id AND a.user_id=i.actor
          )) OR
          (i.purpose='renewal' AND EXISTS (
            SELECT 1 FROM document_renewals r JOIN captain_applications a ON a.id=r.captain_id
            WHERE r.id=i.id AND a.user_id=i.actor
          ))
        )
    )
  `).bind(id,actor,token_hash,purpose,JSON.stringify(manifest),now,expiresAt,actor,now).run();
  if (result.meta?.changes!==1) throw error('CAPTAIN_UPLOAD_RESERVATION_ACTIVE');
  return {id,purpose,expiresAt};
}

export async function readCaptainUpload(db,session,id,now=Date.now()) {
  const {actor,token_hash}=requireVerifiedCaptain(session);
  if (typeof id!=='string'||!idPattern.test(id)) return null;
  const row=await db.prepare(
    'SELECT id,purpose,manifest_json,expires_ms FROM captain_upload_intents '+
    'WHERE id=? AND actor=? AND session_hash=? AND expires_ms>?'
  ).bind(id,actor,token_hash,now).first();
  if (!row) return null;
  return {id:row.id,purpose:row.purpose,expiresAt:row.expires_ms,
    manifest:captainUploadManifest(JSON.parse(row.manifest_json),row.purpose)};
}
