import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script=readFileSync(new URL('../public/admin-auth.js',import.meta.url),'utf8');
const response=(status,body)=>({status,ok:status<400,json:async()=>body});
const drain=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
function mount(host,server){
 const calls=[],message={textContent:''},button={disabled:false},notices=[];
 const form={elements:{mode:{value:'owner'},email:{},password:{value:''}}};
 const gate={
  isConnected:true,classList:{add(){}},setAttribute(){},addEventListener(){},remove(){this.isConnected=false;},
  querySelector(key){return ({form,'[role=alert]':message,'.login-submit':button,select:{focus(){}},svg:{unpauseAnimations(){}},'.show-password':{},'.staff-email':{}})[key];}
 };
 const document={
  createElement:tag=>tag==='section'?gate:{},
  body:{children:[],append(){}},head:{append(){}},
  querySelector:key=>key==='header'?{append:e=>notices.push(e.textContent)}:null,
 };
 const window={};
 vm.runInNewContext(script,{window,document,location:{hostname:host},navigator:{},clearInterval(){},AbortSignal,
  matchMedia:()=>({matches:false,addEventListener(){}}),
  fetch:async(url,init)=>{calls.push([url,init]);return server(url,init,calls.length);}
 });
 return {window,gate,notices,calls,message,button,form,submit:()=>form.onsubmit({preventDefault(){}})};
}
const staging='mishwar-admin-staging.vercel.app';

test('staging identifies test credentials and explains missing owner sign-in configuration',async()=>{
 const h=mount(staging,url=>url.endsWith('/staff')?response(401,{}):response(503,{}));
 await drain();
 assert.match(h.gate.innerHTML,/بيئة تجريبية/);
 assert.match(h.message.textContent,/إعدادات الاختبار مستقلة/);
 h.form.elements.password.value='fixture';await h.submit();
 assert.equal(h.form.elements.password.value,'');
 assert.equal(h.button.disabled,false);
 assert.equal(h.calls.filter(([url])=>url.endsWith('/login')).length,1);
});

test('invalid password is distinct from a missing session and cleared immediately',async()=>{
 const h=mount('mishwar-admin-gamma.vercel.app',url=>url.endsWith('/login')?response(401,{}):response(200,{authenticated:false}));
 await drain();
 assert.doesNotMatch(h.gate.innerHTML,/بيئة تجريبية/);
 h.form.elements.password.value='wrong';const result=h.submit();
 assert.equal(h.form.elements.password.value,'');
 await result;assert.equal(h.message.textContent,'كلمة المرور غير صحيحة.');
 assert.equal(h.button.disabled,false);
});

test('staging shows a persistent test notice only after the browser receives a confirmed session',async()=>{
 let accepted=false;
 const h=mount(staging,(url,init)=>{
  if(url.endsWith('/login')){assert.equal(init.redirect,'error');assert.equal(init.credentials,'same-origin');assert.ok(init.signal);accepted=true;}
  return response(200,{authenticated:accepted});
 });
 await drain();h.form.elements.password.value='fixture';await h.submit();
 assert.equal(await h.window.mishwarAdminAuthReady,true);
 assert.equal(h.gate.isConnected,false);
 assert.equal(h.notices.length,1);
 assert.match(h.notices[0],/لا تدخل بيانات الإنتاج/);
});
