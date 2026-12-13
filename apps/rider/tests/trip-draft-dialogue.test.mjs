import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
function sandbox(){
  const box = vm.createContext({});
  vm.runInContext(read('trip-draft-dialogue.js'),box);
  return box;
}

test('Arabic destination, spoken-style time and correction remain in one local draft',()=>{
  const assistant=sandbox().MishwarTripDraftDialogue.create();
  const first=assistant.submit('أبغى أروح المطار بكرة الساعة سبعة');
  assert.equal(first.draft.destination,'المطار');assert.equal(first.draft.day,'tomorrow');
  assert.equal(first.draft.hour,7);assert.equal(first.draft.period,null);
  assert.match(first.message,/صباحًا أم مساءً/);assert.equal(first.draft.readyForReview,false);
  const clarified=assistant.submit('بالليل');
  assert.equal(clarified.draft.id,first.draft.id);assert.equal(clarified.draft.timeLabel,'7:00 مساءً');
  assert.equal(clarified.draft.readyForReview,true);
  const corrected=assistant.submit('خليها تمانية');
  assert.equal(corrected.draft.id,first.draft.id);assert.equal(corrected.draft.timeLabel,'8:00 مساءً');
  assert.equal(corrected.draft.destination,'المطار');assert.equal(corrected.draft.day,'tomorrow');
  assert.match(corrected.message,/لم يُرسل/);
  assert.match(assistant.submit('احجز الآن').message,/يدويًا/);
  assert.equal(assistant.snapshot().id,first.draft.id);
});

test('spoken-style immediate requests stage custom destinations and never book',()=>{
  const assistant=sandbox().MishwarTripDraftDialogue.create();
  const scheduled=assistant.submit('المطار بكرة الساعة ٧ مساء');
  for(const phrase of ['أبغى أروح محطة المترو الحين','أبي أروح إلى مستشفى الملك فيصل الآن','ودّني المتحف الوطني دلوقتي']){
    const turn=assistant.submit(phrase);
    assert.equal(turn.draft.id,scheduled.draft.id);
    assert.equal(turn.draft.now,true);
    assert.equal(turn.draft.day,null);
    assert.equal(turn.draft.hour,null);
    assert.equal(turn.draft.period,null);
    assert.equal(turn.draft.readyForReview,true);
    assert.match(turn.message,/لم يُرسل أي طلب حجز/);
  }
  const previous=assistant.snapshot();
  for(const phrase of ['لا أبغى أروح المحطة الحين','لا أبغى أروح المطار الحين','أبغى أروح المتحف بكرة الساعة ٨ الحين','ودّني المتحف مش الحين','ودّني واحجز المتحف الحين']){
    assert.equal(assistant.submit(phrase).draft.destination,previous.destination,phrase);
    assert.deepEqual(assistant.snapshot(),previous,phrase);
  }
});
test('missing, ambiguous, invalid and corrected times never fabricate a ready draft',()=>{
  const assistant=sandbox().MishwarTripDraftDialogue.create();
  assert.match(assistant.submit('المطار').message,/متى/);
  assert.match(assistant.submit('غدًا').message,/الساعة كم/);
  assert.match(assistant.submit('الساعة ٢٥:٧٠').message,/وقتًا صالحًا/);
  assert.equal(assistant.snapshot().hour,null);
  assert.equal(assistant.submit('الساعة ٧').draft.period,null);
  assert.equal(assistant.submit('خليها ٨').draft.period,null);
  assert.match(assistant.submit('الصباح والمساء').message,/صباحًا أم مساءً/);
  assert.equal(assistant.snapshot().readyForReview,false);
  const resolved=assistant.submit('الساعة ٢٠:١٥');
  assert.equal(resolved.draft.timeLabel,'8:15 مساءً');
  assert.equal(resolved.draft.readyForReview,true);
  assert.ok(Object.isFrozen(resolved.draft));
});

test('only an exact allowlisted navigation intent is emitted; there is no booking capability',()=>{
  const assistant=sandbox().MishwarTripDraftDialogue.create();
  assert.equal(assistant.submit('افتح الإعدادات').navigation,'settings');
  assert.equal(assistant.submit('افتح حسابي').navigation,'profile');
  assert.equal(assistant.submit('لا تفتح الإعدادات').navigation,null);
  assert.equal(assistant.submit('افتح الإعدادات وغير كلمة المرور').navigation,null);
  assert.match(assistant.submit('أدفع الفاتورة').message,/لا يغيّر حسابك/);
  assert.equal(assistant.snapshot(),null);
  assert.equal(assistant.submit('لا أروح المطار').draft,null);
  const start=assistant.submit('المطار بعد بكرة الساعة ٨ صباحا');
  assert.equal(start.draft.day,'dayAfterTomorrow');
  assert.match(assistant.submit('امسح المسودة').message,/لم يُلغَ/);
  assert.equal(assistant.snapshot(),null);
  assert.notEqual(assistant.submit('المطار اليوم الساعة ٨').draft.id,start.draft.id);
  assert.deepEqual(Object.keys(assistant).sort(),['clear','snapshot','submit']);
});

test('home entry drives the actual dialog form, visible draft updates, navigation and reset',()=>{
  const html=read('index.html'), app=read('app.js');
  assert.match(app,/data-open-trip-draft/);
  assert.ok(html.indexOf('trip-draft-dialogue.js')<html.indexOf('trip-draft-entry.js'));
  const box=sandbox(), handlers=new Map(), navigation=[];
  box.Event=Event;
  let panel=null,modalTitle='';
  const focus=()=>{};
  function createPanel(){
    const fields=new Map();
    const input={focus,value:''};
    const form={querySelector:()=>input,addEventListener(_,fn){this.submit=fn}};
    return {open:false,fields,input,form,setAttribute(){},remove(){},
      addEventListener(key,fn){if(key==='close')this.onclose=fn;},
      dispatchEvent(){},
      close(){this.open=false;this.onclose({currentTarget:this})},
      showModal(){this.open=true;modalTitle=this.innerHTML},
      querySelector(selector){
        if(selector==='input')return input;
        if(selector==='[data-draft-turn]')return form;
        if(!fields.has(selector))fields.set(selector,{});
        return fields.get(selector);
      }
    };
  }
  Object.assign(box,{
    document:{body:{append(value){panel=value}},createElement:createPanel,addEventListener:(key,fn)=>handlers.set(key,fn)},
    addEventListener:(key,fn)=>handlers.set(key,fn),
    showSettings:()=>navigation.push('settings'),showAccount:()=>navigation.push('profile'),
    fetch(){throw Error('Draft opened the network')},
  });
  box.window=box;
  vm.runInContext(read('trip-draft-entry.js'),box);
  const hit=()=>handlers.get('click')({target:{closest:()=>({focus,isConnected:true})}});
  const turn=value=>{panel.input.value=value;panel.form.submit({preventDefault(){}})};
  const field=name=>panel.querySelector('[data-draft-value="'+name+'"]').textContent;
  hit();
  assert.match(modalTitle,/العربية محليًا/);
  turn('المطار بكرة الساعة ٧');assert.equal(field('time'),'7:00');
  assert.match(panel.querySelector('[data-draft-status]').textContent,/صباحًا أم مساءً/);
  turn('الصبح');turn('خليها ٨');assert.equal(field('time'),'8:00 صباحًا');
  assert.equal(panel.querySelector('[data-draft-review]').hidden,false);
  turn('أكّد');assert.equal(panel.open,true);
  turn('افتح الإعدادات');assert.deepEqual(navigation,['settings']);assert.equal(panel.open,false);
  hit();assert.equal(field('time'),'8:00 صباحًا','reopening retains the same local draft');
  handlers.get('mishwar-account-reset')();assert.equal(panel.open,false);
  hit();assert.equal(field('destination'),'غير محدد');
});

function voiceHarness({support='available',localVoice=true}={}){
  const box=sandbox(), handlers=new Map(), speech=[], requests=[];
  const input={value:'',focus(){}};
  const form={querySelector:()=>input,addEventListener(_,fn){this.submit=fn}};
  const fields=new Map(), events=new Map();
  let active=null, stops=0, enquiries=0, seq=0;
  const timers=new Map();
  class Recognition{
    get processLocally(){return this.local;}
    set processLocally(value){this.local=value;}
    static available(request){requests.push(request);enquiries++;return Promise.resolve(support);}
    start(){active=this;}
    abort(){stops++;}
  }
  const field=selector=>{
    if(selector==='input')return input;
    if(selector==='[data-draft-turn]')return form;
    if(!fields.has(selector))fields.set(selector,{});
    return fields.get(selector);
  };
  const panel={open:false,setAttribute(){},remove(){},showModal(){this.open=true;},
    querySelector:field,addEventListener:(key,fn)=>events.set(key,fn),
    dispatchEvent:event=>events.get(event.type)?.(event),
    close(){this.open=false;events.get('close')({currentTarget:this});}};
  Object.assign(box,{Event,SpeechRecognition:Recognition,
    setTimeout(fn,delay){const id=++seq;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
    SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
    speechSynthesis:{
      getVoices:()=>[{lang:'ar-SA',localService:false},{lang:'en',localService:true},
        ...(localVoice?[{lang:'ar-EG',localService:true},{lang:'ar-SA',localService:true}]:[])],
      speak:reply=>speech.push(reply),cancel:()=>stops++,
    },
    document:{body:{append(){}},createElement:()=>panel,addEventListener:(k,v)=>handlers.set(k,v)},
    addEventListener:(k,v)=>handlers.set(k,v),
    fetch(){throw Error('Voice draft opened the network');}});
  box.window=box;
  vm.runInContext(read('trip-draft-entry.js'),box);
  handlers.get('click')({target:{closest:()=>({})}});
  return {input,field,speech,requests,handlers,timers,
    visible(value){box.document.hidden=!value;handlers.get('visibilitychange')();},expire(){for(const t of [...timers.values()])t.fn();},active:()=>active,stops:()=>stops,enquiries:()=>enquiries,
    mic:(trusted=true)=>field('[data-draft-mic]').onclick({isTrusted:trusted}),
    listen:()=>field('[data-draft-listen]').onclick({isTrusted:true}),
    turn:()=>form.submit({preventDefault(){}}),
    result(text,isFinal=true){active.onresult({resultIndex:0,results:[{0:{transcript:text},isFinal}]});},
  };
}

test('local Arabic dictation only stages final text; the rider must submit each turn',async()=>{
  const f=voiceHarness();
  await f.mic(false);assert.equal(f.enquiries(),0);
  await f.mic();assert.equal(f.requests[0].processLocally,true);
  assert.equal(f.requests[0].langs[0],'ar-SA');
  assert.equal(f.active().processLocally,true);
  assert.equal(f.active().interimResults,false);
  f.result('المطار',false);assert.equal(f.input.value,'');
  f.result('المطار بكرة الساعة سبعة');
  assert.equal(f.field('[data-draft-value="destination"]').textContent,'غير محدد');
  f.turn();
  assert.equal(f.field('[data-draft-value="destination"]').textContent,'المطار');
  assert.match(f.field('[data-draft-status]').textContent,/صباحًا أم مساءً/);
  f.listen();
  assert.equal(f.speech[0].voice.lang,'ar-SA');assert.equal(f.speech[0].voice.localService,true);
  assert.match(f.speech[0].text,/صباحًا أم مساءً/);
  await f.mic();f.result('بالليل');f.turn();
  await f.mic();f.result('خليها ثمانية');f.turn();
  assert.equal(f.field('[data-draft-value="time"]').textContent,'8:00 مساءً');
});

test('missing local languages never start remote recognition or send speech to a remote voice',async()=>{
  const f=voiceHarness({support:'downloadable',localVoice:false});
  await f.mic();assert.equal(f.active(),null);
  assert.match(f.field('[data-voice-status]').textContent,/الكتابة/);
  f.listen();assert.equal(f.speech.length,0);
  f.input.value='المطار بكرة الساعة ٧';f.turn();
  assert.equal(f.field('[data-draft-value="time"]').textContent,'7:00');
});

test('typing during capture, rejected permission and account reset do not submit or resurrect captured text',async()=>{
  const f=voiceHarness();
  await f.mic();f.input.value='يدوي';f.result('المطار');
  assert.equal(f.input.value,'يدوي');f.active().onerror({error:'not-allowed'});
  assert.match(f.field('[data-voice-status]').textContent,/تعذّر/);
  f.active().onend();
  f.input.value='';await f.mic();
  f.handlers.get('mishwar-account-reset')();
  f.result('المطار بكرة');
  assert.equal(f.input.value,'');
  assert.ok(f.stops()>0);
});

test('immediate Arabic ride draft stays unbooked and switches safely to or from scheduling',()=>{
  for(const word of ['الآن','الحين','دلوقتي']){
    const engine=sandbox().MishwarTripDraftDialogue.create();
    const immediate=engine.submit('أبغى المطار '+word);
    assert.equal(immediate.draft.readyForReview,true);
    assert.equal(immediate.draft.timeLabel,'الآن');
    assert.match(immediate.message,/لم يُرسل/);
    assert.match(engine.submit('احجز الآن').message,/يدويًا/);
    const conflicting=engine.submit('المطار بكرة '+word);
    assert.match(conflicting.message,/لم أغيّر/);
    assert.equal(conflicting.draft.timeLabel,'الآن');
    assert.match(engine.submit('المطار مو '+word).message,/لم أغيّر الموعد/);
    const scheduled=engine.submit('بكرة الساعة سبعة مساءً');
    assert.equal(scheduled.draft.id,immediate.draft.id);
    assert.equal(scheduled.draft.timeLabel,'7:00 مساءً');
    assert.equal(engine.submit('خلها '+word).draft.period,null);
    assert.equal(engine.submit('بكرة').draft.readyForReview,false);
  }
});

test('explicit custom Arabic destination can change without losing the draft timing',()=>{
  const engine=sandbox().MishwarTripDraftDialogue.create();
  const first=engine.submit('الوجهة: محطة مركز الملك عبدالله المالي');
  assert.equal(first.draft.destination,'محطة مركز الملك عبدالله المالي');
  assert.match(first.message,/متى تبي تنطلق/);
  const immediate=engine.submit('الحين');
  const changed=engine.submit('غيّر الوجهة إلى حي العارض');
  assert.equal(changed.draft.id,immediate.draft.id);
  assert.equal(changed.draft.timeLabel,'الآن');
  assert.equal(changed.draft.destination,'حي العارض');
  assert.match(engine.submit('الوجهة المترو بكرة').message,/الوجهة وحدها/);
  assert.equal(engine.submit('الوجهة: <قيمة>').draft.destination,'حي العارض');
  assert.equal(engine.submit('الوجهة '+ 'ا'.repeat(101)).draft.destination,'حي العارض');
});


test('voice can be stopped while waiting for device support; late responses cannot start the microphone',async()=>{
  let completeSupport;
  const f=voiceHarness({support:new Promise(resolve=>{completeSupport=resolve;})});
  const first=f.mic();
  assert.equal(f.field('[data-draft-mic]').textContent,'أوقف الاستماع');
  await f.mic();
  completeSupport('available');await first;
  assert.equal(f.active(),null);
  assert.equal(f.timers.size,0);
  assert.equal(f.field('[data-draft-mic]').textContent,'تكلّم');
});

test('mic stays recoverable even when the browser never signals that capture ended',async()=>{
  const f=voiceHarness();
  await f.mic();assert.match(f.field('[data-voice-status]').textContent,/بانتظار الميكروفون/);
  f.active().onstart();assert.match(f.field('[data-voice-status]').textContent,/أسمعك/);
  assert.equal([...f.timers.values()][0].delay,15000);
  f.expire();assert.equal(f.stops(),1);
  f.result('المطار');assert.equal(f.input.value,'');
  assert.match(f.field('[data-voice-status]').textContent,/انتهى وقت الاستماع/);
  assert.equal(f.timers.size,0);
  await f.mic();assert.equal(f.enquiries(),2);
});

test('backgrounding silences the local microphone and playback, retaining the rider draft',async()=>{
  const f=voiceHarness();
  f.input.value='المطار بكرة الساعة سبعة';f.turn();
  await f.mic();
  const before=f.stops();
  f.visible(false);
  assert.equal(f.stops(),before+1);
  assert.equal(f.timers.size,0);
  f.result('الوجهة محطة المترو');
  assert.equal(f.input.value,'');
  assert.equal(f.field('[data-draft-value="destination"]').textContent,'المطار');
  f.visible(true);assert.equal(f.enquiries(),1);
  f.listen();assert.equal(f.speech.length,1);
  f.handlers.get('pagehide')();
  assert.equal(f.stops(),before+2);
  f.speech[0].onend();
  assert.match(f.field('[data-voice-status]').textContent,/توقف الصوت/);
});

test('a delayed microphone availability check cannot start after leaving the screen',async()=>{
  let allow;
  const f=voiceHarness({support:new Promise(resolve=>{allow=resolve;})});
  const capture=f.mic();
  f.visible(false);f.visible(true);
  allow('available');await capture;
  assert.equal(f.active(),null);
  assert.equal(f.field('[data-draft-mic]').textContent,'تكلّم');
  assert.match(f.field('[data-voice-status]').textContent,/توقف الصوت/);
});

test('rider can stop the spoken reply without starting a duplicate or stopping the written draft',()=>{
  const f=voiceHarness();
  f.input.value='المطار الحين';f.turn();
  f.listen();assert.equal(f.field('[data-draft-listen]').textContent,'أوقف الرد');
  f.speech[0].onstart();assert.match(f.field('[data-voice-status]').textContent,/تشغيل الرد/);
  f.listen();assert.equal(f.speech.length,1);assert.equal(f.stops(),1);
  assert.equal(f.field('[data-draft-listen]').textContent,'اسمع الرد');
  assert.equal(f.field('[data-draft-value="destination"]').textContent,'المطار');
  f.speech[0].onend();assert.match(f.field('[data-voice-status]').textContent,/توقفت/);
  assert.equal(f.timers.size,0);
});

test('stalled spoken reply returns control and stale callbacks cannot overwrite a retry',()=>{
  const f=voiceHarness();
  f.listen();assert.equal([...f.timers.values()][0].delay,6000);
  f.expire();assert.equal(f.stops(),1);
  assert.match(f.field('[data-voice-status]').textContent,/تأخرت/);
  f.listen();assert.equal(f.speech.length,2);
  f.speech[0].onstart();f.speech[0].onend();
  assert.match(f.field('[data-voice-status]').textContent,/بدء قراءة/);
  f.speech[1].onstart();assert.equal([...f.timers.values()][0].delay,30000);
  f.expire();assert.equal(f.stops(),2);
  assert.equal(f.field('[data-draft-listen]').textContent,'اسمع الرد');
  assert.equal(f.timers.size,0);
});
