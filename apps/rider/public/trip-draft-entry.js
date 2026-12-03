/* The same text contract can be driven by a future verified on-device adapter. */
(() => {
  'use strict';
  const interaction=globalThis.MishwarTripDraftDialogue.create();
  let dialog=null, opener=null;
  function draw(state, message){
    dialog.querySelector('[data-draft-status]').textContent=message;
    for(const [field,value] of Object.entries({
      destination:state?.destination,day:state?.dayLabel,time:state?.timeLabel,
    }))dialog.querySelector('[data-draft-value="'+field+'"]').textContent=value||'غير محدد';
    const review=dialog.querySelector('[data-draft-review]');
    review.hidden=state?.readyForReview!==true;
  }
  function open(trigger){
    if(dialog?.open)return;
    opener=trigger;
    dialog=document.createElement('dialog');
    dialog.className='trip-draft-dialog';dialog.id='mishwar-trip-draft';
    dialog.setAttribute('dir','rtl');dialog.setAttribute('aria-labelledby','trip-draft-title');
    dialog.innerHTML='<div class="trip-draft-heading"><h2 id="trip-draft-title">مساعد المشوار</h2><button type="button" class="secondary" data-draft-close>إغلاق</button></div><p class="feature-intro">تجربة حوار نصية بالعربية. لا تسجيل صوتي، ولا حجز تلقائي.</p><dl class="trip-draft-values"><div><dt>الوجهة</dt><dd data-draft-value="destination"></dd></div><div><dt>اليوم</dt><dd data-draft-value="day"></dd></div><div><dt>الوقت</dt><dd data-draft-value="time"></dd></div></dl><p data-draft-status role="status"></p><section data-account-assistant hidden aria-label="مساعد الحساب"></section><form data-draft-turn><label for="trip-draft-input">اكتب طلبك أو إجابتك</label><input id="trip-draft-input" name="turn" maxlength="240" required placeholder="المطار بكرة الساعة ٧"><button class="primary" type="submit">إرسال للمساعد</button></form><p data-draft-review hidden>راجع المسودة هنا. لإرسال طلب فعلي استخدم شاشة الحجز وأكّده بنفسك.</p><button class="secondary trip-draft-reset" type="button" data-draft-clear>مسح المسودة</button>';
    document.body.append(dialog);
    const accountAssistant=window.MishwarRiderAccountAssistant?.mount(dialog.querySelector('[data-account-assistant]'),{
      input:dialog.querySelector('input'),
      openPhone(){opener=null;dialog.close();window.showRiderAccountSettings('phone');},
    });
    dialog.addEventListener('close',event=>{
      accountAssistant?.clear();
      event.currentTarget.remove();
      if(dialog!==event.currentTarget)return;
      const previous=opener;opener=null;dialog=null;
      if(previous?.isConnected)previous.focus({preventScroll:true});
    },{once:true});
    dialog.querySelector('[data-draft-close]').onclick=()=>dialog.close();
    dialog.querySelector('[data-draft-clear]').onclick=()=>{
      interaction.clear();draw(null,'مُسحت المسودة المحلية.');dialog.querySelector('input').focus();
    };
    const form=dialog.querySelector('[data-draft-turn]'),input=form.querySelector('input');
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const text=input.value;input.value='';
      if(accountAssistant?.handle(text)){input.focus();return;}
      const answer=interaction.submit(text);
      draw(answer.draft,answer.message);
      if(answer.navigation==='profile'&&typeof showAccount==='function'){opener=null;dialog.close();showAccount();return;}
      if(answer.navigation==='settings'&&typeof showSettings==='function'){opener=null;dialog.close();showSettings();return;}
      input.focus();
    });
    dialog.showModal();
    draw(interaction.snapshot(),'مثال: المطار بكرة الساعة ٧.');
    input.focus();
  }
  document.addEventListener('click',event=>{
    const trigger=event.target.closest?.('[data-open-trip-draft]');
    if(trigger)open(trigger);
  });
  window.addEventListener('mishwar-account-reset',()=>{interaction.clear();opener=null;if(dialog?.open)dialog.close();});
})();
