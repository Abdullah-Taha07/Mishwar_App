/* Local Arabic dialogue contract. Adapters may supply confirmed text only. */
(() => {
  'use strict';
  let sequence = 0;
  const hourWords = {واحد:'1',واحدة:'1',اثنين:'2',اثنتين:'2',تنين:'2',ثلاث:'3',ثلاثة:'3',تلاتة:'3',
    اربعة:'4',اربع:'4',خمسة:'5',خمس:'5',ستة:'6',ست:'6',سبعة:'7',سبع:'7',تمانية:'8',ثمانية:'8',ثماني:'8',ثمان:'8',
    تسعة:'9',تسع:'9',عشرة:'10'};
  const normalize = text => text.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g,'')
    .replace(/[أإآٱ]/g,'ا').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660))
    .replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0))
    .replace(/[^\p{L}\p{N}:\s]/gu,' ').replace(/\s+/g,' ').trim()
    .split(' ').map(token=>Object.hasOwn(hourWords,token)?hourWords[token]:token).join(' ');
  const dayLabels = {today:'اليوم',tomorrow:'غدًا',dayAfterTomorrow:'بعد غد'};
  const periodLabels = {am:'صباحًا',pm:'مساءً'};
  const complete = draft => !!(draft?.destination && (draft.now || (draft.day && draft.hour !== null && draft.period)));
  const view = draft => !draft ? null : Object.freeze({
    ...draft,
    dayLabel:draft.now ? 'اليوم' : dayLabels[draft.day] || '',
    timeLabel:draft.now ? 'الآن' : draft.hour === null ? '' : String(draft.hour) + ':' + String(draft.minute).padStart(2,'0') +
      (draft.period ? ' ' + periodLabels[draft.period] : ''),
    readyForReview:complete(draft),
  });
  function createTripDraftDialogue(){
    let draft = null;
    const clear = () => {draft=null;};
    const result = (message, navigation=null) => Object.freeze({draft:view(draft),message,navigation});
    const newDraft = () => ({id:'draft-'+(++sequence),destination:null,day:null,hour:null,minute:0,period:null,now:false});
    function nextQuestion(){
      if(!draft.destination)return 'ما وجهتك؟ قل مثلًا «الوجهة محطة المترو».';
      if(draft.now)return 'المسودة للانطلاق الآن. اختر الوجهة من البحث، ولم يُرسل أي طلب حجز.';
      if(!draft.day)return 'متى تبي تنطلق؟ الحين أو في موعد لاحق؟';
      if(draft.hour === null)return 'الساعة كم؟';
      if(!draft.period)return 'الساعة ' + draft.hour + ' صباحًا أم مساءً؟';
      return 'المسودة جاهزة للمراجعة. لم يُرسل أي طلب حجز.';
    }
    function submit(value){
      if(typeof value!=='string'||value.length>240)return result('اكتب عبارة قصيرة، حتى ٢٤٠ حرفًا.');
      const text=normalize(value);
      if(!text)return result('اكتب وجهتك والوقت أو أجب عن السؤال.');
      if(/^(?:افتح )?(?:الاعدادات|اعدادات التطبيق)$/.test(text))
        return result('سأفتح إعدادات التطبيق.', 'settings');
      if(/^(?:افتح )?(?:حسابي|ملفي|الملف الشخصي)$/.test(text))
        return result('سأفتح حسابك.', 'profile');
      if(/^(?:امسح|الغي|احذف) (?:هذه )?المسودة$/.test(text)){
        clear();return result('مُسحت المسودة المحلية. لم يُلغَ أي مشوار.');
      }
      if(/^(?:احجز|اكد|اعتمد|ارسل)(?: (?:الان|المشوار|الطلب|الحجز))?$/.test(text))
        return result('هذه مسودة فقط. راجع التفاصيل وأكمل الحجز يدويًا من واجهة الحجز.');
      if(/(?:^|\s)(?:لا|مش|مو|بدون) (?:اروح |ابغى |عايز )?(?:الى )?(?:المطار|مطار)(?=\s|$)/.test(text))
        return result('لم أغيّر الوجهة. اذكر الوجهة المطلوبة بوضوح.');
      if(/(?:^|\s)(?:الغ|الغي|احذف|ادفع|حول|غير كلمة)(?=\s|$)/.test(text))
        return result('هذا الحوار يُعد مسودة الرحلة فقط، ولا يغيّر حسابك أو ينفذ عمليات.');
      if(/^(?:لا|ما|مش|مو|مب) (?:ابغى|ابي|عايز|عاوز|ودني|وصلني)(?: |$)/.test(text))
        return result('لم أغيّر المسودة. اذكر الوجهة والموعد المطلوبين بوضوح.');
      // A narrowly scoped spoken-style request prepares a destination now, never a booking.
      const immediateTrip=value.trim().match(/^(?:(?:أبغى|أبي|عايز|عاوز)\s+(?:أروح|اروح)|ودّ?ني|وصلني)\s+(?:(?:إلى|الى)\s+)?(.+?)\s+(?:الآن|الان|الحين|دلوقتي)[.!؟]?$/u);
      if(immediateTrip){
        const label=immediateTrip[1].trim().replace(/\s+/g,' ');
        const words=normalize(label);
        if(label.length<2||label.length>100||!/^\p{L}[\p{L}\p{M}\p{N} -]*$/u.test(label)||
          /(?:^| )(?:لا|مش|مو|غير|بدون|بكر[هةاى]|غدا?|اليوم|بعد|الان|الحين|دلوقتي|الساع[هة]|صباحا|مساء|مساءا|و?(?:احجز|ادفع|الغي|اكد|احذف|ارسل))(?: |$)/.test(words))
          return result('قل اسم الوجهة وموعد الانطلاق بوضوح. لم أغيّر المسودة.');
        if(!draft)draft=newDraft();
        Object.assign(draft,{destination:label,now:true,day:null,hour:null,minute:0,period:null});
        return result(nextQuestion());
      }
      const explicitDestination=value.trim().match(/^(?:(?:الوجه[هة]|(?:غيّ?ر|عدّ?ل) الوجه[هة](?: (?:إلى|الى|إلي|الي))?|(?:خلّ?ي|خل) الوجه[هة])(?:\s*[:：]\s*|\s+))(.+)$/u);
      if(explicitDestination){
        const label=explicitDestination[1].trim().replace(/ +/g,' ');
        const words=normalize(label);
        if(label.length<2||label.length>100||!/^\p{L}[\p{L}\p{M}\p{N} -]*$/u.test(label))
          return result('اذكر اسم مكان واضحًا مثل «الوجهة محطة المترو». لم أغيّر المسودة.');
        if(/(?:^| )(?:بكر[هةاى]|غدا?|اليوم|الان|الحين|دلوقتي|الساع[هة]|صباحا|مساء|مساءا|احجز|ادفع|الغي|اكد)(?: |$)/.test(words))
          return result('اذكر الوجهة وحدها أولًا، ثم قل متى تبي تنطلق. لم أغيّر المسودة.');
        if(!draft)draft=newDraft();
        draft.destination=label;
        return result(nextQuestion());
      }
      const destination=/(?:^|\s)(?:(?:ال)?مطار|للمطار|بالمطار)(?=\s|$)/.test(text)?'المطار':null;
      const day=/(?:^|\s)بعد (?:بكر[هةاى]|غدا?)(?=\s|$)/.test(text)?'dayAfterTomorrow':
        /(?:^|\s)(?:بكر[هةاى]|غدا?)(?=\s|$)/.test(text)?'tomorrow':
        /(?:^|\s)اليوم(?=\s|$)/.test(text)?'today':null;
      const morning=/(?:^|\s)(?:صباح(?:ا)?|الصباح|صبح|الصبح|بالصبح|بالصباح|الفجر)(?=\s|$)/.test(text);
      const evening=/(?:^|\s)و?(?:مساء(?:ا)?|المساء|بالمساء|الليل|بالليل|ليلا|ليل)(?=\s|$)/.test(text);
      if(morning&&evening)return result('هل تقصد صباحًا أم مساءً؟ لم أغيّر المسودة.');
      let period=morning?'am':evening?'pm':null;
      const time=text.match(/(?:^|\s)(?:الساع[هة]|ساع[هة]|خليها|خلها|خله|اجعلها|خلي الساع[هة]|الى الساع[هة])\s+(\d{1,2})(?::(\d{1,2}))?(?=\s|$)/)
        || text.match(/^(\d{1,2})(?::(\d{1,2}))?(?=\s|$)/);
      let hour=null,minute=0;
      if(time){
        hour=Number(time[1]);minute=Number(time[2]||0);
        if(hour>23||minute>59)return result('اكتب وقتًا صالحًا، مثل «الساعة ٧» أو «١٩:٣٠».');
        if(hour===0){if(period==='pm')return result('الوقت والفترة غير متطابقين. اذكر الوقت مرة أخرى.');hour=12;period='am';}
        else if(hour>12){if(period==='am')return result('الوقت والفترة غير متطابقين. اذكر الوقت مرة أخرى.');hour-=12;period='pm';}
      }
      const nowWord='(?:الان|الحين|دلوقتي)';
      if(new RegExp('(?:^| )(?:لا|مش|مو|موش|مب|ليس|غير) '+nowWord+'(?: |$)').test(text))
        return result('متى تبي تنطلق؟ لم أغيّر الموعد.');
      const asksNow=new RegExp('^(?:(?:خليها|خلها|الانطلاق) )?'+nowWord+'$').test(text)||
        (!!destination&&new RegExp(' '+nowWord+'$').test(text));
      if(asksNow&&(day||time||period))return result('هل تبي تنطلق الآن أم في الموعد المذكور؟ لم أغيّر المسودة.');
      if(!destination&&!day&&!time&&!period&&!asksNow)
        return result(draft?nextQuestion():'جرّب «أبغى أروح المطار بكرة الساعة ٧».');
      if(!draft)draft=newDraft();
      if(destination)draft.destination=destination;
      if(asksNow){
        Object.assign(draft,{now:true,day:null,hour:null,minute:0,period:null});
      }else if(day||time||period){
        draft.now=false;
      }
      if(day)draft.day=day;
      if(time){draft.hour=hour;draft.minute=minute;}
      if(period)draft.period=period;
      return result(nextQuestion());
    }
    return Object.freeze({submit,clear,snapshot:()=>view(draft)});
  }
  globalThis.MishwarTripDraftDialogue=Object.freeze({create:createTripDraftDialogue});
})();
