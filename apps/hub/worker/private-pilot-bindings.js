import {PILOT_OSRM_ORIGIN} from './routing.js';

export async function privatePilotBindings(env) {
 if(env.MISHWAR_PRIVATE_PILOT!=='1'||!env.DB||env.BUCKET||typeof env.MISHWAR_PILOT_OSRM_VPC?.fetch!=='function')return null;
 const scopedKeys=[env.MISHWAR_PILOT_RIDER_KEY,env.MISHWAR_PILOT_ADMIN_KEY,env.MISHWAR_PILOT_OSRM_TOKEN,
   env.MISHWAR_ORIGIN_RIDER_TOKEN,env.MISHWAR_ORIGIN_CAPTAIN_TOKEN,env.MISHWAR_ORIGIN_ADMIN_TOKEN];
 if(scopedKeys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k))||new Set(scopedKeys).size!==scopedKeys.length)return null;
 try {
  const row=await env.DB.prepare('SELECT purpose FROM mishwar_private_pilot_scope WHERE singleton=1').first();
  if(row?.purpose!=='closed_production_one_ride')return null;
 } catch {return null}
 return {DB:env.DB,MISHWAR_PRIVATE_PILOT:'1',MISHWAR_PILOT_OSRM_VPC:env.MISHWAR_PILOT_OSRM_VPC,
  MISHWAR_PILOT_OSRM_TOKEN:scopedKeys[2],OSRM_BASE_URL:PILOT_OSRM_ORIGIN,
  RIDER_SERVICE_KEY:scopedKeys[0],ADMIN_SERVICE_KEY:scopedKeys[1],CAPTAIN_ADMIN_EMAIL:env.CAPTAIN_ADMIN_EMAIL,
  REQUIRE_COMMERCIAL_ROUTES:'false',TOMTOM_ENABLED:'false',ALLOW_PUBLIC_ROUTE_QUOTES:'false',
  MOYASAR_ENABLED:'false',APPLE_PAY_ENABLED:'false',SCHEDULER_ENABLED:'false',NATIVE_PUSH_ENABLED:'false'};
}
