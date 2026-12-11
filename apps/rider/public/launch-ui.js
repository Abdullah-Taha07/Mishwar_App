(()=>{const captain=!!document.querySelector('.driver-shell'),escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),price=n=>(Number(n)/100).toFixed(2)+' ر.س';
async function call(action,body={},options={}){
 const context=!captain?window.MishwarAccountContext:null,ticket=context?.capture();
 const assertOwner=()=>{if(ticket&&!context.isCurrent(ticket)){const error=Error('تغير الحساب أثناء الطلب.');error.name='AccountChangedError';throw error}};
 const r=await fetch(captain?'/api/driver':'/api/live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:captain?action:'live_'+action,...body}),...(options.signal?{signal:options.signal}:{})});
 assertOwner();const d=await r.json();assertOwner();
 if(!r.ok)throw Error(d.error||'تعذر تنفيذ العملية');return d;
}
function modal(title,body){const old=document.querySelector('#launch-dialog');old?.close();old?.remove();const d=document.createElement('dialog');d.id='launch-dialog';d.setAttribute('aria-labelledby','launch-dialog-title');d.className='launch-dialog';d.innerHTML=`<header class="launch-head"><button type="button" aria-label="رجوع" data-launch-back>→</button><h2 id="launch-dialog-title">${escape(title)}</h2></header><div class="launch-body">${body}</div>`;document.body.append(d);d.querySelector('[data-launch-back]').onclick=()=>d.close();d.addEventListener('close',()=>{d.cleanup?.();d.remove()},{once:true});d.showModal();return d}
function error(d,e){const el=d.querySelector('[data-error]');if(el)el.textContent=e.message;else d.querySelector('.launch-body')?.insertAdjacentHTML('beforeend',`<p class="launch-error" role="alert">${escape(e.message)}</p>`)}
async function capabilities(){try{return await call('capabilities')}catch{const r=await fetch('/api/service-status');if(!r.ok)throw Error('تعذر عرض حالة الخدمات');return r.json()}}
async function readiness(){const d=modal('خدمات مشوار','<p>جارٍ تحميل حالة الخدمات…</p>');try{const v=await capabilities();if(!d.open)return;d.querySelector('.launch-body').innerHTML=`<p class="launch-note">هذه حالة الإعداد التقني. الاختبار الفعلي واعتماد المتجر والتاجر والتشغيل خطوات مستقلة.</p><div class="service-grid">${v.features.map(x=>`<article><span class="service-mark ${x.ready?'configured':''}">${x.ready?'مهيّأ · يحتاج اختبار':'بانتظار التفعيل'}</span><h3>${escape(x.name)}</h3><p>${escape(x.provider)}</p></article>`).join('')}</div>`}catch(e){error(d,e)}}
async function contacts(){const d=modal('جهات موثوقة','<p>جارٍ التحميل…</p>');async function draw(){const v=await call('contacts');d.querySelector('.launch-body').innerHTML=`<p class="launch-note">تُحفظ لحسابك فقط. لا تُرسل رسائل تلقائية لجهاتك؛ أنت تختار مشاركة رابط الرحلة.</p>${v.items.map(x=>`<article class="launch-row"><div><b data-no-translate>${escape(x.name)}</b><small dir="ltr" data-no-translate>${escape(x.phone)}</small></div><a href="tel:${escape(x.phone)}">اتصال</a><button data-remove-contact="${escape(x.id)}" type="button">إزالة</button></article>`).join('')}<form class="launch-form"><label>الاسم<input name="name" required minlength="2" maxlength="80"></label><label>رقم الجوال<input name="phone" type="tel" required maxlength="16" dir="ltr"></label><button class="primary">إضافة جهة موثوقة</button></form><p data-error role="alert"></p>`;d.querySelector('form').onsubmit=async e=>{e.preventDefault();try{await call('contacts',{save:true,...Object.fromEntries(new FormData(e.target))});await draw()}catch(err){error(d,err)}};d.querySelectorAll('[data-remove-contact]').forEach(b=>b.onclick=async()=>{try{await call('contacts',{remove:b.dataset.removeContact});await draw()}catch(e){error(d,e)}})}try{await draw()}catch(e){error(d,e)}}
async function safety(tripId){const d=modal('أمان مشوار',`<div class="safety-hero"><span>◇</span><h3>سلامتك أولًا</h3><p>تحقق من اسم الكابتن والسيارة واللوحة. لا تشارك رمز البدء إلا بعد الركوب.</p></div><a class="emergency-call" href="tel:911">اتصال بالطوارئ ٩١١ · الرياض</a><p class="launch-note">زر الاتصال يفتح هاتفك. بلاغ مشوار وحده لا يستدعي الشرطة أو الإسعاف، ولا يضمن استجابة بشرية فورية.</p><button class="secondary" data-trusted>جهاتي الموثوقة</button>${tripId?`<button class="secondary" data-trip-share>مشاركة تتبع الرحلة</button><details><summary>تسجيل بلاغ عاجل لإدارة مشوار</summary><form class="launch-form"><label>ما الذي يحدث؟<textarea name="description" required minlength="3" maxlength="1000" rows="3"></textarea></label><button class="primary">تسجيل البلاغ</button></form></details>`:''}<p data-error role="alert"></p>`);d.querySelector('[data-trusted]').onclick=contacts;d.querySelector('[data-trip-share]')?.addEventListener('click',()=>share(tripId));d.querySelector('form')?.addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{const v=await call('incident',{tripId,description:e.target.description.value});d.querySelector('[data-error]').textContent=v.notice+' رقم البلاغ: '+v.id.slice(0,8);e.target.reset()}catch(err){error(d,err)}finally{b.disabled=false}})}
async function share(tripId){const d=modal('مشاركة تتبع مباشر','<p>جارٍ تجهيز الرابط…</p>');try{if(captain)throw Error('ينشئ الراكب رابط مشاركة الرحلة. تقدر تتواصل معه عبر المحادثة.');const v=await call('share_create',{tripId}),url=location.origin+'/track.html#'+v.token;d.querySelector('.launch-body').innerHTML=`<p class="launch-note">من يملك الرابط يرى الانطلاق والوجهة وموقع الكابتن أثناء الرحلة. يتوقف بعد انتهاء الرحلة أو إيقاف المشاركة، وتنتهي صلاحيته خلال ٦ ساعات.</p><input class="share-link" readonly dir="ltr" value="${escape(url)}" aria-label="رابط التتبع"><button class="primary" data-share-link>مشاركة الرابط</button><button class="secondary" data-copy-link>نسخ الرابط</button><button class="secondary" data-stop-share>إيقاف المشاركة</button><p data-error role="status"></p>`;d.querySelector('[data-share-link]').onclick=async()=>{try{if(navigator.share)await navigator.share({title:'تابع مشواري',url});else{await navigator.clipboard.writeText(url);d.querySelector('[data-error]').textContent='تم نسخ الرابط'}}catch(e){if(e.name!=='AbortError')error(d,e)}};d.querySelector('[data-copy-link]').onclick=async()=>{try{await navigator.clipboard.writeText(url);d.querySelector('[data-error]').textContent='تم نسخ الرابط'}catch(e){error(d,e)}};d.querySelector('[data-stop-share]').onclick=async()=>{try{await call('share_revoke',{tripId});d.close()}catch(e){error(d,e)}}}catch(e){d.querySelector('.launch-body').innerHTML='<p class="launch-error">'+escape(e.message)+'</p>'}}
const messageDrafts=new Map();
function messageOwner(){
  if(!captain){
    const context=window.MishwarAccountContext,ticket=context?.capture();
    if(!ticket?.accountKey||context.snapshot().status!=='ready')throw Error('سجّل الدخول إلى حسابك لكتابة الرسالة.');
    return {key:'rider:'+ticket.accountKey,current:()=>context.isCurrent(ticket)};
  }
  const id=()=>String((typeof data!=='undefined'?data?.captain?.id:null)||window.captainAccount?.application?.id||'');
  const owner=id();if(!owner)throw Error('سجّل الدخول إلى حساب الكابتن لكتابة الرسالة.');
  return {key:'captain:'+owner,current:()=>id()===owner};
}
function messageDraft(kind,id){
  const owner=messageOwner(),key='mishwar-message-draft:'+owner.key+':'+kind+':'+id;
  const read=()=>{
    let value=messageDrafts.get(key);
    if(!value)try{const raw=sessionStorage.getItem(key);if(raw&&raw.length<12000)value=JSON.parse(raw)}catch{}
    return value&&value.value&&typeof value.value==='object'?value:{value:{}};
  };
  const store=value=>{messageDrafts.set(key,value);try{sessionStorage.setItem(key,JSON.stringify(value))}catch{}};
  const remember=value=>{if(!owner.current())return null;const old=read(),next={value:{...value}};if(JSON.stringify(old.value)===JSON.stringify(next.value))next.clientRequestId=old.clientRequestId;store(next);return next};
  return {current:owner.current,read:()=>({...read().value}),remember,
    prepare(value){const next=remember(value);if(!next)throw Error('تغير الحساب أثناء كتابة الرسالة.');if(!next.clientRequestId){next.clientRequestId=crypto.randomUUID();store(next)}return {...next,value:{...next.value}}},
    clear(submitted){if(!owner.current())return false;const saved=read();if(saved.clientRequestId!==submitted.clientRequestId||JSON.stringify(saved.value)!==JSON.stringify(submitted.value))return false;messageDrafts.delete(key);try{sessionStorage.removeItem(key)}catch{}return true}
  };
}
async function messageRequest(draft,dialog,action,body={}){
  if(!draft.current()||!dialog.open){const error=Error('تغير الحساب أثناء الطلب.');error.name='AbortError';throw error}
  const controller=new AbortController();let rejectDeadline;
  const cancelled=()=>{const error=Error('Message request cancelled');error.name='AbortError';rejectDeadline(error);controller.abort()};
  const deadline=new Promise((_,reject)=>{rejectDeadline=reject});
  const timer=setTimeout(()=>{const error=Error('انتهت مهلة الاتصال. احتفظنا بالمسودة؛ راجع سجل الرسائل أو أعد المحاولة بنفس الرسالة.');error.name='TimeoutError';rejectDeadline(error);controller.abort()},15000);
  const events=['mishwar-account-reset','mishwar-captain-auth-required','pagehide'];
  for(const name of events)window.addEventListener(name,cancelled);
  dialog.addEventListener('close',cancelled,{once:true});
  try{
    const value=await Promise.race([call(action,body,{signal:controller.signal}),deadline]);
    if(!draft.current()||!dialog.open||controller.signal.aborted){const error=Error('Message request cancelled');error.name='AbortError';throw error}
    return value;
  }finally{clearTimeout(timer);for(const name of events)window.removeEventListener(name,cancelled);dialog.removeEventListener('close',cancelled)}
}
async function chat(tripId){
  const d=modal('محادثة المشوار','<p class="launch-note">محادثة بين الراكب والكابتن المسند فقط، أثناء الرحلة. قد تراجع الإدارة الرسائل عند البلاغ.</p><div class="chat-log" role="log" aria-live="polite"></div><form class="launch-form chat-compose"><input name="body" required maxlength="1000" placeholder="اكتب رسالتك" aria-label="رسالة المشوار"><button class="primary">إرسال</button></form><p data-error role="alert"></p>');
  let draft;try{draft=messageDraft('trip',tripId)}catch(e){error(d,e);return}
  const form=d.querySelector('form'),input=form.body,button=form.querySelector('button'),messages=new Map();
  input.value=String(draft.read().body||'');input.addEventListener('input',()=>draft.remember({body:input.value}));
  let after=0,polling=false,sending=false;
  function paint(value){
    if(!draft.current()||!d.open)return;
    for(const item of value.messages||[]){messages.set(item.id,item);after=Math.max(after,Number(item.id)||0)}
    const log=d.querySelector('.chat-log');
    log.innerHTML=[...messages.values()].sort((a,b)=>Number(a.id)-Number(b.id)).map(m=>'<article class="chat-bubble '+(m.role===(captain?'captain':'rider')?'mine':'')+'"><small>'+(m.role==='captain'?'الكابتن':'الراكب')+'</small><p data-no-translate>'+escape(m.body)+'</p><time datetime="'+escape(m.created_at)+'" data-localized-date data-date-style="time">'+new Date(m.created_at).toLocaleTimeString(window.MishwarEnglish?.locale?.()||'ar-SA',{hour:'2-digit',minute:'2-digit'})+'</time></article>').join('');
    if(value.messages?.length)log.scrollTop=log.scrollHeight;
  }
  async function poll(){
    if(polling||sending||!d.open||!draft.current())return;
    polling=true;
    try{paint(await messageRequest(draft,d,'chat',{tripId,after}))}catch(e){if(d.open&&draft.current()&&e.name!=='AbortError'&&!sending)error(d,e)}finally{polling=false}
  }
  form.onsubmit=async event=>{
    event.preventDefault();if(sending||!draft.current()||!d.open)return;
    const text=input.value;if(!text.trim())return;
    const submitted=draft.prepare({body:text});sending=true;button.disabled=true;
    try{
      const value=await messageRequest(draft,d,'chat',{tripId,after,body:text,clientRequestId:submitted.clientRequestId});
      paint(value);
      if(d.open&&draft.current()){
        if(input.value===text&&draft.clear(submitted))input.value='';
        d.querySelector('[data-error]').textContent='';
      }
    }catch(e){if(d.open&&draft.current()&&e.name!=='AbortError')error(d,e)}
    finally{sending=false;if(d.open&&draft.current())button.disabled=false}
  };
  const tick=setInterval(()=>{if(!document.hidden)void poll()},window.mishwarRealtimeConnected?10000:2000),event=()=>void poll();
  window.addEventListener('mishwar-realtime',event);
  d.cleanup=()=>{clearInterval(tick);window.removeEventListener('mishwar-realtime',event)};
  await poll();
}
async function maskedCall(tripId){const d=modal('اتصال يحمي رقمك','<p>جارٍ فحص خدمة الاتصال…</p>');try{const v=await call('masked_call',{tripId});d.querySelector('.launch-body').innerHTML=`<p>رقم وسيط صالح لمدة ١٠ دقائق؛ لا يُظهر رقم الطرف الآخر.</p><a class="primary" href="tel:${escape(v.phone)}">بدء الاتصال</a>`}catch(e){d.querySelector('.launch-body').innerHTML=`<p class="launch-note">${escape(e.message)}</p><button class="primary" data-open-chat>المحادثة داخل التطبيق</button>`;d.querySelector('button').onclick=()=>chat(tripId)}}
async function createCase(tripId){
  const d=modal('الدعم والمفقودات','<p class="launch-note">يرتبط الطلب بهذه الرحلة ويصل للإدارة. للدعم العاجل أو الخطر افتح مركز الأمان.</p><form class="launch-form"><label>نوع الطلب<select name="kind"><option value="lost_item">غرض مفقود</option><option value="fare">مراجعة الأجرة</option><option value="driver_behavior">السلوك أثناء الرحلة</option><option value="technical">مشكلة تقنية</option><option value="other">أخرى</option></select></label><label>التفاصيل<textarea name="description" required minlength="10" maxlength="2000" rows="4"></textarea></label><button class="primary">فتح طلب دعم</button></form><p data-error role="alert"></p>');
  let draft;try{draft=messageDraft('case-create',tripId||'general')}catch(e){error(d,e);return}
  const form=d.querySelector('form'),saved=draft.read();
  form.kind.value=saved.kind||'lost_item';form.description.value=saved.description||'';
  const values=()=>({kind:form.kind.value,description:form.description.value});
  form.addEventListener('input',()=>draft.remember(values()));form.addEventListener('change',()=>draft.remember(values()));
  let sending=false;
  form.onsubmit=async event=>{
    event.preventDefault();if(sending||!draft.current())return;
    const submitted=draft.prepare(values()),button=form.querySelector('button');sending=true;button.disabled=true;
    try{
      const result=await messageRequest(draft,d,'case_create',{tripId,...submitted.value,clientRequestId:submitted.clientRequestId});
      if(!d.open||!draft.current())return;
      const unchanged=draft.clear(submitted);
      if(unchanged)void caseChat(result.id);
      else d.querySelector('[data-error]').textContent='تم إرسال الطلب. احتفظنا بالتغييرات الجديدة غير المرسلة.';
    }catch(e){if(d.open&&draft.current()&&e.name!=='AbortError')error(d,e)}
    finally{sending=false;if(d.open&&draft.current())button.disabled=false}
  };
}
async function cases(){
 const d=modal('طلباتي لدى الدعم','<p>جارٍ التحميل…</p>');let draft;
 try{
  draft=messageDraft('case-list','list');
  const value=await messageRequest(draft,d,'cases');
  d.querySelector('.launch-body').innerHTML=value.items.map(item=>'<button class="launch-case" data-case="'+escape(item.id)+'"><b>'+({lost_item:'غرض مفقود',fare:'مراجعة الأجرة',driver_behavior:'السلوك',technical:'مشكلة تقنية',other:'طلب دعم'})[item.kind]+'</b><span>'+({open:'مفتوح',in_progress:'قيد المتابعة',closed:'مغلق'})[item.status]+'</span><small>'+escape(item.description.slice(0,100))+'</small></button>').join('')||'<p class="launch-note">لا توجد طلبات دعم مسجلة حتى الآن.</p>';
  d.querySelectorAll('[data-case]').forEach(button=>button.onclick=()=>{if(d.open&&draft.current())void caseChat(button.dataset.case)});
 }catch(e){if(d.open&&(!draft||draft.current())&&e.name!=='AbortError')error(d,e)}
}
async function caseChat(caseId){
  const d=modal('متابعة طلب الدعم','<p>جارٍ التحميل…</p>');
  let draft;try{draft=messageDraft('case-reply',caseId)}catch(e){error(d,e);return}
  try{
    const value=await messageRequest(draft,d,'case_messages',{caseId});
    const reply=value.case.status==='closed'?'':'<form class="launch-form"><label>ردك<textarea name="body" required maxlength="2000" rows="2"></textarea></label><button class="primary">إرسال الرد</button></form>';
    d.querySelector('.launch-body').innerHTML='<p class="launch-note">حالة الطلب: <span data-case-status>'+({open:'مفتوح',in_progress:'قيد المتابعة',closed:'مغلق'})[value.case.status]+'</span></p><div class="chat-log"></div>'+reply+'<p data-error role="alert"></p>';
    const paint=items=>{d.querySelector('.chat-log').innerHTML=(items||[]).map(m=>'<article class="chat-bubble '+(m.role==='admin'?'':'mine')+'"><small>'+(m.role==='admin'?'فريق مشوار':'أنت')+'</small><p>'+escape(m.body)+'</p></article>').join('')};
    paint(value.messages);
    const form=d.querySelector('form');if(!form)return;
    form.body.value=String(draft.read().body||'');form.body.addEventListener('input',()=>draft.remember({body:form.body.value}));
    let sending=false;
    form.onsubmit=async event=>{
      event.preventDefault();if(sending||!draft.current())return;
      const text=form.body.value;if(!text.trim())return;
      const submitted=draft.prepare({body:text}),button=form.querySelector('button');sending=true;button.disabled=true;
      try{
        const next=await messageRequest(draft,d,'case_messages',{caseId,body:text,clientRequestId:submitted.clientRequestId});
        if(!d.open||!draft.current())return;
        paint(next.messages);
        if(form.body.value===text&&draft.clear(submitted))form.body.value='';
        d.querySelector('[data-error]').textContent='';
      }catch(e){if(d.open&&draft.current()&&e.name!=='AbortError')error(d,e)}
      finally{sending=false;if(d.open&&draft.current())button.disabled=false}
    };
  }catch(e){if(d.open&&draft.current()&&e.name!=='AbortError')error(d,e)}
}
// RDEV-002: keep receipt reads and exports inside the account that opened them.
let receiptView=null;
async function receipt(tripId){
 if(receiptView?.tripId===tripId&&receiptView.current()){receiptView.dialog.focus();return}
 const d=modal('إيصال المشوار','<p role="status">جارٍ تجهيز الإيصال…</p>');
 const account=window.MishwarAccountContext,ticket=account?.capture(),helper=window.MishwarReceipt;
 let model=null,loading=false,exporting=false,disposed=false,request=null;
 const current=()=>!disposed&&d.open&&d.isConnected&&!!ticket?.accountKey&&account.isCurrent(ticket);
 const body=()=>d.querySelector('.launch-body');
 function cleanup(){
  if(disposed)return;disposed=true;request?.controller.abort();request?.release();
  if(model)helper?.dispose(model);model=null;
  window.removeEventListener('mishwar-account-reset',reset);
  window.removeEventListener('pagehide',reset);
  if(receiptView?.dialog===d)receiptView=null;
 }
 function reset(){body()?.replaceChildren();cleanup();if(d.open)d.close()}
 d.cleanup=cleanup;
 if(!ticket?.accountKey||account.snapshot().status!=='ready'||!account.snapshot().authenticated){
  body().innerHTML='<p class="launch-error" role="alert">سجّل الدخول لعرض إيصالات رحلاتك.</p>';return;
 }
 if(!helper){body().innerHTML='<p class="launch-error" role="alert">تعذر تحميل أدوات الإيصال. حدّث التطبيق وأعد المحاولة.</p>';return}
 receiptView={tripId,dialog:d,current};
 window.addEventListener('mishwar-account-reset',reset);
 window.addEventListener('pagehide',reset);
 function controls(){
  d.querySelectorAll('[data-receipt-export]').forEach(button=>{button.disabled=exporting;button.setAttribute('aria-busy',String(exporting))});
 }
 async function run(action){
  if(!current()||exporting||!model)return;
  exporting=true;controls();const status=d.querySelector('[data-receipt-status]');status.textContent='جارٍ تجهيز المستند…';
  try{
   const result=await helper[action](model);if(!current())return;
   const kind=typeof result==='string'?result:result?.action;
   status.textContent=kind==='cancelled'?'أُلغيت المشاركة. يمكنك المحاولة مجددًا.':kind==='shared'?'اكتملت مشاركة الإيصال.':action==='print'?'فُتحت نافذة الطباعة؛ اختر الطابعة أو الحفظ حسب متصفحك.':kind==='download'||action==='download'?'بدأ تنزيل الإيصال؛ راجع تنزيلات المتصفح.':'تم تجهيز الإيصال.';
  }catch(err){if(current())status.textContent=err.name==='AbortError'?'أُلغيت المشاركة. يمكنك المحاولة مجددًا.':'تعذر تجهيز المستند. بيانات الرحلة محفوظة؛ أعد المحاولة.'}
  finally{exporting=false;if(current())controls()}
 }
 async function load(){
  if(loading||!current())return;loading=true;
  body().innerHTML='<p role="status">جارٍ تجهيز الإيصال…</p>';
  request=account.readController();const activeRequest=request;let timer;
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{activeRequest.controller.abort();reject(Error('انتهت مهلة تحميل الإيصال. أعد المحاولة.'))},12000)});
   const result=await Promise.race([call('receipt',{tripId},{signal:activeRequest.controller.signal}),timeout]);
   if(!current())return;account.checkResponseOwner(result,ticket);
   model=helper.normalize(result.receipt,{tripId,ticket});
   body().innerHTML=helper.renderHtml(model)+'<div class="receipt-actions"><button type="button" class="primary" data-receipt-export data-receipt-download>تنزيل PDF</button><button type="button" class="secondary" data-receipt-export data-receipt-print>طباعة الإيصال</button><button type="button" class="secondary" data-receipt-export data-receipt-share>مشاركة الإيصال</button></div><p class="launch-note" data-receipt-status role="status" aria-live="polite"></p><p class="launch-note">ملف PDF صوري يدعم العربية؛ النص داخله غير قابل للتحديد أو البحث. إذا لم يدعم جهازك مشاركة الملفات سيبدأ التنزيل لتشاركه بنفسك.</p>';
   for(const action of ['download','print','share'])d.querySelector('[data-receipt-'+action+']').onclick=()=>run(action);
  }catch(err){
   if(!current())return;
   body().innerHTML='<p class="launch-error" role="alert">'+escape(err.message||'تعذر تحميل الإيصال.')+'</p><p class="launch-note">بيانات الرحلة محفوظة. يمكنك إعادة تحميل الإيصال.</p><button type="button" class="secondary" data-receipt-retry>إعادة تحميل الإيصال</button>';
   d.querySelector('[data-receipt-retry]').onclick=load;
  }finally{clearTimeout(timer);activeRequest.release();if(request===activeRequest)request=null;loading=false}
 }
 await load();
}
// End RDEV-002 receipt controller.
async function reservations(){
 const context=window.MishwarAccountContext,ticket=context?.capture();
 const d=modal('الحجوزات المسبقة','<p>جارٍ التحميل…</p>');
 const current=()=>d.open&&d.isConnected&&!!context?.isCurrent(ticket);
 try{
  const v=await call('reservations');
  if(!current())return;
  const categories={economy:'اقتصادية',comfort:'مريحة',vip:'VIP'};
  const timeText=value=>new Date(value).toLocaleString(window.MishwarEnglish?.locale?.()||'ar-SA');
  d.querySelector('.launch-body').innerHTML=`<p class="launch-note">اختر موعدًا بعد ٣٠ دقيقة وحتى ٧ أيام. يبدأ البحث عن كابتن قبل الموعد بعشر دقائق؛ القبول غير مضمون.</p>
   ${!v.schedulerConfigured?'<p class="launch-warning">بانتظار تفعيل المجدول في الخادم. الحجز المسبق غير متاح للتأكيد حاليًا.</p>':''}
   <form class="launch-form"><label>موعد الانطلاق (بتوقيت جهازك)<input type="datetime-local" name="pickupAt" required></label><p>يستخدم المسار والفئة في شاشة طلب المشوار. الدفع نقدًا دون خصومات.</p><button class="primary" ${v.schedulerConfigured?'':'disabled'}>راجع السعر والموعد</button></form>
   <section data-reservation-review hidden aria-label="مراجعة الحجز المسبق"></section><p data-error role="alert"></p><h3>حجوزاتي</h3>
   ${v.items.map(x=>`<article class="launch-reservation"><b data-no-translate>${escape(x.destination.name)}</b><p><time datetime="${escape(x.pickup_at)}" data-localized-date>${timeText(x.pickup_at)}</time> · ${price(x.fare_halalas)}</p><small>${({scheduled:'مجدول',dispatched:'بدأ البحث عن كابتن',cancelled:'ملغى',missed:'تعذر التنفيذ في الموعد',blocked:'يحتاج مراجعة الحساب'})[x.status]||'قيد المعالجة'}</small>${x.status==='scheduled'?`<button class="secondary" data-cancel-reservation="${escape(x.id)}">إلغاء الحجز المسبق</button>`:''}</article>`).join('')}`;
  const form=d.querySelector('form'),input=form.elements.namedItem('pickupAt'),review=d.querySelector('[data-reservation-review]'),button=form.querySelector('button');
  let submitting=false,reviewing=false,uncertain=false;
  const hideReview=()=>{review.hidden=true;review.replaceChildren()};
  const validTime=ms=>ms>=Date.now()+30*60000&&ms<=Date.now()+7*86400000;
  input.addEventListener('input',hideReview);
  form.onsubmit=async e=>{
   e.preventDefault();
   if(!current()||!v.schedulerConfigured||submitting||reviewing||uncertain)return;
   hideReview();
   d.querySelector('[data-error]').textContent='';
   const value=input.value,ms=Date.parse(value);
   if(!validTime(ms)){error(d,Error('اختر موعدًا بعد ٣٠ دقيقة وحتى ٧ أيام.'));return;}
   const pickupAt=new Date(ms).toISOString();
   reviewing=true;button.disabled=true;
   try{
    await window.getMishwarBookingQuote?.();
    if(!current()||input.value!==value)return;
    const q=window.getMishwarReservationReview?.();
    if(!q)throw Error('اختر الانطلاق والوجهة والفئة، واحسب سعرًا تلقائيًا دون قسيمة.');
    review.innerHTML=`<p><b data-no-translate>${escape(q.pickup)}</b> ← <b data-no-translate>${escape(q.destination)}</b></p><p>${escape(categories[q.category])} · ${price(q.fare)} نقدًا</p><p><time datetime="${pickupAt}" data-localized-date>${timeText(pickupAt)}</time></p><button type="button" class="primary" data-confirm-reservation>تأكيد الحجز بهذا السعر</button>`;
    review.hidden=false;
    const confirm=review.querySelector('[data-confirm-reservation]');
    confirm.focus({preventScroll:true});
    confirm.onclick=async event=>{
     if(!event.isTrusted||!current()||review.hidden||submitting||uncertain)return;
     if(input.value!==value||!validTime(ms)||window.getMishwarReservationReview?.()?.quoteId!==q.quoteId){
      hideReview();error(d,Error('تغيّر السعر أو الموعد، أو انتهت صلاحية العرض. راجع التفاصيل من جديد.'));button.focus();return;
     }
     submitting=true;confirm.disabled=true;button.disabled=true;input.disabled=true;
     try{
      await call('reserve',{quoteId:q.quoteId,pickupAt});
      if(current())reservations();
     }catch{
      if(!current())return;
      uncertain=true;hideReview();
      error(d,Error('لم نتأكد من حفظ الحجز. راجع قائمة حجوزاتك قبل إعادة المحاولة.'));
      const refresh=document.createElement('button');
      refresh.type='button';refresh.className='secondary';refresh.textContent='تحديث قائمة حجوزاتي';
      refresh.onclick=()=>{if(current())reservations()};
      d.querySelector('[data-error]').after(refresh);
     }finally{submitting=false;}
    };
   }catch(err){if(current())error(d,err);}
   finally{reviewing=false;if(current()&&!submitting&&!uncertain)button.disabled=false;}
  };
  d.querySelectorAll('[data-cancel-reservation]').forEach(b=>b.onclick=async()=>{
   if(!current()||submitting)return;
   try{await call('reserve_cancel',{id:b.dataset.cancelReservation});if(current())reservations()}catch(e){if(current())error(d,e);}
  });
 }catch(e){if(current())error(d,e);}
}

async function bookingOptions(){const saved=window.MishwarBookingOptions||{stops:[],guestName:'',businessNote:''},selected=[...(saved.stops||[])];const d=modal('خيارات المشوار',`<p class="launch-note">أضف حتى محطتين قبل الوجهة. يعاد احتساب مسار القيادة والسعر قبل التأكيد. لا توجد رسوم انتظار تلقائية في هذه النسخة.</p><form class="launch-form">${[0,1].map(i=>`<label>محطة ${i+1} · اختياري<input data-stop-search="${i}" value="${escape(selected[i]?.name||'')}" placeholder="ابحث عن مكان في الرياض" autocomplete="off"><div class="stop-results" data-stop-results="${i}"></div></label>`).join('')}<label>حجز لشخص آخر · الاسم<input name="guestName" maxlength="80" value="${escape(saved.guestName)}"></label><label class="launch-check"><input name="guestConsent" type="checkbox" ${saved.guestConsent?'checked':''}>لدي موافقة الشخص على الحجز ومشاركة اسمه مع الكابتن</label><label>مرجع عمل أو شركة · اختياري<input name="businessNote" maxlength="150" value="${escape(saved.businessNote)}"></label><button class="primary">اعتماد الخيارات وإعادة حساب السعر</button></form><p data-error role="alert"></p>`);d.querySelectorAll('[data-stop-search]').forEach(input=>{let timer,sequence=0;input.oninput=()=>{clearTimeout(timer);const i=Number(input.dataset.stopSearch);selected[i]=null;const seq=++sequence;timer=setTimeout(async()=>{const box=d.querySelector('[data-stop-results="'+i+'"]');if(input.value.trim().length<2){box.innerHTML='';return}try{const points=await window.searchMishwarPlaces(input.value);if(seq!==sequence||!d.open)return;box.innerHTML=points.slice(0,5).map((p,j)=>`<button type="button" data-stop-choice="${j}">${escape(p.name)}<small>${escape(p.area||'')}</small></button>`).join('')||'<small>لم تظهر نتائج قريبة.</small>';box.querySelectorAll('button').forEach(b=>b.onclick=()=>{selected[i]=points[Number(b.dataset.stopChoice)];input.value=selected[i].name;box.innerHTML=''})}catch(e){error(d,e)}},350)}});d.querySelector('form').onsubmit=e=>{e.preventDefault();try{const f=e.target,guest=f.guestName.value.trim();if(guest&&!f.guestConsent.checked)throw Error('أكد موافقة الشخص الذي تحجز له');for(const input of d.querySelectorAll('[data-stop-search]'))if(input.value.trim()&&!selected[Number(input.dataset.stopSearch)])throw Error('اختر محطة من نتائج البحث');window.MishwarBookingOptions={stops:selected.filter(Boolean),guestName:guest,guestConsent:f.guestConsent.checked,businessNote:f.businessNote.value.trim()};window.resetMishwarQuote?.();d.close()}catch(err){error(d,err)}}}
async function refunds(){const d=modal('استرداد رصيد إلى البطاقة','<p>جارٍ التحميل…</p>');try{const v=await call('refunds');d.querySelector('.launch-body').innerHTML=`<p class="launch-note">طلب استرداد كامل لدفعة بطاقة مؤكدة غير مستهلكة في رحلة نشطة أو مكتملة، بشرط توفر قيمتها في المحفظة. يحجز المبلغ للمراجعة ولا يعتبر معادًا للبطاقة حتى تؤكده البوابة.</p>${v.payments.length?`<form class="launch-form"><label>دفعة البطاقة<select name="intentId">${v.payments.map(p=>`<option value="${escape(p.id)}">${p.purpose==='trip'?'دفعة مشوار غير مستهلكة':'شحن محفظة'} · ${price(p.amount_halalas)} · ${new Date(p.created_at).toLocaleDateString('ar-SA')}</option>`).join('')}</select></label><label>السبب<input name="reason" required minlength="3" maxlength="500"></label><button class="primary">طلب الاسترداد وحجز المبلغ</button></form>`:'<p>لا توجد دفعات بطاقة مؤهلة حاليًا. بطاقات شحن مشوار والقسائم ليست دفعات بطاقة قابلة للاسترداد بهذه الآلية.</p>'}<p data-error role="alert"></p>${v.items.map(x=>`<article class="launch-row"><span>${price(x.amount_halalas)}</span><small>${({requested:'بانتظار المراجعة',submitted_unknown:'أرسل للمزود · يحتاج مطابقة',refunded:'أكد المزود الاسترداد',rejected:'مرفوض · أعيد للمحفظة'})[x.status]||x.status}</small></article>`).join('')}`;d.querySelector('form')?.addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{await call('refund_request',Object.fromEntries(new FormData(e.target)));refunds()}catch(err){error(d,err);b.disabled=false}})}catch(e){error(d,e)}}
async function renewals(){const d=modal('تحديث المستندات','<p>جارٍ التحميل…</p>');try{const r=await fetch('/api/documents/renew',{cache:'no-store'}),v=await r.json();if(!r.ok)throw Error(v.error);d.querySelector('.launch-body').innerHTML=`<p class="launch-note">ارفع مستندك المجدد. يبقى المستند الحالي حتى تراجعه الإدارة وتعتمد الجديد. الحد الأقصى ٥ ميجابايت.</p><form class="launch-form"><label>نوع المستند<select name="kind"><option value="identity">الهوية أو الإقامة</option><option value="license">رخصة القيادة</option><option value="registration">الاستمارة</option><option value="insurance">التأمين</option></select></label><label>تاريخ الانتهاء الجديد<input name="expiresAt" type="date" required></label><label>صورة أو PDF<input name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required></label><button class="primary">إرسال المستند للمراجعة</button></form><p data-error role="alert"></p>${v.items.map(x=>`<article class="launch-row"><span>${({identity:'الهوية/الإقامة',license:'الرخصة',registration:'الاستمارة',insurance:'التأمين'})[x.kind]} · ${escape(x.expires_at)}</span><small>${({pending:'بانتظار المراجعة',approved:'معتمد',rejected:'مرفوض'})[x.status]} ${escape(x.reason)}</small></article>`).join('')}`;d.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{const response=await fetch('/api/documents/renew',{method:'POST',body:new FormData(e.target)}),result=await response.json();if(!response.ok)throw Error(result.error);renewals()}catch(err){error(d,err);b.disabled=false}}}catch(e){error(d,e)}}
async function referral(){
  const d=modal('دعوة صديق','<p>جارٍ التحميل…</p>'),context=window.MishwarAccountContext,ticket=context?.capture(),captainView=typeof captain==='boolean'&&captain;
  const captainIdentity=()=>{if(typeof captainAuthBlocked!=='undefined'&&captainAuthBlocked)return null;return (typeof data!=='undefined'?data?.captain?.id:null)||window.captainAccount?.application?.id||null};
  const captainOwner=captainView?captainIdentity():null;
  const current=()=>d.open&&d.isConnected&&(!context||context.isCurrent(ticket))&&(!captainView||!!captainOwner&&captainIdentity()===captainOwner);
  if(captainView&&!captainOwner){error(d,Error('سجّل الدخول إلى حسابك لعرض رمز الدعوة.'));return}
  try{
    const value=await call('referral');if(!current())return;
    d.querySelector('.launch-body').innerHTML=`<p class="launch-note">${escape(value.notice)}</p>${value.enabled?'':'<p class="launch-warning">بانتظار تفعيل البرنامج وتمويل ميزانيته من الإدارة.</p>'}<h3>رمز دعوتك</h3><p class="verification-code" dir="ltr" data-no-translate>${escape(value.code)}</p><p>مكافأة كل طرف: ${price(value.reward)}</p><button class="primary" type="button" data-copy>نسخ ومشاركة الدعوة</button><p>الدعوات: ${value.stats.invited} · مكافآتك المؤكدة: ${price(value.stats.rewards)}</p>${value.linked?'<p>أضفت رمز دعوة بالفعل.</p>':`<form class="launch-form"><label>رمز صديقك<input name="code" required maxlength="30" dir="ltr"></label><button class="secondary" ${value.enabled?'':'disabled'}>إضافة قبل أول مشوار</button></form>`}<p data-error role="status"></p>`;
    const button=d.querySelector('[data-copy]'),status=d.querySelector('[data-error]');
    button.onclick=async()=>{
      if(!current()||button.disabled)return;
      button.disabled=true;status.textContent='';
      const text='جرّب مشوار. رمز دعوتي: '+value.code+' '+location.origin;
      try{
        if(typeof navigator.share==='function'){await navigator.share({title:'مشوار',text});if(current())status.textContent='اكتملت المشاركة عبر خيارات الجهاز.'}
        else if(typeof navigator.clipboard?.writeText==='function'){await navigator.clipboard.writeText(text);if(current())status.textContent='تم نسخ الدعوة'}
        else throw Error('SHARING_UNSUPPORTED');
      }catch(err){if(current())status.textContent=err.name==='AbortError'?'أُلغيت المشاركة. لم تُنسخ الدعوة.':'تعذرت المشاركة أو النسخ. يمكنك نسخ رمز الدعوة المعروض يدويًا.'}
      finally{if(current())button.disabled=false}
    };
    const form=d.querySelector('form');
    if(form)form.onsubmit=async event=>{
      event.preventDefault();if(!current())return;
      const submit=form.querySelector('button');submit.disabled=true;
      try{await call('referral',{code:form.code.value});if(current())void referral()}catch(err){if(current())error(d,err)}finally{if(current()&&submit.isConnected)submit.disabled=false}
    };
  }catch(err){if(current())error(d,err)}
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-launch]');if(!b)return;e.preventDefault();const id=b.dataset.tripId||window.mishwarCurrentTripId||'',fn={readiness,contacts,cases,renewals,referral,booking:bookingOptions,reservations,refunds,safety:()=>safety(id),share:()=>share(id),chat:()=>chat(id),call:()=>maskedCall(id),case:()=>createCase(id),receipt:()=>receipt(id)}[b.dataset.launch];fn?.()});
document.addEventListener('click',e=>{const b=e.target.closest('[data-share-trip]');if(b&&!captain){e.preventDefault();e.stopImmediatePropagation();share(window.mishwarCurrentTripId)}},true);
window.MishwarLaunch={modal,call,readiness,safety,cases};
})();


/* MISHWAR_RIDER_V9_ERRORS */
(function(){
  function normalizeErrors(){
    document.querySelectorAll('.launch-body').forEach(function(body){
      const walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
      let node;
      while((node=walker.nextNode())){
        if(node.nodeValue.trim()==='Failed to fetch'){
          node.nodeValue='تعذر الاتصال بالخدمة حاليًا. تأكد من اتصال الإنترنت وحاول مرة أخرى.';
        }
      }
    });
  }
  let scheduled=false;
  const observer=new MutationObserver(function(){
    if(scheduled)return;
    scheduled=true;
    queueMicrotask(function(){
      scheduled=false;
      observer.disconnect();
      normalizeErrors();
      observer.observe(document.body,{childList:true,subtree:true,characterData:true});
    });
  });
  if(document.body){
    normalizeErrors();
    observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  }else{
    document.addEventListener('DOMContentLoaded',function(){
      normalizeErrors();
      observer.observe(document.body,{childList:true,subtree:true,characterData:true});
    },{once:true});
  }
})();
