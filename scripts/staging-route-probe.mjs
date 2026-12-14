const url='https://mishwar-rider-staging.vercel.app/api/estimate';
function point(value,name){
  if(!value||!Number.isFinite(value.lat)||!Number.isFinite(value.lng)||Math.abs(value.lat)>90||Math.abs(value.lng)>180)return null;
  return {name,lat:value.lat,lng:value.lng};
}

export async function stagingRouteProbe(fixture,{fetcher=fetch,now=Date.now}={}){
  if(fixture?.approvedTestPoints!==true)return {result:'test_points_not_approved'};
  const pickup=point(fixture.pickup,'Staging route start'),destination=point(fixture.destination,'Staging route end');
  if(!pickup||!destination||pickup.lat===destination.lat&&pickup.lng===destination.lng)return {result:'invalid_test_points'};
  const startedAt=now();
  try{
    const res=await fetcher(url,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
      headers:{'content-type':'application/json','accept':'application/json'},
      body:JSON.stringify({action:'estimate',pickup,destination,category:'economy'}),signal:AbortSignal.timeout(15000)});
    if(!res.ok){
      if(res.status===503&&/^application\/json\b/i.test(res.headers.get('content-type')||'')){
        const failure=await res.json().catch(()=>null);
        if(failure?.code==='STAGING_ROUTE_NOT_CONFIGURED')return {result:'staging_road_not_configured',httpStatus:503};
      }
      return {result:'estimate_rejected',httpStatus:res.status};
    }
    if(!/^application\/json\b/i.test(res.headers.get('content-type')||''))return {result:'invalid_estimate'};
    const road=await res.json();
    if(road?.provider!=='OSRM'||road.demoProvider!==false||road.fallbackUsed!==false||road.stale===true||
      !Number.isSafeInteger(road.distanceMeters)||road.distanceMeters<=0||road.distanceMeters>10000000||
      !Number.isSafeInteger(road.durationSeconds)||road.durationSeconds<=0||road.durationSeconds>604800||
      !Number.isSafeInteger(road.fare)||road.fare<=0)return {result:'untrusted_estimate'};
    // A normal quote can reuse the provider cache. It must not serve as evidence
    // of a working provider if it predates this probe (allow 2s clock skew).
    const calculatedAt=typeof road.calculatedAt==='string' ? Date.parse(road.calculatedAt) : NaN;
    if(!Number.isFinite(calculatedAt)||calculatedAt<startedAt-2000||calculatedAt>now()+2000)
      return {result:'estimate_freshness_unverified'};
    return {result:'estimate_verified',distanceMeters:road.distanceMeters,durationSeconds:road.durationSeconds,fareHalalas:road.fare};
  }catch{return {result:'probe_error'};}
}
