(()=>{let car=null,points=[],road=null,pointsKey='',routeKey='',frame=0,expiry=null,last=null,follow=true,rotation=0;const valid=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng);const art='<div class="driver-car-body"><svg viewBox="0 0 30 50" aria-hidden="true"><rect x="1" y="9" width="5" height="11" rx="2" fill="#143e4c"/><rect x="24" y="9" width="5" height="11" rx="2" fill="#143e4c"/><rect x="1" y="32" width="5" height="10" rx="2" fill="#143e4c"/><rect x="24" y="32" width="5" height="10" rx="2" fill="#143e4c"/><rect x="5" y="1" width="20" height="48" rx="8" fill="white" stroke="#1c6475" stroke-width="1.5"/><path d="M8 14l3-8h8l3 8-3 6h-8z" fill="#277e91"/><path d="M8 36l3-6h8l3 6-3 8h-8z" fill="#91c4ce"/></svg></div>';
function clearCar(){clearTimeout(expiry);expiry=null;cancelAnimationFrame(frame);frame=0;car?.remove();car=null;last=null;rotation=0}
function place(p){if(!map)return;const age=Date.now()-p?.at;if(!valid(p)||!Number.isFinite(age)||age>=30000||age< -5000){clearCar();return}if(!car){car=L.marker([p.lat,p.lng],{icon:L.divIcon({className:'live-driver-car',html:art,iconSize:[30,50],iconAnchor:[15,25]}),title:'موقعي المباشر',zIndexOffset:1500}).addTo(map);if(follow)map.setView([p.lat,p.lng],15)}if(last?.at===p.at)return;clearTimeout(expiry);expiry=setTimeout(()=>{place(window.captainGPS)},30000-age);const from=car.getLatLng();if(last&&Math.abs(p.lat-from.lat)+Math.abs(p.lng-from.lng)>.00002){const angle=Math.atan2((p.lng-from.lng)*Math.cos(p.lat*Math.PI/180),p.lat-from.lat)*180/Math.PI;rotation+=((angle-rotation+540)%360)-180;const el=car.getElement()?.querySelector('.driver-car-body');if(el)el.style.transform='rotate('+rotation+'deg)'}cancelAnimationFrame(frame);const start=performance.now();const animate=t=>{const f=Math.min(1,(t-start)/850);car.setLatLng([from.lat+(p.lat-from.lat)*f,from.lng+(p.lng-from.lng)*f]);if(f<1)frame=requestAnimationFrame(animate)};frame=requestAnimationFrame(animate);if(follow&&Date.now()-p.at<30000)map.panInside([p.lat,p.lng],{padding:[40,45],animate:true,duration:.6});last=p}
window.updateCaptainLiveMap=t=>{
 if(!map)return;
 place(window.captainGPS);
 if(!t?.id||['completed','cancelled'].includes(t.status))t=null;
 const targets=t?[['pickup','موقع الراكب'],['destination','الوجهة']].flatMap(([kind,label])=>{
  const p=t[kind];return valid(p)?[{kind,label,lat:p.lat,lng:p.lng,name:p.name}]:[];
 }):[];
 const nextPoints=JSON.stringify([t?.id||'',targets]);
 if(pointsKey!==nextPoints){
  points.forEach(m=>m.remove());points=[];pointsKey=nextPoints;
  points=targets.map(({kind,label,lat,lng,name})=>L.marker([lat,lng],{
   icon:L.divIcon({className:'driver-route-point '+kind,html:kind==='pickup'?'◉':'▪',iconSize:[24,24],iconAnchor:[12,12]}),title:label
  }).addTo(map).bindTooltip(escapeHtml(name)));
  if(points.length)requestAnimationFrame(()=>{if(pointsKey!==nextPoints)return;map.invalidateSize();map.fitBounds(L.featureGroup(points).getBounds(),{padding:[40,35],maxZoom:15})});
 }
 const coordinates=t?.route?.geometry?.coordinates;
 const path=Array.isArray(coordinates)?coordinates.filter(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])).map(p=>[p[1],p[0]]):[];
 const nextRoute=path.length>=2?JSON.stringify([t.id,path]):'';
 if(nextRoute!==routeKey){
  road?.remove();road=null;routeKey=nextRoute;
  if(nextRoute)road=L.polyline(path,{color:'#089cb4',weight:5,opacity:.75}).addTo(map);
 }
};
window.addEventListener('mishwar-captain-location-state',()=>place(window.captainGPS));
if(map){map.on('dragstart',()=>{follow=false});const button=document.querySelector('#driver-location');button.onclick=async()=>{follow=true;try{const p=await window.startCaptainGPS();place(p);map.invalidateSize();map.setView([p.lat,p.lng],16,{animate:true})}catch(e){toast(e.message)}};window.updateCaptainLiveMap(data?.current)}
})();

fetch('/api/map-config').then(r=>r.ok?r.json():null).then(c=>{if(c?.browserKey&&map){map.eachLayer(layer=>{if(layer instanceof L.TileLayer)map.removeLayer(layer)});L.tileLayer('https://api.tomtom.com/map/1/tile/basic/main/{z}/{x}/{y}.png?key='+encodeURIComponent(c.browserKey),{maxZoom:19,attribution:'© TomTom'}).addTo(map)}}).catch(()=>{});
