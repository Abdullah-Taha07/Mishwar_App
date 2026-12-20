import {proxyCaptainProduction,writeCaptainGatewayResponse} from './production-gateway.js';

const closed = () => Response.json({code:'PRIVATE_PILOT_GATEWAY_UNAVAILABLE'}, {
  status:503, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
});

// Manual closed-pilot deployment entry point. A missing flag must not route the
// canonical Captain host to the normal Worker or accept inherited credentials.
export async function proxyPrivateCaptainPilot(req, {env=process.env,fetcher=fetch}={}) {
  if(env.MISHWAR_PRIVATE_PILOT!=='1')return closed();
  return proxyCaptainProduction(req,{env,fetcher,rewriteEntry:'/api/private-pilot-gateway'});
}

export default async function privatePilotGateway(req,res) {
  return writeCaptainGatewayResponse(req,res,await proxyPrivateCaptainPilot(req));
}
