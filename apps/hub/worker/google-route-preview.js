import {boundedRoadJson,checkedRouteSnapshot} from "./road-data.js";

const endpoint="https://routes.googleapis.com/directions/v2:computeRoutes";
const fieldMask="routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,fallbackInfo";
const invalid=()=>new Error("بيانات مسار Google غير مكتملة. أعد المحاولة.");

function waypoint(point){
  const {lat,lng}=point||{};
  if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lng)||Math.abs(lng)>180)throw invalid();
  return {location:{latLng:{latitude:lat,longitude:lng}}};
}

// Decode the API's signed-delta polyline, rejecting truncated, oversized, or
// out-of-range geometry. The route is never placed in a cache by this adapter.
export function decodeGoogleRouteLine(encoded){
  if(typeof encoded!=="string"||encoded.length<4||encoded.length>200000)throw invalid();
  let index=0,lat=0,lng=0;
  const coordinates=[];
  function delta(){
    let shift=0,value=0;
    for(;;){
      if(index>=encoded.length||shift>25)throw invalid();
      const part=encoded.charCodeAt(index++)-63;
      if(part<0||part>63)throw invalid();
      value+=(part&31)*2**shift;
      if(part<32)return (value%2) ? -Math.floor(value/2)-1 : value/2;
      shift+=5;
    }
  }
  while(index<encoded.length){
    lat+=delta();lng+=delta();
    if(Math.abs(lat)>9000000||Math.abs(lng)>18000000||coordinates.length>=20000)throw invalid();
    coordinates.push([lng/100000,lat/100000]);
  }
  if(coordinates.length<2)throw invalid();
  return {type:"LineString",coordinates};
}

/**
 * Deliberate staging-only preview capability. It is not a booking/pricing
 * provider, does not accept an endpoint from input, and never falls back.
 * No public handler should call this until the staging Google map and the
 * approved provider credential are configured and privacy/usage are verified.
 */
function endpointWithinTolerance(point, [lng,lat]){
  const rad=(n)=>n*Math.PI/180;
  const a=Math.sin(rad(lat-point.latitude)/2)**2+
    Math.cos(rad(lat))*Math.cos(rad(point.latitude))*Math.sin(rad(lng-point.longitude)/2)**2;
  return 6371000*2*Math.asin(Math.min(1,Math.sqrt(a)))<=1000;
}

export async function googleRoutePreview(env,{pickup,destination,stops=[]}={}){
  const key=typeof env.MISHWAR_STAGE_GOOGLE_ROUTES_KEY==="string"?env.MISHWAR_STAGE_GOOGLE_ROUTES_KEY.trim():"";
  if(env.MISHWAR_STAGING!=="1"||env.MISHWAR_GOOGLE_ROUTE_PREVIEW!=="1"||!key){
    throw new Error("معاينة مسار Google غير مفعّلة في الاختبار.");
  }
  if(!Array.isArray(stops)||stops.length>2)throw invalid();
  const origin=waypoint(pickup), end=waypoint(destination), intermediates=stops.map(waypoint);
  const routePoints=[origin,...intermediates,end].map(({location:{latLng:p}})=>`${p.latitude},${p.longitude}`);
  if(new Set(routePoints).size!==routePoints.length)throw invalid();
  let data;
  try{
    data=await boundedRoadJson(endpoint,{
      method:"POST",
      headers:{"Content-Type":"application/json","X-Goog-Api-Key":key,"X-Goog-FieldMask":fieldMask},
      body:JSON.stringify({origin,destination:end,intermediates,travelMode:"DRIVE",routingPreference:"TRAFFIC_UNAWARE",
        computeAlternativeRoutes:false,optimizeWaypointOrder:false,polylineQuality:"OVERVIEW",polylineEncoding:"ENCODED_POLYLINE"}),
    },8000,env);
  }catch{
    throw new Error("خدمة مسار Google غير متاحة الآن.");
  }
  const route=Array.isArray(data?.routes)&&data.routes.length===1?data.routes[0]:null;
  if(data?.fallbackInfo||!route||!Number.isSafeInteger(route.distanceMeters)||
    typeof route.duration!=="string"||!/^\d{1,6}(?:\.\d{1,9})?s$/.test(route.duration))throw invalid();
  const geometry=decodeGoogleRouteLine(route.polyline?.encodedPolyline);
  if(!endpointWithinTolerance(origin.location.latLng,geometry.coordinates[0])||
    !endpointWithinTolerance(end.location.latLng,geometry.coordinates.at(-1)))throw invalid();
  const routeResult=checkedRouteSnapshot({distanceMeters:route.distanceMeters,durationSeconds:Number(route.duration.slice(0,-1)),
    geometry,provider:"GoogleRoutes",trafficAware:false});
  return {...routeResult,previewOnly:true,bookable:false};
}
