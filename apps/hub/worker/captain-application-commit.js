import {readCaptainUpload} from './captain-upload-intents.js';
import {digits,phoneNumber,validatePersonal,validateVehicle} from '../public/validation.js';

const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const clean=(data,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,String(data[k]??'').trim()]));
export const committedCaptainDocumentKey=(id,kind)=>'verified-captain-application/v1/'+id+'/'+kind;

export function validateCaptainApplicationInput(p,v,consent){
  if(consent!==true||!plain(p)||!plain(v)||
      Object.entries(p).some(([key,value])=>key!=='consent'&&typeof value!=='string')||
      Object.values(v).some(value=>typeof value!=='string'))return {status:'invalid'};
  const fields={...validatePersonal(p),...validateVehicle(v)};
  if(Object.keys(fields).length)return {status:'invalid',fields};

  return null;
}

/**
 * Internal only. The storage layer must first assemble, verify and conditionally
 * persist each final file; receipts must come from that server code, not the request.
 * The reservation ID is the application primary key, so a successful INSERT
 * binds it without a separate claim/commit window or another migration.
 */
export async function commitCaptainApplication({db,session,id,personal:p,vehicle:v,consent,receipts,clock=Date.now}) {
  const invalid=validateCaptainApplicationInput(p,v,consent);
  if(invalid)return invalid;

  const reservation=await readCaptainUpload(db,session,id,clock());
  if(reservation?.purpose!=='application')return {status:'unavailable'};
  if(!Array.isArray(receipts)||receipts.length!==reservation.manifest.length)return {status:'unavailable'};
  const documents={};
  for(const file of reservation.manifest){
    const key=committedCaptainDocumentKey(id,file.kind);
    const matches=receipts.filter(receipt=>receipt?.kind===file.kind);
    if(matches.length!==1)return {status:'unavailable'};
    const [receipt]=matches;
    if(receipt.key!==key||receipt.size!==file.size||receipt.type!==file.type||receipt.sha256!==file.sha256)
      return {status:'unavailable'};
    documents[file.kind]={key,size:file.size,type:file.type};
  }
  const personal=clean(p,'name birthDate nationality identityType identityNumber city district street building postalCode');
  personal.identityNumber=digits(personal.identityNumber);
  personal.postalCode=digits(personal.postalCode);
  const vehicle=clean(v,'make model year color plate seats ownership identityExpiry licenseExpiry registrationExpiry insuranceExpiry');
  const phone=phoneNumber(p.phone),email=p.email.trim().toLowerCase(),now=clock(),at=new Date(now).toISOString();
  const result=await db.prepare(`
    INSERT INTO captain_applications (id,user_id,phone,email,personal_json,vehicle_json,documents_json,status,submitted_at)
    SELECT i.id,i.actor,a.phone,?,?,?,?, 'pending', ?
      FROM captain_upload_intents i
      JOIN public_sessions s ON s.actor=i.actor AND s.token_hash=i.session_hash AND s.role='captain'
      JOIN public_accounts a ON a.actor=i.actor AND a.role=s.role
     WHERE i.id=? AND i.actor=? AND i.session_hash=? AND i.expires_ms>? AND i.purpose='application'
       AND s.expires_at>? AND a.phone_verified_at IS NOT NULL AND a.phone=?
       AND NOT EXISTS (SELECT 1 FROM public_accounts other WHERE other.role='captain' AND other.actor<>i.actor AND lower(trim(other.email))=?)
       AND NOT EXISTS (SELECT 1 FROM captain_applications app WHERE lower(trim(app.email))=?)
    ON CONFLICT DO NOTHING
  `).bind(email,JSON.stringify(personal),JSON.stringify(vehicle),JSON.stringify(documents),at,
    id,session.actor,session.token_hash,now,at,phone,email,email).run();
  return result.meta?.changes===1?{status:'created',id,submittedAt:at}:{status:'unavailable'};
}
