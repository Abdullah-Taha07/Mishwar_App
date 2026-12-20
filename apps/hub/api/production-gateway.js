import {workerGatewayHeaders,configuredHub} from "../../vercel-hub-policy.mjs";
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

export const config = {api:{bodyParser:false}};

const productionHost = 'mishwar-captain.vercel.app';
const worker = 'https://mishwar-api.abduuallah3.workers.dev';
// Only the bounded private protocol is supported; legacy multipart is not proxied.
const readable = new Set(['/api/auth/session','/api/map-config','/api/service-status','/api/application','/api/driver','/api/background','/api/captain-presence','/api/documents/renew']);
const readinessPaths = new Set(['/api/health','/api/maintenance']);
const writable = new Set(['/api/login','/api/driver','/api/background','/api/captain-presence']);
const authAction = /^\/api\/auth\/[a-z-]+$/;
const sessionCookie = /^__Host-mishwar_captain=[a-f0-9]{64}$/;
const allowedHeaders = ['accept','content-type','origin'];
const failure = () => Response.json({code:'CAPTAIN_BACKEND_UNAVAILABLE',error:'خادم الكابتن غير متصل بهذه النسخة.'}, {status:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

const uploadPath='/api/captain-upload-intent';
const uploadCommit=/^\/api\/captain-upload-intent\/[a-f0-9-]{36}\/application$/;
const renewCommit=/^\/api\/captain-upload-intent\/[a-f0-9-]{36}\/renewal$/;
const uploadPart=/^\/api\/captain-upload-intent\/[a-f0-9-]{36}\/[a-zA-Z]+\/[0-2]$/;
const jsonType=/^application\/json(?:;|$)/i;
const uploadFailure=(status,code)=>Response.json({code},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

async function readinessResponse(upstream) {
  // Do not give the client raw Worker diagnostics, cookies or infrastructure headers.
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  let ready=false;
  if(upstream.status===200 && /^application\/json(?:;|$)/i.test(upstream.headers.get('content-type')||'') && upstream.body){
    const reader=upstream.body.getReader();
    let length=0;
    const parts=[];
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        length+=value.byteLength;
        if(length>1024)break;
        parts.push(Buffer.from(value));
      }
      if(length<=1024)ready=JSON.parse(Buffer.concat(parts).toString('utf8'))?.ready===true;
    }catch{}finally{
      await reader.cancel().catch(()=>{});
    }
  }else if(upstream.body){
    await upstream.body.cancel().catch(()=>{});
  }
  return Response.json({ready},{status:ready?200:503,headers});
}

async function collectBody(req,max,declared) {
  if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>max))return null;
  const chunks=[];
  let bytes=0;
  const stream=typeof req.iterator==='function'?req.iterator({destroyOnReturn:false}):req;
  for await(const chunk of stream){
    const value=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    bytes+=value.byteLength;
    if(bytes>max)return null;
    chunks.push(value);
  }
  if(declared!==undefined&&bytes!==Number(declared))return null;
  return Buffer.concat(chunks,bytes);
}

export async function proxyCaptainProduction(req,{env=process.env,fetcher=fetch,rewriteEntry='/api/production-gateway'}={}) {
  const {method,url:requestUrl,headers:incoming={}} = req;
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'production' || env.MISHWAR_STAGING === '1' || !['required','service-token'].includes(env.MISHWAR_WORKER_ACCESS) || incoming.host !== productionHost || !['GET','HEAD','POST','PUT'].includes(method)) return failure();
  const pilot=env.MISHWAR_PRIVATE_PILOT==='1';
  const target=pilot?configuredHub({role:'captain',host:productionHost,env}):worker;
  if(!target)return failure();
  // Vercel can pass the rewritten function URL rather than the initiating path.
  // Carry the matched route explicitly and do not forward rewrite metadata upstream.
  if (typeof requestUrl !== 'string' || /[\u0000-\u0020\u007f\\#]/.test(requestUrl)) return failure();
  const at = requestUrl.indexOf('?');
  const incomingPath = at < 0 ? requestUrl : requestUrl.slice(0, at);
  const query = new URLSearchParams(at < 0 ? '' : requestUrl.slice(at + 1));
  const captured = query.getAll('__mishwar_route');
  if (captured.length > 1 || (incomingPath === rewriteEntry && captured.length !== 1)) return failure();
  const pathFromRewrite = captured.length === 1 ? '/api/' + captured[0] : '';
  if (pathFromRewrite && incomingPath !== rewriteEntry && incomingPath !== pathFromRewrite) return failure();
  query.delete('__mishwar_route');
  const cleanPath = pathFromRewrite || incomingPath;
  const url = cleanPath + (query.size ? '?' + query.toString() : '');
  const readiness=readinessPaths.has(cleanPath);
  if(readiness&&(method!=='GET'||query.size))return failure();
  const upload=cleanPath===uploadPath||cleanPath.startsWith(uploadPath+'/');
  let limit=0;
  const candidates=typeof incoming.cookie==='string'?incoming.cookie.split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-mishwar_captain=')):[];
  if(candidates.length>1||(candidates.length===1&&!sessionCookie.test(candidates[0])))return uploadFailure(401,'CAPTAIN_SESSION_INVALID');
  const [captainCookie]=candidates;
  if(upload){
    if(pilot||env.MISHWAR_CAPTAIN_PRIVATE_UPLOAD!=='1'||query.size||incoming.origin!=='https://'+productionHost)return failure();
    if(method==='POST'&&(cleanPath===uploadPath||uploadCommit.test(cleanPath)||renewCommit.test(cleanPath))){
      if(!jsonType.test(incoming['content-type']||''))return uploadFailure(415,'UPLOAD_MEDIA_TYPE');
      limit=cleanPath===uploadPath?4096:renewCommit.test(cleanPath)?1024:8192;
    }else if(method==='PUT'&&uploadPart.test(cleanPath)){
      if(incoming['content-type']!=='application/octet-stream')return uploadFailure(415,'UPLOAD_MEDIA_TYPE');
      limit=2*1024*1024;
    }else return failure();
    if(!captainCookie)return uploadFailure(401,'CAPTAIN_SESSION_REQUIRED');
  }else if (method === 'POST') {
    if (!(authAction.test(cleanPath) || writable.has(cleanPath)) ||
        incoming.origin !== 'https://' + productionHost ||
        !jsonType.test(incoming['content-type'] || '')) return failure();
    // Cover the Worker's JSON character limits even for multibyte input.
    limit=cleanPath.startsWith('/api/auth/')?24*1024:64*1024;
  } else if (!['GET','HEAD'].includes(method)||(!readable.has(cleanPath)&&!readiness)) return failure();
  try {
    const credential = workerGatewayHeaders({role:'captain',host:productionHost,env,hub:target});
    const headers = new Headers(credential);
    if(readiness)headers.set('accept','application/json');
    else for (const name of allowedHeaders) if (typeof incoming[name] === 'string') headers.set(name,incoming[name]);
    if(captainCookie&&!readiness)headers.set('cookie',captainCookie);
    let body;
    if(limit){
      body=await collectBody(req,limit,incoming['content-length']);
      if(body===null)return uploadFailure(413,upload?'UPLOAD_TOO_LARGE_OR_LENGTH_MISMATCH':'CAPTAIN_REQUEST_TOO_LARGE_OR_LENGTH_MISMATCH');
      headers.set('content-length',String(body.length));
    }
    const upstream = await fetcher(target+url,{method,headers,redirect:'error',signal:AbortSignal.timeout(25000),...(body===undefined?{}:{body,duplex:'half'})});
    if (upstream.redirected || (upstream.status>=300 && upstream.status<400)) return failure();
    if(readiness)return await readinessResponse(upstream);
    const kind=upstream.headers.get('content-type') || '';
    if (!/^(application\/json|text\/event-stream)(?:;|$)/i.test(kind) && ![204,205].includes(upstream.status)) return failure();
    const resultHeaders = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    if (kind) resultHeaders.set('Content-Type',kind);
    if (upstream.headers.has('retry-after')) resultHeaders.set('Retry-After',upstream.headers.get('retry-after'));
    for (const cookie of upstream.headers.getSetCookie()) {
      if (/^__Host-mishwar_captain=(?:[a-f0-9]{64})?;/.test(cookie) && /;\s*Secure(?:;|$)/i.test(cookie) &&
          /;\s*HttpOnly(?:;|$)/i.test(cookie) && /;\s*Path=\/(?:;|$)/i.test(cookie) && !/;\s*Domain=/i.test(cookie))
        resultHeaders.append('Set-Cookie',cookie);
    }
    return new Response(method==='HEAD' ? null : upstream.body,{status:upstream.status,headers:resultHeaders});
  } catch {
    return failure();
  }
}

export async function writeCaptainGatewayResponse(req,res,response) {
  res.statusCode=response.status;
  for (const [key,value] of response.headers) if(key!=='set-cookie') res.setHeader(key,value);
  const cookies=response.headers.getSetCookie();
  if(cookies.length) res.setHeader('Set-Cookie',cookies);
  if(req.method==='HEAD'||!response.body) return res.end();
  await pipeline(Readable.fromWeb(response.body),res);
}

export default async function handler(req,res) {
  return writeCaptainGatewayResponse(req,res,await proxyCaptainProduction(req));
}
