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
  let panel=null,modalTitle='';
  const focus=()=>{};
  function createPanel(){
    const fields=new Map();
    const input={focus,value:''};
    const form={querySelector:()=>input,addEventListener(_,fn){this.submit=fn}};
    return {open:false,fields,input,form,setAttribute(){},remove(){},
      addEventListener(_,fn){this.onclose=fn},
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
  assert.match(modalTitle,/تجربة حوار نصية/);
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
