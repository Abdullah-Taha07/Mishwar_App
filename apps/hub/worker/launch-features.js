import {maintenanceFetch} from './maintenance.js';
import {captainLocationForTrip} from './live-tracking.js';
import{authenticaReady}from'./authentica.js';
import{clientRequestId,requestConflict,writeMessageOnce}from'./message-requests.js';
import{tokenHash}from'./rider-auth.js';import{logEvent}from'./operations.js';import{notifyAccount}from'./background.js';import{realtimeToken,realtimeTrip,realtimeReady}from'./realtime.js';
const lfNow=()=>new Date().toISOString(),lfText=(v,n=500)=>typeof v==='string'?v.trim().slice(0,n):'',lfJson=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const lfRandom=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
export function launchOptions(b){const stops=Array.isArray(b.stops)?b.stops:[];if(stops.length>2)throw Error('يمكن إضافة محطتين كحد أقصى');for(const p of stops)if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lng)||Math.abs(p.lat)>90||Math.abs(p.lng)>180||!lfText(p.name,150))throw Error('حدد محطات التوقف من الخريطة أو البحث');const guest=lfText(b.guestName,80);if(guest&&b.guestConsent!==true)throw Error('أكد موافقة الشخص الذي تحجز له');return {stops:stops.map(p=>({lat:p.lat,lng:p.lng,name:lfText(p.name,150)})),guestName:guest,businessNote:lfText(b.businessNote,150)}}
export function providerReadiness(env){return [
 {id:'realtime',name:'المزامنة اللحظية',provider:'Ably',ready:realtimeReady(env),needs:['ABLY_API_KEY']},
 {id:'sms',name:'التحقق التلقائي SMS',provider:'Authentica',ready:authenticaReady(env),needs:['AUTHENTICA_API_KEY','AUTHENTICA_TEMPLATE_ID']},
 {id:'payments',name:'البطاقات ومدى والاسترداد',provider:'Moyasar',ready:env.MOYASAR_ENABLED==='true'&&!!env.MOYASAR_SECRET_KEY?.startsWith('sk_live_')&&!!env.MOYASAR_PUBLIC_KEY?.startsWith('pk_live_'),needs:['MOYASAR_ENABLED','MOYASAR_SECRET_KEY','MOYASAR_PUBLIC_KEY']},
 {id:'applepay',name:'Apple Pay',provider:'Moyasar',ready:env.MOYASAR_ENABLED==='true'&&env.APPLE_PAY_ENABLED==='true'&&!!env.MOYASAR_SECRET_KEY?.startsWith('sk_live_')&&!!env.MOYASAR_PUBLIC_KEY?.startsWith('pk_live_'),needs:['APPLE_PAY_ENABLED','merchant domain verification']},
 {id:'traffic',name:'مسارات مع الزحام',provider:'TomTom Routing / Search / Maps',ready:env.TOMTOM_ENABLED==='true'&&!!env.TOMTOM_API_KEY,needs:['TOMTOM_ENABLED','TOMTOM_API_KEY','TOMTOM_MAPS_BROWSER_KEY']},
 {id:'masked_calls',name:'اتصال يحمي رقم الطرفين',provider:'Twilio Proxy',ready:!!(env.TWILIO_ACCOUNT_SID&&env.TWILIO_AUTH_TOKEN&&env.TWILIO_PROXY_SERVICE_SID),needs:['TWILIO_PROXY_SERVICE_SID','proxy phone number pool']},
 {id:'native_push',name:'إشعارات التطبيق الأصلي',provider:'FCM / APNs',ready:env.NATIVE_PUSH_ENABLED==='true'&&!!env.FCM_SERVICE_ACCOUNT_JSON,needs:['Firebase / Apple credentials','signed native device build and delivery test']},
 {id:'payouts',name:'تحويل الأرباح البنكي الآلي',provider:'حساب تحويلات تجاري',ready:false,needs:['payout merchant agreement','bank integration and settlement acceptance']},
 {id:'jobs',name:'تشغيل الحجوزات في موعدها',provider:'Cloudflare Cron / external scheduler',ready:env.SCHEDULER_ENABLED==='true',needs:['SCHEDULER_ENABLED','Cloudflare Cron Trigger']}
 ].map(x=>({...x,state:x.ready?'configured':'awaiting_activation',tested:false}))}
async function lfTrip(env,role,owner,id){const t=await env.DB.prepare('SELECT t.*,c.method,c.discount_halalas,q.category FROM trips t LEFT JOIN trip_commerce c ON c.trip_id=t.id LEFT JOIN ride_quotes q ON q.id=c.quote_id WHERE t.id=? AND t.is_demo=0').bind(lfText(id,100)).first();if(!t||(role==='rider'?t.rider_id!==owner:t.driver_id!==owner))throw Error('الرحلة ليست مرتبطة بحسابك');return t}
async function lfRate(env,owner,kind,max=30){const r=await env.DB.prepare('INSERT INTO access_rate_limits VALUES(?,1) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n').bind('launch:'+kind+':'+owner+':'+Math.floor(Date.now()/60000)).first();if(r.n>max)throw Error('طلبات كثيرة. انتظر دقيقة')}
function receiptDate(value){const at=typeof value==='string'?Date.parse(value):NaN;return Number.isFinite(at)?new Date(at).toISOString():null}
function receiptPoint(raw){
 let point;try{point=JSON.parse(raw)}catch{throw Error('تعذر قراءة بيانات مواقع الرحلة في الإيصال')}
 if(!point||typeof point!=='object'||Array.isArray(point))throw Error('تعذر قراءة بيانات مواقع الرحلة في الإيصال');
 const coordinates=Number.isFinite(point.lat)&&Number.isFinite(point.lng)&&Math.abs(point.lat)<=90&&Math.abs(point.lng)<=180?{lat:point.lat,lng:point.lng}:{};
 return {name:lfText(point.name,150),area:lfText(point.area,150),...coordinates};
}
async function tripReceipt(env,role,t){
 if(!['rider','captain'].includes(role))throw Error('غير مسموح');
 if(t.status!=='completed')throw Error('إيصال الرحلة متاح بعد اكتمالها');
 const fare=t.fare_halalas,discount=t.discount_halalas??0;
 if(!Number.isSafeInteger(fare)||fare<0||!Number.isSafeInteger(discount)||discount<0||discount>fare)throw Error('مبالغ الرحلة غير صحيحة. راجع الدعم قبل إصدار الإيصال');
 let commission;
 if(role==='captain'){
  if(!Number.isSafeInteger(t.commission_bps)||t.commission_bps<0||t.commission_bps>10000)throw Error('عمولة الرحلة غير صحيحة. راجع الدعم قبل إصدار الإيصال');
  commission=Number((BigInt(fare)*BigInt(t.commission_bps)+5000n)/10000n);
 }
 const pickup=receiptPoint(t.pickup_json),destination=receiptPoint(t.destination_json);
 const completion=await env.DB.prepare("SELECT created_at FROM trip_settlements WHERE trip_id=? AND operation='complete'").bind(t.id).first();
 // Keep an existing receipt immutable; new identities use the entire trip ID
 // as hash input instead of a shared truncated prefix. Other uniqueness errors
 // fail explicitly rather than returning an unnumbered receipt.
 const number='MW-'+(await tokenHash('trip-receipt:'+t.id)).slice(0,32).toUpperCase();
 try{await env.DB.prepare('INSERT INTO trip_receipts(trip_id,receipt_number,created_at) VALUES(?,?,?) ON CONFLICT(trip_id) DO NOTHING').bind(t.id,number,lfNow()).run()}catch{throw Error('تعذر تجهيز إيصال الرحلة. أعد المحاولة لاحقًا')}
 const saved=await env.DB.prepare('SELECT receipt_number,created_at FROM trip_receipts WHERE trip_id=?').bind(t.id).first();
 if(!saved?.receipt_number)throw Error('تعذر تجهيز إيصال الرحلة. أعد المحاولة لاحقًا');
 const total=fare-discount;
 return {receipt:{...saved,tripId:t.id,tripStatus:'completed',tripCreatedAt:receiptDate(t.created_at),tripCompletedAt:receiptDate(completion?.created_at)||receiptDate(t.updated_at),currency:'SAR',pickup,destination,fare,discount,total,
  // Compatibility field: paid has historically meant the net trip total. The
  // separate paymentStatus reports collection state without changing payment.
  paid:total,paymentStatus:t.payment_status,method:t.method,category:t.category,commission,
  merchant:{name:env.MERCHANT_LEGAL_NAME||'مشوار',taxNumber:env.MERCHANT_VAT_NUMBER||null,license:env.MERCHANT_LICENSE_NUMBER||null},taxInvoice:false,note:'إيصال مشوار، وليس فاتورة ضريبية إلكترونية معتمدة.'}};
}
export async function launchAction(env,role,owner,b,ctx){const action=String(b.action||'').replace(/^live_/,'');
 if(action==='capabilities')return {features:providerReadiness(env),emergencyPhone:'911',emergencyRegion:'الرياض',safetyStaffed:env.SAFETY_STAFFED==='true',schedulerConfigured:env.SCHEDULER_ENABLED==='true'};
 if(action==='realtime_token')return realtimeToken(env,role,owner);
 if(action==='contacts'){if(b.save){const name=lfText(b.name,80),phone=String(b.phone||'').replace(/[\s-]/g,'');if(name.length<2||!/^\+?[0-9]{8,15}$/.test(phone))throw Error('راجع اسم جهة الاتصال ورقمها');const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM trusted_contacts WHERE role=? AND owner_id=?').bind(role,owner).first();if(count.n>=5)throw Error('الحد الأقصى خمس جهات موثوقة');await env.DB.prepare('INSERT INTO trusted_contacts VALUES(?,?,?,?,?,?) ON CONFLICT(role,owner_id,phone) DO UPDATE SET name=excluded.name').bind(crypto.randomUUID(),role,owner,name,phone,lfNow()).run()}if(b.remove)await env.DB.prepare('DELETE FROM trusted_contacts WHERE id=? AND role=? AND owner_id=?').bind(lfText(b.remove,100),role,owner).run();return {items:(await env.DB.prepare('SELECT id,name,phone FROM trusted_contacts WHERE role=? AND owner_id=? ORDER BY created_at').bind(role,owner).all()).results}}
 if(action==='cases'){return {items:(await env.DB.prepare('SELECT id,trip_id,kind,description,status,created_at,updated_at FROM service_cases WHERE role=? AND owner_id=? ORDER BY created_at DESC LIMIT 100').bind(role,owner).all()).results}}
 if(action==='case_messages'){
  const c=await env.DB.prepare('SELECT * FROM service_cases WHERE id=? AND role=? AND owner_id=?').bind(lfText(b.caseId,100),role,owner).first();if(!c)throw Error('الطلب غير موجود');
  if(b.body){const text=lfText(b.body,2000);if(!text)throw Error('اكتب الرسالة');const requestId=clientRequestId(b);await lfRate(env,owner,'support');const inserted=await writeMessageOnce(env,'case',{contextId:c.id,role,senderId:owner,text,at:lfNow(),requestId});if(inserted){await env.DB.prepare('UPDATE service_cases SET updated_at=? WHERE id=?').bind(lfNow(),c.id).run();await logEvent(env,role,'support_message',owner,c.trip_id,{caseId:c.id})}}
  return {case:c,messages:(await env.DB.prepare('SELECT id,role,body,created_at FROM case_messages WHERE case_id=? ORDER BY id DESC LIMIT 100').bind(c.id).all()).results.reverse()}
 }
 if(action==='reservations'){if(role!=='rider')throw Error('حساب راكب مطلوب');return {schedulerConfigured:env.SCHEDULER_ENABLED==='true',items:(await env.DB.prepare('SELECT r.id,r.pickup_at,r.status,r.trip_id,r.error,q.pickup_json,q.destination_json,q.fare_halalas FROM reservations r JOIN ride_quotes q ON q.id=r.quote_id WHERE r.rider_id=? ORDER BY r.pickup_at DESC LIMIT 100').bind(owner).all()).results.map(x=>({...x,pickup:JSON.parse(x.pickup_json),destination:JSON.parse(x.destination_json),pickup_json:undefined,destination_json:undefined}))}}
 if(action==='reserve_cancel'){if(role!=='rider')throw Error('غير مسموح');const changed=await env.DB.prepare("UPDATE reservations SET status='cancelled',updated_at=? WHERE id=? AND rider_id=? AND status='scheduled'").bind(lfNow(),lfText(b.id,100),owner).run();if(!changed.meta?.changes)throw Error('الحجز بدأ توزيعه أو انتهى. ألغِ الرحلة من شاشتها إن كانت نشطة');await logEvent(env,role,'reservation_cancelled',owner,b.id);return {ok:true}}
 if(action==='reserve'){
  if(role!=='rider')throw Error('حساب راكب مطلوب');
  const pickupAt=Date.parse(b.pickupAt),quoteId=lfText(b.quoteId,100);
  if(!Number.isFinite(pickupAt)||!quoteId)throw Error('اختر موعدًا وعرض سعر صالحين');
  const pickupIso=new Date(pickupAt).toISOString();
  // A retry of the exact same confirmed offer and time returns its saved
  // reservation, including after an interrupted response or a concurrent tap.
  const id='res-'+await tokenHash(JSON.stringify(['reservation-v1',owner,quoteId,pickupIso]));
  const existing=()=>env.DB.prepare('SELECT r.id,r.pickup_at,r.status,q.fare_halalas FROM reservations r JOIN ride_quotes q ON q.id=r.quote_id WHERE r.id=? AND r.rider_id=?').bind(id,owner).first();
  const notice='محاولة توزيع قبل الموعد بعشر دقائق. لا يضمن الحجز وجود كابتن؛ يصلك تأكيد مستقل بعد القبول.';
  const receipt=(row,replayed)=>({ok:true,id:row.id,pickupAt:row.pickup_at,fare:row.fare_halalas,method:'cash',status:row.status,replayed,notice});
  const previous=await existing();
  if(previous)return receipt(previous,true);
  if(pickupAt<Date.now()+30*60000||pickupAt>Date.now()+7*86400000)throw Error('اختر موعدًا بعد ٣٠ دقيقة وحتى ٧ أيام');
  if(env.SCHEDULER_ENABLED!=='true')throw Error('الحجز المسبق ظاهر لكنه ينتظر تفعيل المجدول؛ لن نحفظ حجزًا بوعد غير قابل للتنفيذ');
  await lfRate(env,owner,'reserve',4);
  const q=await env.DB.prepare('SELECT * FROM ride_quotes WHERE id=? AND rider_id=? AND expires_at>?').bind(quoteId,owner,lfNow()).first();
  if(!q||q.coupon||q.discount_halalas||await env.DB.prepare('SELECT quote_id FROM negotiated_quotes WHERE quote_id=?').bind(q.id).first())throw Error('احسب سعرًا تلقائيًا جديدًا دون قسيمة أو تفاوض للحجز المسبق');
  const active=await env.DB.prepare("SELECT COUNT(*) AS n FROM reservations WHERE rider_id=? AND status IN ('scheduled','dispatching')").bind(owner).first();
  if(active.n>=3){const committed=await existing();if(committed)return receipt(committed,true);throw Error('الحد الأقصى ثلاثة حجوزات قادمة');}
  const quote=crypto.randomUUID(),at=lfNow();
  try{
   await env.DB.batch([
    env.DB.prepare('INSERT INTO ride_quotes(id,rider_id,pickup_json,destination_json,category,fare_halalas,discount_halalas,coupon,commission_bps,expires_at,route_json) VALUES(?,?,?,?,?,?,0,NULL,?,?,?)').bind(quote,owner,q.pickup_json,q.destination_json,q.category,q.fare_halalas,q.commission_bps,new Date(pickupAt+15*60000).toISOString(),q.route_json),
    env.DB.prepare('INSERT INTO quote_options(quote_id,stops_json,guest_name,business_note) SELECT ?,stops_json,guest_name,business_note FROM quote_options WHERE quote_id=?').bind(quote,q.id),
    env.DB.prepare('INSERT INTO reservations(id,rider_id,quote_id,pickup_at,dispatch_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(id,owner,quote,pickupIso,new Date(pickupAt-10*60000).toISOString(),at,at)
   ]);
  }catch(error){
   const committed=await existing();
   if(committed)return receipt(committed,true);
   throw error;
  }
  await logEvent(env,'rider','reservation_created',owner,id,{pickupAt:pickupIso});
  return receipt({id,pickup_at:pickupIso,fare_halalas:q.fare_halalas,status:'scheduled'},false);
 }

 if(action==='case_create'){
  const description=lfText(b.description,2000),kind=b.kind,requestId=clientRequestId(b),tripId=lfText(b.tripId,100)||null;
  if(!['lost_item','fare','driver_behavior','technical','other'].includes(kind)||description.length<10)throw Error('اختر نوع الطلب واكتب ١٠ أحرف على الأقل');
  if(tripId)await lfTrip(env,role,owner,tripId);
  else if(!['technical','other'].includes(kind))throw Error('اختر رحلة من سجل مشاويرك لهذا النوع من الدعم');
  const id=requestId?'case-'+await tokenHash(role+':'+owner+':'+requestId):crypto.randomUUID();
  const matches=row=>row&&row.role===role&&row.owner_id===owner&&row.trip_id===tripId&&row.kind===kind&&row.description===description;
  const existing=await env.DB.prepare('SELECT * FROM service_cases WHERE id=?').bind(id).first();
  if(existing){if(!matches(existing))throw requestConflict();return {ok:true,id,replayed:true}}
  await lfRate(env,owner,'case',3);const at=lfNow();
  const result=await env.DB.batch([
   env.DB.prepare('INSERT INTO service_cases(id,trip_id,role,owner_id,kind,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,tripId,role,owner,kind,description,at,at),
   env.DB.prepare('INSERT INTO case_messages(case_id,role,sender_id,body,created_at,client_request_id) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM service_cases WHERE id=? AND role=? AND owner_id=? AND kind=? AND description=? AND trip_id IS ?) AND NOT EXISTS(SELECT 1 FROM case_messages WHERE case_id=?)').bind(id,role,owner,description,at,requestId,id,role,owner,kind,description,tripId,id)
  ]);
  const saved=await env.DB.prepare('SELECT * FROM service_cases WHERE id=?').bind(id).first();if(!matches(saved))throw requestConflict();
  if(result[0]?.meta?.changes)await logEvent(env,role,'service_case_created',owner,tripId,{caseId:id,kind});
  return {ok:true,id,replayed:!result[0]?.meta?.changes};
 }
 const t=await lfTrip(env,role,owner,b.tripId);
 if(action==='share_create'){if(role!=='rider'||!['matching','arriving','arrived','riding'].includes(t.status))throw Error('المشاركة المباشرة متاحة لمالك رحلة نشطة');const token=lfRandom(),id=crypto.randomUUID(),expires=new Date(Date.now()+6*3600000).toISOString();await env.DB.batch([env.DB.prepare('UPDATE trip_shares SET revoked_at=? WHERE trip_id=? AND revoked_at IS NULL').bind(lfNow(),t.id),env.DB.prepare('INSERT INTO trip_shares VALUES(?,?,?,?,?,NULL,?)').bind(id,t.id,owner,await tokenHash(token),expires,lfNow())]);return {token,expiresAt:expires}}
 if(action==='share_revoke'){if(role!=='rider')throw Error('غير مسموح');await env.DB.prepare('UPDATE trip_shares SET revoked_at=? WHERE trip_id=? AND owner_id=?').bind(lfNow(),t.id,owner).run();return {ok:true}}
 if(action==='chat'){
  if(!t.driver_id||!['arriving','arrived','riding'].includes(t.status))throw Error('المحادثة متاحة بعد قبول الكابتن وحتى انتهاء الرحلة');
  if(b.body){const text=lfText(b.body,1000);if(!text)throw Error('اكتب رسالتك');await lfRate(env,owner,'chat',20);const inserted=await writeMessageOnce(env,'trip',{contextId:t.id,role,senderId:owner,text,at:lfNow(),requestId:clientRequestId(b)});if(inserted){await realtimeTrip(env,t.id,'chat');const dest=role==='rider'?{role:'captain',id:t.driver_id}:{role:'rider',id:t.rider_id};await notifyAccount(env,dest.role,dest.id,'رسالة في مشوارك','افتح محادثة الرحلة لقراءة الرسالة.',dest.role==='rider'?'/':'/dashboard',ctx).catch(()=>{})}}
  return {messages:(await env.DB.prepare('SELECT id,role,body,created_at FROM trip_messages WHERE trip_id=? AND id>? ORDER BY id LIMIT 100').bind(t.id,Math.max(0,Number(b.after)||0)).all()).results}
 }
 if(action==='incident'){const description=lfText(b.description,1000);if(description.length<3)throw Error('اكتب وصفًا مختصرًا لما يحدث');await lfRate(env,owner,'safety',2);const id=crypto.randomUUID(),at=lfNow();await env.DB.prepare('INSERT INTO safety_incidents(id,trip_id,role,owner_id,kind,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,t.id,role,owner,'urgent',description,at,at).run();await logEvent(env,role,'safety_incident',owner,t.id,{incidentId:id});return {ok:true,id,emergencyPhone:'911',notice:'تم تسجيل البلاغ. هذا لا يستدعي الطوارئ تلقائيًا ولا يضمن ردًا فوريًا؛ اتصل بـ٩١١ عند الخطر في الرياض.'}}
 if(action==='receipt')return tripReceipt(env,role,t);
 if(action==='masked_call')return lfMaskedCall(env,t,role);
 throw Error('وظيفة غير معروفة')}
export async function sharedTrip(env,token){
 if(!/^[a-f0-9]{64}$/.test(token||''))return lfJson({error:'رابط مشاركة الرحلة غير صالح'},404);
 const hash=await tokenHash(token),share=await env.DB.prepare('SELECT trip_id FROM trip_shares WHERE token_hash=? AND expires_at>? AND revoked_at IS NULL').bind(hash,lfNow()).first();
 if(!share)return lfJson({error:'رابط مشاركة الرحلة منتهي أو غير متاح'},404);
 const t=await env.DB.prepare("SELECT t.id,t.driver_id,t.is_demo,t.status,t.pickup_json,t.destination_json,a.vehicle_json,json_extract(a.personal_json,'$.name') AS driver,p.latitude AS driver_lat,p.longitude AS driver_lng,p.accuracy AS driver_accuracy,p.location_at AS driver_location_at FROM trips t LEFT JOIN captain_applications a ON a.id=t.driver_id LEFT JOIN captain_presence p ON p.application_id=t.driver_id WHERE t.id=?").bind(share.trip_id).first();
 if(!t||!['matching','arriving','arrived','riding'].includes(t.status))return lfJson({ended:true,status:t?.status||'ended'});
 const location=await captainLocationForTrip(env,t);
 const current=await env.DB.prepare('SELECT t.status,t.driver_id FROM trips t JOIN trip_shares s ON s.trip_id=t.id WHERE t.id=? AND s.token_hash=? AND s.expires_at>? AND s.revoked_at IS NULL').bind(t.id,hash,lfNow()).first();
 if(!current)return lfJson({error:'رابط مشاركة الرحلة منتهي أو غير متاح'},404);
 if(!['matching','arriving','arrived','riding'].includes(current.status))return lfJson({ended:true,status:current.status});
 const vehicle=t.vehicle_json?JSON.parse(t.vehicle_json):null;
 return lfJson({status:current.status,pickup:JSON.parse(t.pickup_json),destination:JSON.parse(t.destination_json),driver:t.driver?.split(' ')[0]||null,vehicle:vehicle?{make:vehicle.make,model:vehicle.model,color:vehicle.color,plate:vehicle.plate}:null,location:location&&current.driver_id===t.driver_id&&current.status===t.status?{lat:location.lat,lng:location.lng,accuracy:location.accuracy,at:location.at,fresh:location.fresh}:null});
}
async function lfMaskedCall(env,t,role){if(!['arriving','arrived','riding'].includes(t.status)||!t.driver_id)throw Error('الاتصال المحمي متاح في الرحلة النشطة بعد القبول');if(!env.TWILIO_PROXY_SERVICE_SID||!env.TWILIO_ACCOUNT_SID||!env.TWILIO_AUTH_TOKEN)throw Error('الاتصال المحمي ظاهر وينتظر تفعيل Twilio Proxy؛ استخدم المحادثة داخل مشوار');const r=await env.DB.prepare('SELECT phone FROM riders WHERE id=?').bind(t.rider_id).first(),c=await env.DB.prepare('SELECT phone FROM captain_applications WHERE id=?').bind(t.driver_id).first();const base='https://proxy.twilio.com/v1/Services/'+encodeURIComponent(env.TWILIO_PROXY_SERVICE_SID);const call=async(path,body)=>{const res=await maintenanceFetch(env,base+path,{method:'POST',headers:{Authorization:'Basic '+btoa(env.TWILIO_ACCOUNT_SID+':'+env.TWILIO_AUTH_TOKEN),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body),signal:AbortSignal.timeout(10000)});const d=await res.json();if(!res.ok)throw Error('تعذر تجهيز الاتصال المحمي لدى المزود');return d};const session=await call('/Sessions',{UniqueName:'mishwar-'+t.id+'-'+crypto.randomUUID(),Mode:'voice-only',Ttl:'600'});const a=await call('/Sessions/'+session.sid+'/Participants',{Identifier:r.phone}),b=await call('/Sessions/'+session.sid+'/Participants',{Identifier:c.phone});const number=role==='rider'?b.proxy_identifier:a.proxy_identifier;if(!/^\+[0-9]{8,15}$/.test(number||''))throw Error('رقم الاتصال الوسيط غير متاح');return {phone:number,expiresIn:600}}
