/* Explicit on-device Arabic input and output for the local draft. */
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
    dialog.querySelector('[data-draft-find]').hidden=!state?.destination;
  }
  function bindVoice(panel, input){
    const status=panel.querySelector('[data-voice-status]');
    const mic=panel.querySelector('[data-draft-mic]');
    const listen=panel.querySelector('[data-draft-listen]');
    const synth=window.speechSynthesis;
    const Recognition=window.SpeechRecognition;
    const unavailable='الصوت العربي المحلي غير متاح هنا. تقدر تكمل بالكتابة.';
    const failed='تعذّر تشغيل الصوت المحلي. تقدر تكمل بالكتابة.';
    let recognition=null, utterance=null, epoch=0, micTimer=null, replyTimer=null;
    function resetMic(){
      if(micTimer!==null)clearTimeout(micTimer);
      micTimer=null;mic.textContent='تكلّم';
    }
    function clearReply(){
      if(replyTimer!==null)clearTimeout(replyTimer);
      replyTimer=null;utterance=null;listen.textContent='اسمع الرد';
    }
    function stop(){
      epoch++;
      resetMic();
      if(recognition){const active=recognition;recognition=null;try{active.abort();}catch{}}
      if(utterance){clearReply();try{synth.cancel();}catch{}}
      mic.disabled=false;
      status.textContent='';
    }
    mic.onclick=async event=>{
      if(!event.isTrusted||!panel.open||document.hidden)return;
      if(micTimer!==null){stop();status.textContent='توقف الاستماع. تقدر تكمل بالكتابة.';return;}
      stop();
      const attempt=epoch, initialInput=input.value;
      mic.textContent='أوقف الاستماع';
      micTimer=setTimeout(()=>{
        if(attempt!==epoch)return;
        stop();
        if(panel.open)status.textContent='انتهى وقت الاستماع. جرّب مرة ثانية أو أكمل بالكتابة.';
      },15000);
      status.textContent='جارٍ التحقق من دعم العربية على جهازك…';
      try{
        if(!Recognition||typeof Recognition.available!=='function'||
            !('processLocally' in Recognition.prototype)){
          status.textContent=unavailable;return;
        }
        const lang='ar-SA';
        const support=await Recognition.available({langs:[lang],processLocally:true});
        if(attempt!==epoch||!panel.open)return;
        if(support!=='available'){status.textContent=unavailable;return;}
        const active=new Recognition();
        recognition=active;
        active.processLocally=true;
        if(active.processLocally!==true)throw Error('Local recognition required');
        active.lang=lang;active.continuous=false;active.interimResults=false;
        const current=()=>attempt===epoch&&panel.open&&recognition===active;
        active.onresult=event=>{
          if(!current())return;
          const result=event.results?.[event.resultIndex];
          const transcript=result?.[0]?.transcript?.trim();
          if(!result?.isFinal||!transcript)return;
          if(input.value!==initialInput||initialInput.trim()){
            status.textContent='احتفظت بالنص المكتوب. امسحه أولًا إذا تبي تُملي نصًا جديدًا.';return;
          }
          if(transcript.length>240){status.textContent='جرّب عبارة أقصر أو أكمل بالكتابة.';return;}
          input.value=transcript;
          status.textContent='راجع النص ثم اضغط إرسال للمساعد.';
        };
        active.onstart=()=>{if(current())status.textContent='أسمعك الآن…';};
        active.onerror=event=>{
          if(!current())return;
          stop();
          status.textContent=event?.error==='not-allowed'||event?.error==='service-not-allowed'
            ?'تعذّر استخدام الميكروفون. راجع إذن الميكروفون أو أكمل بالكتابة.'
            :failed;
        };
        active.onend=()=>{
          if(!current())return;
          recognition=null;resetMic();
          if(['أسمعك الآن…','بانتظار الميكروفون…'].includes(status.textContent))
            status.textContent='لم ألتقط عبارة. جرّب مرة ثانية أو اكتبها.';
        };
        status.textContent='بانتظار الميكروفون…';active.start();
      }catch{
        if(attempt===epoch&&panel.open){recognition=null;status.textContent=failed;}
      }finally{
        if(attempt===epoch&&!recognition)resetMic();
      }
    };
    listen.onclick=event=>{
      if(!event.isTrusted||!panel.open||document.hidden)return;
      if(utterance){stop();status.textContent='توقفت قراءة الرد.';return;}
      stop();
      try{
        const voices=(synth?.getVoices()||[]).filter(voice=>voice.localService===true&&/^ar(?:-|$)/i.test(voice.lang));
        const voice=voices.find(voice=>voice.lang.toLowerCase()==='ar-sa')||voices[0];
        const message=panel.querySelector('[data-draft-status]').textContent;
        if(!voice||!window.SpeechSynthesisUtterance||!message){status.textContent=unavailable;return;}
        const reply=new window.SpeechSynthesisUtterance(message);
        reply.voice=voice;reply.lang=voice.lang;
        utterance=reply;
        const stalled=()=>{
          if(utterance!==reply)return;
          stop();
          status.textContent='تأخرت قراءة الرد. تقدر تقرأه أو تعيد تشغيله.';
        };
        reply.onstart=()=>{
          if(utterance!==reply)return;
          clearTimeout(replyTimer);
          replyTimer=setTimeout(stalled,30000);
          status.textContent='تشغيل الرد…';
        };
        reply.onend=()=>{if(utterance===reply){clearReply();status.textContent='';}};
        reply.onerror=()=>{if(utterance===reply){clearReply();status.textContent=failed;}};
        replyTimer=setTimeout(stalled,6000);
        listen.textContent='أوقف الرد';
        status.textContent='جارٍ بدء قراءة الرد…';synth.speak(reply);
      }catch{stop();status.textContent=failed;}
    };
    panel.addEventListener('mishwar-voice-background',()=>{
      if(!recognition&&!utterance&&micTimer===null)return;
      stop();
      status.textContent='توقف الصوت عند مغادرة الشاشة. اضغط تكلّم أو اسمع الرد للبدء مجددًا.';
    });
    return stop;
  }
  function open(trigger){
    if(dialog?.open)return;
    opener=trigger;
    dialog=document.createElement('dialog');
    dialog.className='trip-draft-dialog';dialog.id='mishwar-trip-draft';
    dialog.setAttribute('dir','rtl');dialog.setAttribute('aria-labelledby','trip-draft-title');
    dialog.innerHTML='<div class="trip-draft-heading"><h2 id="trip-draft-title">مساعد المشوار</h2><button type="button" class="secondary" data-draft-close>إغلاق</button></div><p class="feature-intro">اكتب أو استخدم صوت جهازك إذا كان يدعم العربية محليًا. لا حجز تلقائي.</p><dl class="trip-draft-values"><div><dt>الوجهة</dt><dd data-draft-value="destination"></dd></div><div><dt>اليوم</dt><dd data-draft-value="day"></dd></div><div><dt>الوقت</dt><dd data-draft-value="time"></dd></div></dl><p data-draft-status role="status"></p><section data-account-assistant hidden aria-label="مساعد الحساب"></section><form data-draft-turn><label for="trip-draft-input">اكتب طلبك أو إجابتك</label><input id="trip-draft-input" name="turn" maxlength="240" required placeholder="المطار بكرة الساعة ٧"><button class="primary" type="submit">إرسال للمساعد</button></form><div class="trip-account-actions"><button class="secondary" type="button" data-draft-mic>تكلّم</button><button class="secondary" type="button" data-draft-listen>اسمع الرد</button></div><p data-voice-status role="status"></p><p data-draft-review hidden>هذه مسودة، وليست رحلة مجدولة.</p><button class="secondary" type="button" data-draft-find hidden>ابحث عن هذه الوجهة</button><button class="secondary trip-draft-reset" type="button" data-draft-clear>مسح المسودة</button>';
    document.body.append(dialog);
    const accountAssistant=window.MishwarRiderAccountAssistant?.mount(dialog.querySelector('[data-account-assistant]'),{
      input:dialog.querySelector('input'),
      openPhone(){opener=null;dialog.close();window.showRiderAccountSettings('phone');},
    });
    const stopVoice=bindVoice(dialog,dialog.querySelector('input'));
    dialog.addEventListener('close',event=>{
      stopVoice();
      accountAssistant?.clear();
      event.currentTarget.remove();
      if(dialog!==event.currentTarget)return;
      const previous=opener;opener=null;dialog=null;
      if(previous?.isConnected)previous.focus({preventScroll:true});
    },{once:true});
    dialog.querySelector('[data-draft-close]').onclick=()=>{stopVoice();dialog.close();};
    dialog.querySelector('[data-draft-clear]').onclick=()=>{
      stopVoice();interaction.clear();draw(null,'مُسحت المسودة المحلية.');dialog.querySelector('input').focus();
    };
    dialog.querySelector('[data-draft-find]').onclick=event=>{
      if(!event.isTrusted||!dialog.open)return;
      const query=interaction.snapshot()?.destination;
      if(!query||typeof searchMishwarDraftDestination!=='function')return;
      const previous=opener;
      stopVoice();opener=null;dialog.close();
      if(!searchMishwarDraftDestination(query,previous)&&previous?.isConnected)
        previous.focus({preventScroll:true});
    };
    const form=dialog.querySelector('[data-draft-turn]'),input=form.querySelector('input');
    form.addEventListener('submit',event=>{
      event.preventDefault();
      stopVoice();
      const text=input.value;input.value='';
      if(accountAssistant?.handle(text)){input.focus();return;}
      const answer=interaction.submit(text);
      draw(answer.draft,answer.message);
      if(answer.navigation==='profile'&&typeof showAccount==='function'){opener=null;dialog.close();showAccount();return;}
      if(answer.navigation==='settings'&&typeof showSettings==='function'){opener=null;dialog.close();showSettings();return;}
      input.focus();
    });
    dialog.addEventListener('cancel',stopVoice);
    dialog.addEventListener('mishwar-stop-voice',stopVoice);
    dialog.showModal();
    draw(interaction.snapshot(),'مثال: «الوجهة محطة المترو»، وبعدها «الحين».');
    input.focus();
  }
  document.addEventListener('click',event=>{
    const trigger=event.target.closest?.('[data-open-trip-draft]');
    if(trigger)open(trigger);
  });
  const stopBackgroundAudio=()=>{if(dialog?.open)dialog.dispatchEvent(new Event('mishwar-voice-background'));};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopBackgroundAudio();});
  window.addEventListener('pagehide',stopBackgroundAudio);
  window.addEventListener('mishwar-account-reset',()=>{interaction.clear();opener=null;if(dialog?.open){dialog.dispatchEvent(new Event('mishwar-stop-voice'));dialog.close();}});
})();
