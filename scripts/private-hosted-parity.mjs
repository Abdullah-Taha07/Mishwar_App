import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

export const targets=Object.freeze({
  rider:'https://mishwar-rider.vercel.app/version.json',
  captain:'https://mishwar-captain.vercel.app/version.json',
  admin:'https://mishwar-admin-gamma.vercel.app/version.json',
  worker:'https://mishwar-api.abduuallah3.workers.dev/version.json'
});
const fingerprint=value=>typeof value==='string'&&/^v-[a-f0-9]{12}$/.test(value);
const validSHA=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
const vercelSignin=(response,url)=>{
  const location=response.headers.get('location');
  if(![302,303,307,308].includes(response.status)||!location)return false;
  const target=new URL(location,url);
  return target.protocol==='https:'&&target.hostname==='vercel.com'&&target.pathname==='/sso-api';
};

export async function privateHostedParity({manifest,cookies={},workerToken,fetcher=fetch}={}){
  const keys=Object.keys(targets);
  if(manifest!==undefined&&(!validSHA(manifest?.revision)||!manifest.versions||
      Object.keys(manifest.versions).length!==keys.length||keys.some(role=>!fingerprint(manifest.versions[role])))){
    throw Error('Expected immutable build manifest must contain four valid fingerprints');
  }
  if(workerToken!==undefined&&!/^[a-f0-9]{64}$/.test(workerToken))throw Error('Invalid Worker proof token');
  if(Object.keys(cookies).some(role=>role==='worker'||!keys.includes(role)||typeof cookies[role]!=='string'||
      cookies[role].length>8192||/[\u0000-\u001f\u007f]/.test(cookies[role])))throw Error('Invalid Vercel session');
  const call=(url,headers)=>fetcher(url,{method:'GET',headers,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000)});
  const results=await Promise.all(keys.map(async role=>{
    const url=targets[role],expected=manifest?.versions[role];
    const result={role,anonymous:'unverified',fingerprint:'not_checked'};
    try{
      const denied=await call(url,{});
      result.anonymousStatus=denied.status;
      if(role==='worker'){
        if(denied.status===403&&(denied.headers.get('content-type')||'').includes('application/json')){
          const body=await denied.json();
          if(body?.code==='PRIVATE_ORIGIN_REQUIRED')result.anonymous='denied';
        }else if(denied.ok)result.anonymous='not_denied';
      }else if(vercelSignin(denied,url))result.anonymous='denied';
      else if(denied.ok)result.anonymous='not_denied';
      if(!expected||result.anonymous!=='denied')return result;
      const header=role==='worker'&&workerToken?{'X-Mishwar-Origin-Token':workerToken}:cookies[role]?{'Cookie':cookies[role]}:null;
      if(!header){result.fingerprint='no_authorized_session';return result;}
      const allowed=await call(url,header);
      result.authorizedStatus=allowed.status;
      if(allowed.status!==200||!(allowed.headers.get('content-type')||'').includes('application/json')){
        result.fingerprint='unverified';return result;
      }
      const json=await allowed.json();
      result.fingerprint=!fingerprint(json?.version)?'invalid':json.version===expected?'match':'mismatch';
      if(fingerprint(json?.version))result.observedVersion=json.version;
      return result;
    }catch{return {...result,probeFailed:true};}
  }));
  return {revision:manifest?.revision??null,denied:results.filter(r=>r.anonymous==='denied').length,
    matched:results.filter(r=>r.fingerprint==='match').length,total:keys.length,fieldAcceptance:false,results};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const args=process.argv.slice(2);
    if(args.length!==0&&!(args.length===2&&args[0]==='--manifest'&&args[1]))throw Error('Usage: node scripts/private-hosted-parity.mjs [--manifest path]');
    const manifest=args.length?JSON.parse(await readFile(args[1],'utf8')):undefined;
    // No public bypass tokens. Use an owner's verified per-host session if explicitly available.
    const cookies=Object.fromEntries(['rider','captain','admin'].map(role=>[role,process.env['MISHWAR_PROOF_'+role.toUpperCase()+'_COOKIE']]).filter(([,v])=>v));
    const result=await privateHostedParity({manifest,cookies,workerToken:process.env.MISHWAR_PROOF_WORKER_TOKEN});
    console.log(JSON.stringify(result));
    if(result.denied!==4||result.matched!==4)process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=1;}
}
