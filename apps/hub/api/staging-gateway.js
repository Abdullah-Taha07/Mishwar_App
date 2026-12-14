import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

export const config = {api:{bodyParser:false}};

const stagingHost = 'mishwar-captain-staging.vercel.app';
const worker = 'https://mishwar-api-staging.abduuallah3.workers.dev';
const methods = new Set(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']);
const sessionCookie = /^__Host-mishwar_captain=[a-f0-9]{64}$/;
const allowedHeaders = ['accept','content-type','origin','authorization','access-control-request-method','access-control-request-headers'];
const failure = () => Response.json({code:'CAPTAIN_BACKEND_UNAVAILABLE',error:'خادم الكابتن غير متصل بهذه النسخة.'}, {status:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

export async function proxyCaptain(req,{env=process.env,fetcher=fetch}={}) {
  const {method,url:requestUrl,headers:incoming={}} = req;
  if (env.VERCEL !== '1' || env.MISHWAR_STAGING !== '1' || incoming.host !== stagingHost || !methods.has(method)) return failure();
  // Vercel can pass the rewritten function URL rather than the initiating path.
  // Carry the matched route explicitly and do not forward rewrite metadata upstream.
  if (typeof requestUrl !== 'string' || /[\u0000-\u0020\u007f\\#]/.test(requestUrl)) return failure();
  const at = requestUrl.indexOf('?');
  const incomingPath = at < 0 ? requestUrl : requestUrl.slice(0, at);
  const query = new URLSearchParams(at < 0 ? '' : requestUrl.slice(at + 1));
  const captured = query.getAll('__mishwar_route');
  if (captured.length > 1 || (incomingPath === '/api/staging-gateway' && captured.length !== 1)) return failure();
  const pathFromRewrite = captured.length === 1 ? '/api/' + captured[0] : '';
  if (pathFromRewrite && incomingPath !== '/api/staging-gateway' && incomingPath !== pathFromRewrite) return failure();
  query.delete('__mishwar_route');
  const cleanPath = pathFromRewrite || incomingPath;
  const url = cleanPath + (query.size ? '?' + query.toString() : '');
  // Only origin-form API routes; no normalization, encoded path pieces or internal targets.
  const path = typeof url === 'string' ? url.split('?')[0] : '';
  if (!/^\/api\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?$/.test(path) || /^\/api\/(?:staging-gateway|backend-unavailable)\/?$/.test(path) || /[\u0000-\u0020\u007f\\#]/.test(url)) return failure();
  const key=env.MISHWAR_STAGING_GATEWAY_KEY;
  if (typeof key!=='string' || !/^[a-f0-9]{64}$/.test(key)) return failure();
  try {
    const headers = new Headers();
    for (const name of allowedHeaders) if (typeof incoming[name] === 'string') headers.set(name,incoming[name]);
    const cookies = typeof incoming.cookie === 'string' ? incoming.cookie.split(';').map(v=>v.trim()).filter(v=>sessionCookie.test(v)) : [];
    if (cookies.length === 1) headers.set('cookie',cookies[0]);
    headers.set('X-Mishwar-Stage-Gateway',key);
    const body = ['GET','HEAD','OPTIONS'].includes(method) ? undefined : req;
    const upstream = await fetcher(worker+url,{method,headers,redirect:'error',signal:AbortSignal.timeout(25000),...(body===undefined?{}:{body,duplex:'half'})});
    if (upstream.redirected || (upstream.status>=300 && upstream.status<400)) return failure();
    const kind=upstream.headers.get('content-type') || '';
    if (!/^(application\/json|text\/event-stream)(?:;|$)/i.test(kind) && ![204,205].includes(upstream.status)) return failure();
    const resultHeaders = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    if (kind) resultHeaders.set('Content-Type',kind);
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

export default async function handler(req,res) {
  const response = await proxyCaptain(req);
  res.statusCode=response.status;
  for (const [key,value] of response.headers) if(key!=='set-cookie') res.setHeader(key,value);
  const cookies=response.headers.getSetCookie();
  if(cookies.length) res.setHeader('Set-Cookie',cookies);
  if(req.method==='HEAD'||!response.body) return res.end();
  await pipeline(Readable.fromWeb(response.body),res);
}
