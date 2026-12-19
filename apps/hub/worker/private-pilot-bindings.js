// The isolated production trial can only use its own D1 and server-side
// OSRM. Do not expose inherited payment, SMS, push, R2, or scheduler bindings.
const key=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export async function privatePilotBindings(env){
 const secrets=[env.MISHWAR_PILOT_RIDER_KEY,env.MISHWAR_PILOT_ADMIN_KEY,env.MISHWAR_PILOT_OSRM_TOKEN,
  env.MISHWAR_ORIGIN_RIDER_TOKEN,env.MISHWAR_ORIGIN_CAPTAIN_TOKEN,env.MISHWAR_ORIGIN_ADMIN_TOKEN];
 let provider;try{provider=new URL(env.OSRM_BASE_URL)}catch{}
 if(env.MISHWAR_PRIVATE_PILOT!=='1'||env.BUCKET||!env.DB||secrets.some(s=>!key(s))||
    new Set(secrets).size!==secrets.length||!provider||provider.protocol!=='https:'||
    provider.origin!==env.MISHWAR_PILOT_OSRM_ORIGIN||provider.port||provider.username||provider.password||
    provider.search||provider.hash)return null;
 try {
  const marker=await env.DB.prepare("SELECT purpose FROM mishwar_private_pilot_scope WHERE singleton=1").first();
  if(marker?.purpose!=='closed_production_one_ride')return null;
 }catch{return null}
 return {DB:env.DB,MISHWAR_PRIVATE_PILOT:'1',RIDER_SERVICE_KEY:secrets[0],ADMIN_SERVICE_KEY:secrets[1],
   MISHWAR_PILOT_OSRM_TOKEN:secrets[2],MISHWAR_PILOT_OSRM_ORIGIN:provider.origin,OSRM_BASE_URL:provider.href,
   CAPTAIN_ADMIN_EMAIL:env.CAPTAIN_ADMIN_EMAIL,
   TOMTOM_ENABLED:'false',REQUIRE_COMMERCIAL_ROUTES:'false',ALLOW_PUBLIC_ROUTE_QUOTES:'false',
   MOYASAR_ENABLED:'false',APPLE_PAY_ENABLED:'false',SCHEDULER_ENABLED:'false',NATIVE_PUSH_ENABLED:'false'};
}
