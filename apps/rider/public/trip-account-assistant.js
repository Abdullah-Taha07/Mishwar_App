/* Account intents never pass through the trip dialogue or retain a typed phone number. */
(() => {
 'use strict';
 const normalized=text=>text.normalize('NFC').replace(/[\u064b-\u065f\u0670\u0640]/g,'')
  .replace(/[أإآٱ]/g,'ا').replace(/[؟!?،.]+$/u,'').trim().replace(/\s+/gu,' ');
 function nameValue(text){
  const value=text.normalize('NFC').trim().replace(/\s+/gu,' ');
  if(value.length<3||value.length>100||!/^\p{L}[\p{L}\p{M} .’'\-]*$/u.test(value))return null;
  if(/(?:^| )(?:احجز|افتح|ادفع|الغي|غير|عدل|المطار)(?: |$)/u.test(normalized(value)))return null;
  return value;
 }
 function mount(root,{input,openPhone}){
  let pending=null,awaiting=null,busy=false,sequence=0;
  root.innerHTML='<p data-account-assistant-status role="status"></p><dl class="trip-draft-values trip-account-draft" data-name-draft hidden><div><dt>الاسم الحالي</dt><dd data-name-before></dd></div><div><dt>الاسم الجديد</dt><dd data-name-after></dd></div></dl><div class="trip-account-actions"><button type="button" class="primary" data-name-confirm hidden>تأكيد حفظ الاسم</button><button type="button" class="secondary" data-phone-flow hidden>فتح التحقق الآمن للجوال</button><button type="button" class="secondary" data-account-cancel hidden>إلغاء التعديل</button></div>';
  const $=selector=>root.querySelector(selector);
  const owner=()=>window.MishwarRiderDisplayName?.read();
  const current=ticket=>window.MishwarAccountContext?.isCurrent(ticket)===true;
  function show(message,visible=true){
   root.hidden=!visible;
   $('[data-account-assistant-status]').textContent=message;
   const name=pending?.type==='name'?pending:null;
   $('[data-name-before]').textContent=name?.previousName||'';
   $('[data-name-after]').textContent=name?.name||'';
   $('[data-name-draft]').hidden=!name;
   $('[data-name-confirm]').hidden=!name;
   $('[data-name-confirm]').disabled=busy;
   $('[data-phone-flow]').hidden=pending?.type!=='phone';
   $('[data-account-cancel]').hidden=!pending&&!awaiting||busy;
  }
  function clear(){sequence++;pending=null;awaiting=null;busy=false;show('',false);}
  function handle(raw){
   if(typeof raw!=='string'||raw.length>240)return false;
   const phrase=normalized(raw);
   const phone=/^(?:غير|عدل|بدل|ابي اغير|ابغى اغير) (?:رقم )?(?:جوالي|موبايلي|هاتفي|رقمي|الجوال|الهاتف)(?:\s|$)/u.test(phrase);
   const words=raw.trim().match(/^(\S+)\s+(\S+)(?:\s+([\s\S]+))?$/u);
   const name=words&&/^(?:غير|عدل|بدل)$/.test(normalized(words[1]))&&/^(?:اسمي|الاسم)$/.test(normalized(words[2]));
   if(busy){show('جارٍ حفظ الاسم. انتظر نتيجة الطلب.');return true;}
   if((pending||awaiting)&&/^(?:الغاء التعديل|الغ التعديل|الغي التعديل|الغ المسودة)$/.test(phrase)){
    clear();show('أُلغيت مسودة تعديل الحساب ولم يُرسل شيء.');return true;
   }
   if(pending?.type==='name'&&/^(?:اكد|احفظ)(?: (?:الاسم|التعديل))?$/.test(phrase)){
    show('لتغيير الاسم، اضغط بنفسك على زر «تأكيد حفظ الاسم».');return true;
   }
   if(phone){
    clear();
    const profile=owner();
    if(!profile||typeof window.showRiderAccountSettings!=='function'){show('سجّل الدخول بحساب موثّق لفتح مسار تغيير الجوال. لم نُرسل أي رمز.');return true;}
    pending={type:'phone',ticket:profile.ticket};
    show('لا تدخل رقم الجوال هنا. افتح شاشة التحقق، ثم أدخل الرقم هناك بنفسك. لم نُرسل أي رمز.');
    return true;
   }
   if(name){
    clear();
    const profile=owner();
    if(!profile){show('سجّل الدخول بحساب موثّق قبل تغيير الاسم.');return true;}
    awaiting=profile;
   }
   if(!name&&!awaiting)return false;
   if(!current(awaiting.ticket)){clear();show('تغير الحساب. افتح مسودة جديدة.');return true;}
   const requested=name?(words[3]||'').replace(/^(?:إلى|الى|إلي|الي)\s*/u,''):raw;
   if(!requested.trim()){show('ما الاسم الجديد؟ اكتبه كما تريد عرضه.');return true;}
   const value=nameValue(requested);
   if(!value){show('اكتب الاسم فقط، من ٣ إلى ١٠٠ حرف، دون رقم جوال أو أوامر أخرى.');return true;}
   if(value===awaiting.name){show('الاسم الجديد مطابق للاسم الحالي. اكتب اسمًا مختلفًا.');return true;}
   pending={type:'name',name:value,previousName:awaiting.name,ticket:awaiting.ticket};
   awaiting=null;
   show('راجع الاسمين. لن يتغير الاسم إلا بعد الضغط على زر التأكيد.');
   return true;
  }
  $('[data-account-cancel]').onclick=()=>{if(!busy){clear();show('أُلغيت مسودة تعديل الحساب ولم يُرسل شيء.');input.focus();}};
  $('[data-phone-flow]').onclick=event=>{
   if(!event.isTrusted||pending?.type!=='phone')return;
   const ticket=pending.ticket;clear();
   if(!current(ticket)||!owner()||typeof window.showRiderAccountSettings!=='function'){
    show('لا يمكن فتح مسار التحقق لهذا الحساب. لم نُرسل أي رمز.');return;
   }
   openPhone();
  };
  $('[data-name-confirm]').onclick=async event=>{
   if(!event.isTrusted||busy||pending?.type!=='name')return;
   const submitted=pending,expected=sequence;
   if(!current(submitted.ticket)||!owner()){clear();show('تغير الحساب. افتح مسودة جديدة.');return;}
   busy=true;show('جارٍ حفظ الاسم لهذا الحساب…');
   try{
    const saved=await window.MishwarRiderDisplayName.save(submitted.previousName,submitted.name,submitted.ticket);
    if(expected!==sequence||!current(submitted.ticket))return;
    clear();
    show(saved===submitted.name?'تم تأكيد حفظ الاسم فقط.':'لم يتأكد الحفظ. راجع ملفك قبل إعادة المحاولة.');
   }catch(error){
    if(expected!==sequence||!current(submitted.ticket))return;
    clear();
    show(error?.status===404?'تغيير الاسم من المساعد غير متاح في هذه النسخة. لم نستخدم مسار تعديل الملف القديم.':
      error?.status===409?'تغيرت بيانات الحساب قبل الحفظ. افتح مسودة جديدة.':
      'لم يتأكد حفظ الاسم. راجع ملفك قبل إعادة المحاولة.');
   }
  };
  return Object.freeze({handle,clear});
 }
 window.MishwarRiderAccountAssistant=Object.freeze({mount});
})();
