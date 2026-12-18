import {DOCUMENTS, fileError} from '../public/validation.js';

const fields=new Map(DOCUMENTS.map(([kind],i)=>[kind,i>=4]));
const renewalKinds=new Set(['identity','license','registration','insurance']);
const failure=()=>new Error('CAPTAIN_UPLOAD_MANIFEST_INVALID');
const digestPattern=/^[a-f0-9]{64}$/;
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');

/** Validate small JSON declarations before issuing any private upload grant. */
export function captainUploadManifest(files,purpose) {
  const application=purpose==='application';
  if ((!application && purpose!=='renewal') || !Array.isArray(files) ||
      files.length!==(application?fields.size:1)) throw failure();
  const result=new Map();
  let total=0;
  for (const file of files) {
    if (!file||typeof file!=='object'||Array.isArray(file)||
        Object.keys(file).length!==4||
        !['kind','size','type','sha256'].every(k=>Object.hasOwn(file,k))||
        typeof file.kind!=='string'||!fields.has(file.kind)||result.has(file.kind)||
        (!application&&!renewalKinds.has(file.kind))||
        !Number.isSafeInteger(file.size)||file.size<1||
        typeof file.sha256!=='string'||!digestPattern.test(file.sha256)||
        fileError(file,fields.get(file.kind))) throw failure();
    total+=file.size;
    if(total>25*1024*1024)throw failure();
    result.set(file.kind,Object.freeze({kind:file.kind,size:file.size,type:file.type,sha256:file.sha256}));
  }
  return Object.freeze([...result.values()]);
}

/** Validate a bounded immutable snapshot before referencing it from an application. */
export async function matchesCaptainUpload(file,bytes) {
  if (!(bytes instanceof Uint8Array)||!file||bytes.byteLength!==file.size||
      !fields.has(file.kind)||fileError(file,fields.get(file.kind))) return false;
  const head=new TextDecoder().decode(bytes.subarray(0,12));
  const matchesMime=file.type==='application/pdf'?head.startsWith('%PDF-'):
    file.type==='image/png'?[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v):
    file.type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
    head.startsWith('RIFF')&&head.slice(8)==='WEBP';
  if (!matchesMime||typeof file.sha256!=='string'||!digestPattern.test(file.sha256))return false;
  return hex(await crypto.subtle.digest('SHA-256',bytes))===file.sha256;
}
