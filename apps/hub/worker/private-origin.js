import {secretMatches} from './operations.js';

const origin='https://mishwar-api.abduuallah3.workers.dev';
const pilotOrigin='https://mishwar-api-private-pilot.abduuallah3.workers.dev';
const rider=new Set(['/internal/services','/internal/share','/internal/route-estimate','/internal/rider-auth','/internal/rider-background','/internal/live-rider','/internal/rider']);
const captain=new Set(['/api/driver','/api/application','/api/login','/api/captain-presence','/api/background','/api/documents/renew','/api/map-config','/api/service-status','/api/maintenance','/api/health','/version.json']);
const keys={rider:'MISHWAR_ORIGIN_RIDER_TOKEN',captain:'MISHWAR_ORIGIN_CAPTAIN_TOKEN',admin:'MISHWAR_ORIGIN_ADMIN_TOKEN'};
const token=/^[a-f0-9]{64}$/;
const blocked=()=>Response.json({code:'PRIVATE_ORIGIN_REQUIRED'},{status:403,headers:{'Cache-Control':'no-store'}});

function roleFor(path){
  if(rider.has(path)||/^\/internal\/places\/[a-z-]+$/.test(path))return 'rider';
  if(/^\/internal\/administration\/[a-zA-Z0-9_/-]+$/.test(path))return 'admin';
  if(captain.has(path)||/^\/api\/auth\/[a-z-]+$/.test(path)||path==='/api/captain-upload-intent'||
    /^\/api\/captain-upload-intent\/[a-f0-9-]{36}\/(?:application|renewal|[a-zA-Z]+\/[0-2])$/.test(path))return 'captain';
  return null;
}

export async function privateOriginGuard(request,env){
  // The existing deployment stays unchanged until the explicit mode is configured.
  const url=new URL(request.url);
  const pilot=env.MISHWAR_PRIVATE_PILOT==='1';
  if(url.origin===pilotOrigin&&!pilot)return blocked();
  if(env.MISHWAR_ORIGIN_MODE===undefined&&!pilot)return null;
  if(env.MISHWAR_ORIGIN_MODE!=='service-token'||env.MISHWAR_STAGING==='1'||url.origin!==(pilot?pilotOrigin:origin))return blocked();
  const available=Object.values(keys).map(name=>env[name]);
  if(available.some(value=>typeof value!=='string'||!token.test(value))||new Set(available).size!==available.length)return blocked();
  // The single provider callback still goes through the existing webhook
  // authentication, provider verification, and maintenance checks.
  if(!pilot&&url.pathname==='/api/payments/moyasar-webhook'&&request.method==='POST'&&!url.search)return null;
  const role=roleFor(url.pathname);
  const supplied=request.headers.get('x-mishwar-origin-token');
  if(!role||!token.test(supplied||'')||!await secretMatches(supplied,env[keys[role]]))return blocked();
  return null;
}
