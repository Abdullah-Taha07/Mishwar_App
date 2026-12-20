const by=s=>document.querySelector(s),escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let data=null,tab='requests',profileReturn='requests',busy=false,map=null,markers=[],toastTimer,polling=false,lastView='';
const money=n=>(Number(n||0)/100).toFixed(2)+' ر.س';const methods={cash:'نقدًا',wallet:'محفظة مشوار',card:'بطاقة',applepay:'Apple Pay',bank:'حساب بنكي',stc:'محفظة stc',barq:'محفظة برق'};
function toast(s){by('#driver-toast').textContent=s;by('#driver-toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>by('#driver-toast').classList.remove('show'),4000)}
let captainAuthBlocked=false;
function haltDriverForAuthorization(status){
  if(captainAuthBlocked)return;
  captainAuthBlocked=true;
  data=null;lastView='';
  const online=by('#online');
  if(online){online.disabled=true;online.textContent='تسجيل الدخول مطلوب';online.setAttribute('aria-checked','false')}
  const pill=by('.local-pill');
  if(pill)pill.textContent=status===401?'انتهت الجلسة':'الحساب غير مفعل أو غير مصرح';
  const nav=by('.driver-nav');if(nav)nav.hidden=true;
  const panel=by('#driver-panel');
  if(panel){panel.innerHTML='<section class="driver-auth-required" role="alert" style="padding:22px;line-height:1.9"><h2>يلزم تسجيل الدخول إلى كابتن مشوار</h2><p>'+ (status===401?'انتهت الجلسة أو تم تسجيل الدخول إلى الحساب من جهاز آخر.':'الطلب مرفوض. تحقق من توثيق الجوال وتفعيل الحساب ومصدر الاتصال.') +'</p><a class="primary" href="/launch?login=1#login" style="display:inline-block;padding:12px 20px">الذهاب إلى تسجيل الدخول</a></section>'}
  window.dispatchEvent(new Event('mishwar-captain-auth-required'));
  if(status===401&&typeof location!=='undefined')location.replace('/launch?login=1#login');
}
async function api(payload,options={}){
  if(captainAuthBlocked)throw Error('انتهت جلسة الكابتن؛ سجّل الدخول من جديد.');
  const r=await fetch('/api/driver',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),...(options.signal?{signal:options.signal}:{})});
  if(options.signal?.aborted)throw options.signal.reason;
  if(r.status===401||r.status===403){haltDriverForAuthorization(r.status);throw Error('انتهت الجلسة أو لم يعد الحساب مخولًا. سجّل الدخول من جديد.');}
  let d;
  try{d=await r.json()}catch{throw Error('استجابة الخادم ليست JSON صالحة.');}
  if(options.signal?.aborted)throw options.signal.reason;
  if(captainAuthBlocked)throw Error('انتهت جلسة الكابتن؛ سجّل الدخول من جديد.');
  if(!r.ok)throw Error(d.error||'تعذر تنفيذ العملية');
  return d;
}
let lastFullSync=0,changeRevision=0,refreshQueued=false,availabilitySaving=false;
// Bound status reads only. Captain actions are sent once and are never
// replayed as a side effect of a slow or disconnected status connection.
async function readDriverStatus(action){
 const controller=new AbortController();
 let timer;
 const deadline=new Promise((_,reject)=>{
  timer=setTimeout(()=>{
   const error=Error('تأخر تحديث الطلبات. سنحاول جلب الحالة مرة أخرى.');
   error.name='TimeoutError';reject(error);controller.abort(error);
  },10000);
 });
 try{return await Promise.race([api({action},{signal:controller.signal}),deadline]);}
 finally{clearTimeout(timer);}
}

async function refresh(force=false){if(captainAuthBlocked)return;if(polling||busy){if(force)refreshQueued=true;return}polling=true;const revision=changeRevision;try{const full=force||!data||Date.now()-lastFullSync>15000;const next=await readDriverStatus(full?'session':'watch');if(revision!==changeRevision)return;if(full){data={...next,walletBalance:next.wallet.balance};lastFullSync=Date.now()}else{const changed=data.current?.id!==next.current?.id||data.current?.status!==next.current?.status||data.wallet.balance!==next.walletBalance;data={...data,...next,wallet:{...data.wallet,balance:next.walletBalance}};if(changed){lastFullSync=0;window.invalidateDriverHistory?.()}}window.syncCaptainGPS?.();window.syncDriverOffers?.(data.requests);window.updateCaptainLiveMap?.(data.current);const nextView=JSON.stringify({...data,current:data.current?Object.fromEntries(Object.entries(data.current).filter(([k])=>!k.startsWith('driver_'))):null});if(nextView!==lastView){lastView=nextView;if(window.mishwarIsDraggingSheet?.())window.mishwarDriverRenderPending=true;else render()}}catch(e){if(!captainAuthBlocked&&navigator.onLine)toast(e.message)}finally{polling=false;if(refreshQueued&&!busy){refreshQueued=false;queueMicrotask(()=>refresh(true))}}}
async function change(payload){if(captainAuthBlocked||busy)return false;busy=true;changeRevision++;try{
 const result=await api(payload);if(payload.action==='available'&&data){data.available=result.available===true;window.syncCaptainGPS?.();render();}
 lastFullSync=0;window.invalidateDriverHistory?.();toast(payload.action==='available'?(result.available?'أنت متاح الآن لاستقبال الطلبات':'تم إيقاف استقبال الطلبات'):'تم تحديث البيانات');
 return true;
} catch(e){toast(e.message);if(payload.action==='available')lastFullSync=0;return false;}finally{busy=false;await refresh(true)}}
async function acceptCaptainOffer(tripId){
 if(!tripId||busy||captainAuthBlocked||tab!=='requests')return;
 const accepted=await change({action:'accept',tripId});
 if(!accepted||captainAuthBlocked||data?.current?.id!==tripId||tab!=='requests')return;
 tab='trip';
 render();
}
function openCaptainCancellation(){
 const tripId=data?.current?.id;
 const cancellable=()=>data?.current?.id===tripId&&['arriving','arrived'].includes(data.current.status);
 if(!tripId||captainAuthBlocked||busy||!cancellable())return;
 window.showTripCancellation('captain',async ({reason,detail})=>{
  if(captainAuthBlocked)throw Error('انتهت جلسة الكابتن؛ سجّل الدخول من جديد.');
  if(busy)throw Error('انتظر اكتمال العملية الحالية.');
  if(!cancellable())throw Error('تغيّرت الرحلة أو حالتها. ارجع وتحقق من الرحلة الحالية.');
  busy=true;
  changeRevision++;
  try{
   await api({action:'cancel',tripId,reason,detail});
   lastFullSync=0;
   window.invalidateDriverHistory?.();
  }finally{
   busy=false;
   void refresh(true);
  }
 });
}
// The in-app marker and external navigation use the same active waypoint.
function captainNavigationTarget(t){
 if(!t||!['arriving','arrived','riding'].includes(t.status))return null;
 const stops=t.stopProgress?.stops;
 const stop=t.status==='riding'&&Array.isArray(stops)?stops.find(s=>['pending','arrived'].includes(s?.status)):null;
 const point=t.status==='riding'?(stop?stop.point:t.destination):t.pickup;
 if(!point||!Number.isFinite(point.lat)||!Number.isFinite(point.lng)||Math.abs(point.lat)>90||Math.abs(point.lng)>180)return null;
 return {point,label:t.status!=='riding'?'نقطة التقاء الراكب':stop?'المحطة التالية':'الوجهة النهائية',action:t.status!=='riding'?'التوجه إلى الراكب عبر Google Maps':stop?'التوجه إلى المحطة التالية عبر Google Maps':'التوجه إلى الوجهة عبر Google Maps'};
}
function navigationLink(t){
 const target=captainNavigationTarget(t);if(!target)return '';
 const p=target.point;
 return `<a class="driver-navigation" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.lat+','+p.lng)}&travelmode=driving&dir_action=navigate" target="_blank" rel="noopener noreferrer">↗ ${target.action}</a>`;
}
const destinationText=(ar,en)=>window.MishwarLang?.get()==='en'?en:ar;
let cashConfirmationTrip=null,cashConfirmationAmount=null;
function normalizeTripStartPin(value){
 return String(value??'').trim().replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c<='٩'?0x660:0x6f0)));
}
function submitTripStatus(status){
 const current=data?.current;
 if(!current||busy||captainAuthBlocked)return;
 let pin;
 if(status==='riding'&&current.pinRequired){
  const input=by('#trip-start-pin');
  pin=normalizeTripStartPin(input?.value);
  if(!/^[0-9]{4}$/.test(pin)){
   toast('أدخل رمز بدء الرحلة المكوّن من أربعة أرقام من الراكب.');
   input?.focus();
   return;
  }
 }
 return change({action:'trip_status',tripId:current.id,status,cashReceived:by('#cash-received')?.checked===true,
  cashAmount:current.cash_due_halalas,destinationRevision:current.destinationRevision||null,...(pin?{pin}:{})});
}
function destinationChangeCard(t){
 const c=t.destinationChange;if(!c||['quoted','unavailable'].includes(c.status))return '';
 const pending=c.status==='pending'&&['arriving','arrived','riding'].includes(t.status),fresh=Date.parse(c.expiresAt)>Date.now();
 const price=n=>(Number(n)/100).toFixed(2)+' '+destinationText('ر.س','SAR');
 const labels={pending:destinationText('طلب تغيير وجهة من الراكب','Rider requested a destination change'),accepted:destinationText('تمت الموافقة وتحديث الوجهة والأجرة','Accepted: destination and fare updated'),rejected:destinationText('تم رفض طلب تغيير الوجهة','Destination request rejected'),withdrawn:destinationText('سحب الراكب طلب تغيير الوجهة','The rider withdrew the destination request'),expired:destinationText('انتهت صلاحية طلب الوجهة','Destination request expired'),invalidated:destinationText('طلب الوجهة لم يعد صالحًا بعد تغير الرحلة','Destination request invalidated by a trip change')};
 return `<section class="arrival-note" data-no-translate><h3>${escapeHtml(labels[c.status]||'')}</h3><p>${escapeHtml(c.destination?.name||'')}</p>${pending?`<p>${destinationText('الأجرة الحالية','Current fare')}: ${price(c.oldFare)}<br>${destinationText('الأجرة الجديدة','New fare')}: ${price(c.newFare)}<br>${destinationText('فرق الأجرة','Fare difference')}: ${c.fareDifference>0?'+':''}${price(c.fareDifference)}<br>${destinationText('المطلوب نقدًا بعد الموافقة','Cash due after approval')}: ${price(c.newCashDue)}</p><p>${destinationText('وافق الراكب على المبلغ الكامل للمسار من الانطلاق الأصلي إلى الوجهة الجديدة، وليس على سعر المسافة المتبقية. لا يتغير المشوار دون موافقتك الصريحة.','The rider agreed to the full route total from the original pickup to the new destination, not a remaining-distance fare. The trip changes only with your explicit acceptance.')}</p><div class="action-pair"><button class="primary" data-destination-decision="accept" data-destination-change="${escapeHtml(c.id)}" data-destination-trip="${escapeHtml(t.id)}" ${busy||!fresh?'disabled':''}>${destinationText('قبول الوجهة والأجرة','Accept destination and fare')}</button><button class="secondary" data-destination-decision="reject" data-destination-change="${escapeHtml(c.id)}" data-destination-trip="${escapeHtml(t.id)}" ${busy?'disabled':''}>${destinationText('رفض التغيير','Reject change')}</button></div>${!fresh?`<p>${destinationText('انتهت المهلة؛ انتظر تحديث حالة الطلب.','Expired. Waiting for the request status to refresh.')}</p>`:''}`:''}</section>`;
}
function stopProgressCard(t){
 const p=t.stopProgress;if(!p?.stops?.length)return '';
 const labels={pending:'بانتظار الوصول',arrived:'بانتظار مغادرة المحطة',departed:'تمت المغادرة'};
 return '<section class="arrival-note" aria-label="محطات المشوار"><h3>محطات المشوار</h3>'+p.stops.map(s=>{
  const next=t.status==='riding'&&p.nextIndex===s.index;
  const phase=s.status==='pending'?'arrived':s.status==='arrived'?'departed':null;
  const button=next&&phase;
  return '<p><b>المحطة '+(s.index+1)+': '+escapeHtml(s.point.name)+'</b> — '+labels[s.status]+(s.arrivedAt?' · '+Math.floor((s.waitSeconds||0)/60)+' دقيقة انتظار':'')+'</p>'+(button?'<button class="secondary" data-stop-action="'+phase+'" data-stop-index="'+s.index+'" data-stop-trip="'+escapeHtml(t.id)+'" '+(busy?'disabled':'')+'>'+(phase==='arrived'?'تأكيد الوصول للمحطة':'تأكيد مغادرة المحطة')+'</button>':'');
 }).join('')+'<p>تسجيل المحطات لا يغير الأجرة المتفق عليها.</p></section>';
}
function route(t){return `<div class="driver-route"><div><i></i><span><small>الانطلاق</small><strong>${escapeHtml(t.pickup.name)}</strong></span></div><div><i></i><span><small>الوجهة</small><strong>${escapeHtml(t.destination.name)}</strong></span></div></div>`+stopProgressCard(t)}

function captainTripScreen(t){
 const phase={arriving:0,arrived:1,riding:2}[t.status]??0;
 const steps=['الوصول للراكب','بدء المشوار','إنهاء المشوار'];
 const status=({arriving:'في الطريق للراكب',arrived:'بانتظار ركوب الراكب',riding:'الرحلة جارية'})[t.status];
 const category=({economy:'اقتصادية',comfort:'مريحة',vip:'VIP'})[t.category]||'اقتصادية';
 const action=t.status==='arriving'?'<button class="primary" data-status="arrived">وصلت لنقطة الانطلاق</button>':t.status==='arrived'?(t.pinRequired?'<label class="driver-pin-label">رمز بدء الرحلة من الراكب<input id="trip-start-pin" inputmode="numeric" pattern="[0-9٠-٩۰-۹]{4}" maxlength="4" placeholder="••••" autocomplete="off" dir="ltr"></label>':'')+'<button class="primary" data-status="riding">بدء الرحلة</button>':(t.method==='cash'?'<label class="cash-confirm"><input type="checkbox" id="cash-received">أؤكد استلام '+money(t.cash_due_halalas)+' نقدًا من الراكب</label>':'')+'<button class="primary" data-status="completed" '+(t.stopProgress&&!t.stopProgress.allDeparted?'disabled':'')+'>إنهاء الرحلة وتسجيل المستحقات</button>'+(t.stopProgress&&!t.stopProgress.allDeparted?'<p class="hint">أكمل الوصول والمغادرة لكل محطات المشوار قبل إنهاء الرحلة.</p>':'');
 return '<section class="captain-trip-overview"><div class="panel-title"><h1>'+status+'</h1><span class="status">'+category+'</span></div><ol class="captain-trip-steps" aria-label="خطوات المشوار">'+steps.map((step,index)=>'<li'+(index===phase?' aria-current="step"':'')+'>'+escapeHtml(step)+'</li>').join('')+'<div class="captain-trip-total"><div><strong>'+escapeHtml(t.rider_name||'راكب مسجل')+'</strong><small>'+escapeHtml(methods[t.method]||t.method)+'</small></div><div><small>'+(t.method==='cash'?'المطلوب نقدًا':'أجرة المشوار')+'</small><strong dir="auto">'+money(t.method==='cash'?t.cash_due_halalas:t.fare_halalas)+'</strong></div></div></section>'+route(t)+destinationChangeCard(t)+navigationLink(t)+'<div class="launch-trip-tools captain-trip-contact"><button data-launch="chat" data-trip-id="'+escapeHtml(t.id)+'">محادثة الراكب</button><button data-launch="call" data-trip-id="'+escapeHtml(t.id)+'">اتصال محمي</button><button data-launch="safety" data-trip-id="'+escapeHtml(t.id)+'">الأمان</button></div>'+(t.arrivalNote?'<p class="trip-note"><b>ملاحظة الوصول</b><br>'+escapeHtml(t.arrivalNote)+'</p>':'')+'<details class="captain-trip-details" data-persist="trip-details-'+escapeHtml(t.id)+'"><summary>تفاصيل الراكب والأجرة</summary><div class="captain-detail-body">'+(t.rider_phone?'<div class="trip-tools"><a href="tel:'+escapeHtml(t.rider_phone)+'">اتصال بالراكب</a></div>':'')+'<p>الفئة: '+category+'<br>إجمالي الأجرة '+money(t.fare_halalas)+(t.discount_halalas?'<br>خصم ممول من التطبيق '+money(t.discount_halalas):'')+'<br>'+(t.method==='cash'?'المبلغ المطلوب نقدًا: '+money(t.cash_due_halalas):'المبلغ محجوز إلكترونيًا')+'</p></div></details>'+(['arriving','arrived'].includes(t.status)?'<button class="recovery-link" data-driver-cancel>إلغاء المشوار</button>':'')+'<div class="captain-next-action">'+action+'</div>';
}

function render(){if(!data)return;by('#online').textContent=data.suspended?'الحساب معلق':data.available?'متاح للطلبات':'غير متاح';by('#online').setAttribute('aria-checked',String(data.available));by('#online').disabled=availabilitySaving||!!data.suspended||data.wallet.balance<0;const bottomActive=tab==='requests'?'requests':['trips','trip','wallet','history'].includes(tab)?'trips':'more';document.querySelectorAll('.driver-nav [data-tab]').forEach(b=>{const active=b.dataset.tab===bottomActive;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});document.body.classList.toggle('driver-fullpage',tab!=='requests');document.body.dataset.driverTab=tab;const panel=by('#driver-panel'),t=data.current;panel.dataset.motionKey=tab+':'+(t?.status||'idle')+':'+(tab==='requests'&&!t?data.requests.length:'');const notice=data.suspended?`<p class="arrival-note">الحساب معلق: ${escapeHtml(data.reason)}. لا يمكن قبول طلبات أو طلب سحب جديد. يمكنك إكمال الرحلة المسندة.</p>`:'';let body='';
 if(tab==='requests')body=t?`<div class="panel-title"><h1>لديك رحلة نشطة</h1></div><p class="arrival-note">الفئة: ${({economy:'اقتصادية',comfort:'مريحة',vip:'VIP'})[t.category]||'اقتصادية'}</p>${route(t)}${destinationChangeCard(t)}<button class="primary" data-tab="trip">متابعة الرحلة</button>`:data.requests.length?`<div class="driver-offer-heading"><button class="driver-sheet-handle" data-driver-sheet aria-label="رفع أو تنزيل الطلب"><span></span></button></div><div class="panel-title"><h1>طلبات متاحة</h1><span class="status">${data.requests.length} طلب</span></div>${data.requests.map(r=>`<article class="live-offer"><div class="offer-countdown"><strong data-offer-clock="${escapeHtml(r.offerExpiresAt||r.matchingExpiresAt)}">60</strong><span>ثانية للرد على الطلب</span></div><p class="arrival-note">الفئة: ${({economy:'اقتصادية',comfort:'مريحة',vip:'VIP'})[r.category]||'اقتصادية'}</p>${route(r)}<p class="offer-road">${r.route?(r.route.distanceMeters/1000).toFixed(1)+' كم · '+Math.ceil(r.route.durationSeconds/60)+' دقيقة تقريبًا':''}</p>${r.negotiation?'<span class="negotiation-label">تسعيرتي · عرض الراكب</span>':''}<div class="fare"><span>${escapeHtml(r.rider_name)} · ${methods[r.method]}</span><strong>${money(r.fare_halalas)}</strong></div><button class="primary" data-accept="${r.id}" ${busy?'disabled':''}>قبول المشوار</button>${r.negotiation?`<button class="counter-button" data-counter-trip="${r.id}" data-counter-min="${r.fare_halalas}">اقتراح سعر أعلى</button>${r.negotiation.counters?.length?'<p class="hint">تم إرسال عرضك. بانتظار موافقة الراكب خلال الوقت المتبقي.</p>':''}`:''}<button class="decline-offer" data-decline-offer="${r.id}">تخطي الطلب</button></article>`).join('')}`:`<div class="welcome"><span class="welcome-icon">◎</span><h1>حياك ${escapeHtml(data.captain.name.split(' ')[0])}</h1><p>${data.available?'بانتظار طلب من تطبيق الراكب. الطلبات متصلة بالخادم وتُحدّث تلقائيًا.':'فعّل التوفر من أعلى الشاشة لاستقبال الطلبات.'}</p></div>`;
 if(tab==='trip')body=t?captainTripScreen(t):'<div class="welcome"><h1>لا توجد رحلة نشطة</h1><p>ستظهر تفاصيل الرحلة بعد قبولها.</p><button class="primary" data-tab="requests">الطلبات</button></div>';
 if(tab==='trips')body=`<div class="panel-title"><h1>الرحلات</h1><span class="status">حالة الرحلات من الخادم</span></div><button type="button" class="mw-wallet-card" data-tab="wallet" aria-label="رصيد المحفظة ${money(data.wallet.balance)}، افتح تفاصيل المحفظة"><span class="mw-wallet-label">رصيد المحفظة</span><strong dir="ltr">${money(data.wallet.balance)}</strong><span class="mw-wallet-hint">اضغط لفتح تفاصيل المحفظة <span aria-hidden="true">‹</span></span></button><section class="mw-trip-links"><h2>رحلاتي</h2>${t?`<div class="mw-trip-item"><strong>رحلة نشطة</strong><small>${escapeHtml(t.destination?.name||'تابع تفاصيل المشوار')}</small><button type="button" class="primary" data-tab="trip">متابعة الرحلة</button></div>`:'<p class="hint">لا توجد رحلة نشطة حاليًا.</p>'}<button type="button" class="mw-more-link" data-tab="history"><span>سجل الرحلات السابقة والإيصالات والتقييمات</span><span aria-hidden="true">‹</span></button></section>`;
 if(tab==='more')body=`<div class="panel-title"><h1>المزيد</h1></div><div class="mw-more-list"><button type="button" class="mw-more-link" data-notification-settings>الإشعارات <span aria-hidden="true">‹</span></button><button type="button" class="mw-more-link" data-launch="renewals">تحديث المستندات <span aria-hidden="true">‹</span></button><button type="button" class="mw-more-link" data-launch="contacts">جهات موثوقة <span aria-hidden="true">‹</span></button><button type="button" class="mw-more-link" data-launch="cases">الدعم والمفقودات <span aria-hidden="true">‹</span></button><button type="button" class="mw-more-link" data-launch="readiness">حالة الخدمات <span aria-hidden="true">‹</span></button><button type="button" class="mw-more-link" data-account-settings>إعدادات الحساب والأمان <span aria-hidden="true">‹</span></button><button type="button" class="mw-more-link mw-logout" data-captain-logout>تسجيل الخروج <span aria-hidden="true">‹</span></button></div>`;
 if(tab==='wallet')body=`<div class="panel-title"><h1>محفظة الكابتن</h1><span class="status">سجل الخادم</span></div><div class="summary"><div><strong>${money(data.wallet.balance)}</strong><span>الرصيد الصافي ${data.wallet.balance<0?'· عمولات مستحقة':'المتاح لطلبات السحب'}</span></div></div><p class="hint">النقد الذي تستلمه من الراكب ليس رصيدًا للسحب. تُخصم منه عمولة التطبيق في السجل، وقد ينتج رصيد مستحق عليك. التحويلات هنا طلبات مراجعة، وليست تحويلًا آليًا.</p><section class="wallet-funding" aria-label="شحن وسداد المحفظة"><button class="primary" data-driver-topup>＋ شحن المحفظة</button>${data.wallet.balance<0?`<button class="wallet-settle" data-driver-topup="settle">سداد العمولة المستحقة · ${money(-data.wallet.balance)}</button>`:''}</section><section class="wallet-withdrawal" aria-label="سحب الأرباح"><div class="action-pair"><button class="primary" data-wallet-form="withdraw" ${data.suspended||data.wallet.balance<5000?'disabled':''}>طلب سحب الأرباح</button><button class="secondary" data-wallet-form="destination">إضافة وسيلة استلام</button></div><p class="hint">${data.wallet.balance<5000?'يتاح طلب السحب عندما يبلغ رصيدك ٥٠ ريالًا على الأقل.':'اختر وسيلة استلام راجعتها الإدارة لطلب سحب أرباحك.'}</p></section><div id="wallet-form"></div><h3>وسائل استلام الأرباح</h3>${data.destinations.length?data.destinations.map(d=>`<div class="arrival-note">${methods[d.method]} · ${escapeHtml(d.holder_name)}<br><span dir="ltr">•••• ${escapeHtml(d.account_value.slice(-4))}</span> · ${d.verified?'راجعتها الإدارة':'بانتظار مراجعة الملكية'}</div>`).join(''):'<p class="hint">أضف حسابك البنكي أو محفظة stc أو برق لتراجعه الإدارة.</p>'}<h3>طلبات السحب</h3>${data.withdrawals.map(w=>`<div class="arrival-note">${money(w.amount_halalas)} · ${({pending:'بانتظار المراجعة',paid:'سُجل تنفيذ التحويل',rejected:'مرفوض'})[w.status]}${w.reason?'<br>'+escapeHtml(w.reason):''}</div>`).join('')||'<p class="hint">لا توجد طلبات سحب.</p>'}<h3>سجل المحفظة</h3>${data.wallet.entries.map(e=>`<div class="wallet-line"><span>${escapeHtml(({recharge_card:'بطاقة شحن',captain_topup:'شحن رصيد مؤكد',manual_deposit:'سداد موثّق لدى الإدارة',trip_settled:'تسوية رحلة',withdrawal_hold:'حجز طلب سحب',withdrawal_rejected:'إعادة مبلغ السحب',ride_hold:'حجز رحلة'})[e.kind]||e.kind)}</span><b dir="ltr">${e.amount_halalas>0?'+':''}${money(e.amount_halalas)}</b></div>`).join('')||'<p class="hint">لا توجد قيود مالية بعد.</p>'}`;
 if(tab==='profile')body=`<div class="panel-title"><h1>حسابي</h1><span class="status">مفعّل${data.suspended?' · معلق تشغيليًا':''}</span></div><details class="captain-account-accordion" data-persist="captain-info"><summary><span>البيانات الشخصية</span><span class="account-accordion-hint">اضغط لعرض البيانات</span><span class="account-accordion-arrow" aria-hidden="true">⌄</span></summary><div class="arrival-note">${escapeHtml(data.captain.name)}<br>الجوال: <span dir="ltr">${escapeHtml(data.captain.phone)}</span><br>البريد: ${escapeHtml(data.captain.email)}<br>الميلاد: ${escapeHtml(data.captain.personal.birthDate)}<br>الهوية / الإقامة: ••••••${escapeHtml(data.captain.personal.identityNumber.slice(-4))}</div></details><p class="hint">البيانات من طلب الانضمام المعتمد. تعديلات بيانات الهوية تحتاج مراجعة الإدارة.</p><p class="hint">الحساب معتمد ويمكنك التحكم في التوفر من أعلى الشاشة.</p><button class="profile-notifications" data-account-settings>⚙ إعدادات الحساب</button><button class="profile-notifications" data-notification-settings>إعدادات الإشعارات</button><button class="profile-notifications" data-launch="renewals">تحديث المستندات</button><button class="profile-notifications" data-launch="contacts">جهات موثوقة</button><button class="profile-notifications" data-launch="cases">متابعة طلبات الدعم</button><button class="profile-notifications" data-launch="readiness">حالة الخدمات</button><button class="profile-notifications" data-captain-logout>تسجيل الخروج</button>`;
 if(tab==='history')body='<div class="panel-title"><h1>سجل رحلاتي</h1></div><div id="driver-history-page"><p class="hint">جارٍ تحميل الرحلات…</p></div>';const cashChanged=cashConfirmationTrip!==t?.id||cashConfirmationAmount!==t?.cash_due_halalas;cashConfirmationTrip=t?.id;cashConfirmationAmount=t?.cash_due_halalas;const values=[...panel.querySelectorAll('input[id]')].map(el=>({id:el.id,value:el.value,checked:el.id==='cash-received'&&cashChanged?false:el.checked}));const opened=[...panel.querySelectorAll('details[open][data-persist]')].map(el=>el.dataset.persist);const oldScroll=panel.scrollTop;panel.innerHTML=(['requests','trip'].includes(tab)?'<button type="button" class="driver-grab" role="slider" aria-label="حجم لوحة الطلبات والرحلة" aria-orientation="vertical" aria-valuemin="10" aria-valuemax="90" aria-valuenow="35"><span></span></button>':'')+notice+(data.wallet.balance<0?'<p class="arrival-note">استقبال الطلبات متوقف: رصيدك بالسالب. سدّد أو اشحن المحفظة أولًا.</p>':'')+body;if(tab!=='requests'&&tab!=='trips'&&tab!=='more'){const back=tab==='profile'?profileReturn:['wallet','history','trip'].includes(tab)?'trips':'requests';panel.querySelector('.panel-title')?.insertAdjacentHTML('afterbegin',`<button class="driver-page-back" data-tab="${back}" aria-label="رجوع">→</button>`)}for(const saved of values){const input=document.getElementById(saved.id);if(input){input.value=saved.value;input.checked=saved.checked}}for(const key of opened){const el=[...panel.querySelectorAll('details[data-persist]')].find(item=>item.dataset.persist===key);if(el)el.open=true;}if(tab!=='history')panel.scrollTop=oldScroll;if(tab==='history')window.loadDriverHistoryPage?.();window.mishwarSyncSheetGrip?.();window.updateCaptainLiveMap?.(t);
}
by('#online').onclick=async()=>{
 const button=by('#online');if(!data||busy||availabilitySaving||data.suspended)return;
 availabilitySaving=true;button.disabled=true;button.setAttribute('aria-busy','true');button.textContent=data.available?'جارٍ إيقاف التوفر…':'جارٍ تحديد الموقع…';
 try{
  if(!data.available){
   const position=await window.startCaptainGPS();
   if(!data||captainAuthBlocked||data.suspended||busy||data.available||document.hidden)return;
   button.textContent='جارٍ تأكيد التوفر…';
   const confirmed=await change({action:'available',available:true,tripId:['arriving','arrived','riding'].includes(data.current?.status)?data.current.id:null,lat:position.lat,lng:position.lng,accuracy:position.accuracy,observedAt:position.observedAt,heading:position.heading,speed:position.speed});
   if(confirmed&&data?.available&&!captainAuthBlocked&&!document.hidden)Promise.resolve().then(()=>window.prepareDriverAlerts?.()).catch(()=>{});
  }else await change({action:'available',available:false});
 }
 catch(e){toast(e.message)}finally{availabilitySaving=false;button.removeAttribute('aria-busy');if(data)render()}
};document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-driver-cancel'))openCaptainCancellation();if(b.hasAttribute('data-captain-profile')){profileReturn=tab;tab='profile';render();by('#driver-panel').scrollTop=0;return}if(b.dataset.tab){tab=b.dataset.tab;render();by('#driver-panel').scrollTop=0}if(b.dataset.accept)void acceptCaptainOffer(b.dataset.accept);if(b.dataset.stopAction)change({action:'trip_stop',tripId:b.dataset.stopTrip,stopIndex:Number(b.dataset.stopIndex),phase:b.dataset.stopAction});if(b.dataset.destinationDecision)change({action:'destination_decide',tripId:b.dataset.destinationTrip,changeId:b.dataset.destinationChange,accept:b.dataset.destinationDecision==='accept'});if(b.dataset.status)void submitTripStatus(b.dataset.status);if(b.dataset.walletForm)walletForm(b.dataset.walletForm)});
function walletForm(kind){const target=by('#wallet-form');if(kind==='destination'){target.innerHTML=`<form class="driver-form" id="destination-form"><h3>وسيلة استلام الأرباح</h3><label>الوسيلة<select name="method"><option value="bank">حساب بنكي سعودي</option><option value="stc">محفظة stc</option><option value="barq">محفظة برق</option></select></label><label>اسم صاحب الحساب<input name="holderName" required minlength="6" maxlength="100" value="${escapeHtml(data.captain.name)}"></label><label>الآيبان أو رقم جوال المحفظة<input name="value" required dir="ltr" maxlength="40" placeholder="SA… أو 05…"></label><p class="hint">الإضافة لا تعني دعم تحويل تلقائي للمزود؛ تراجع الإدارة الملكية وتنفذ التسوية بالطريقة المتاحة.</p><button class="primary">إرسال للمراجعة</button></form>`;by('#destination-form').onsubmit=e=>{e.preventDefault();change({action:'destination',...Object.fromEntries(new FormData(e.target))})}}else{if(data.wallet.balance<5000||data.suspended){toast('السحب متاح للحساب غير المعلق برصيد ٥٠ ريالًا أو أكثر');return}const verified=data.destinations.filter(d=>d.verified);target.innerHTML=`<form class="driver-form" id="withdraw-form"><h3>طلب سحب</h3><label>وسيلة الاستلام<select name="destinationId" required><option value="">اختر وسيلة راجعتها الإدارة</option>${verified.map(d=>`<option value="${d.id}">${methods[d.method]} · •••• ${escapeHtml(d.account_value.slice(-4))}</option>`).join('')}</select></label><label>المبلغ بالريال<input name="amount" type="number" min="1" max="${Math.max(0,data.wallet.balance/100)}" step="0.01" required></label><p class="hint">يحجز المبلغ من رصيدك حتى مراجعة الطلب. التحويل الفعلي لا يحدث تلقائيًا.</p><button class="primary" ${data.suspended||!verified.length||data.wallet.balance<5000?'disabled':''}>إرسال طلب السحب</button></form>`;by('#withdraw-form').onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));change({action:'withdraw',requestId:crypto.randomUUID(),destinationId:f.destinationId,amount:Math.round(Number(f.amount)*100)})}}target.scrollIntoView({behavior:'smooth',block:'center'})}
if(typeof L!=='undefined'){map=L.map('driver-map',{zoomControl:false,inertia:true,zoomSnap:0.5,wheelDebounceTime:40}).setView([24.7136,46.6753],13);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{referrerPolicy:'strict-origin-when-cross-origin',maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);new ResizeObserver(()=>map.invalidateSize()).observe(by('.driver-map'))}by('#driver-location').onclick=()=>navigator.geolocation?.getCurrentPosition(p=>map?.setView([p.coords.latitude,p.coords.longitude],16),()=>toast('تعذر تحديد الموقع'));
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-captain-logout]');
  if(!button)return;
  button.disabled=true;
  try{
    const response=await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:'{}'});
    if(!response.ok)throw Error('تعذر تسجيل الخروج. تحقق من الاتصال وحاول مجددًا.');
    captainAuthBlocked=true;
    window.dispatchEvent(new Event('mishwar-captain-auth-required'));
    try{sessionStorage.removeItem('mishwar-captain-last-dashboard-hop')}catch{}
    location.replace('/launch?login=1#login');
  }catch(error){toast(error.message);button.disabled=false}
});
// After a stable authenticated dashboard, remove the temporary loop-guard key.
setTimeout(()=>{if(!captainAuthBlocked&&data){try{sessionStorage.removeItem('mishwar-captain-last-dashboard-hop')}catch{}}},30000);
function viewport(){document.documentElement.style.setProperty('--vh',(visualViewport?.height||innerHeight)+'px')}window.addEventListener('resize',viewport);window.visualViewport?.addEventListener('resize',viewport);viewport();refresh();let syncAt=0;setInterval(()=>{const delay=data?.available||data?.current?700:3000;if(!captainAuthBlocked&&!document.hidden&&navigator.onLine&&Date.now()-syncAt>=delay){syncAt=Date.now();refresh()}},350);window.addEventListener('online',()=>{refresh(true);window.publishCaptainLocation?.()});window.addEventListener('focus',()=>refresh());window.addEventListener('mishwar-realtime',()=>refresh(true));if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});
