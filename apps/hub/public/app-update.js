(()=>{const key='mishwar-accepted-version';let offered=false;
function waitUntil(target,event,ready,failed,ms){
 return new Promise((resolve,reject)=>{
  let timer;
  function finish(error){clearTimeout(timer);target.removeEventListener(event,changed);error?reject(error):resolve();}
  function changed(){if(failed())finish(Error('Update failed'));else if(ready())finish();}
  target.addEventListener(event,changed);
  timer=setTimeout(()=>finish(Error('Update timeout')),ms);
  changed();
 });
}
async function confirmAppUpdate(service){
 const registration=await service?.getRegistration();
 if(!registration)return;
 const before=service.controller;
 await registration.update();
 const installing=registration.installing;
 if(installing)await waitUntil(installing,'statechange',()=>['installed','activating','activated'].includes(installing.state),()=>installing.state==='redundant',15000);
 const waiting=registration.waiting;
 if(waiting){
  const activated=waitUntil(service,'controllerchange',()=>service.controller===waiting,()=>waiting.state==='redundant',6000);
  try{waiting.postMessage({type:'ACTIVATE_UPDATE'});}catch{ /* A controller transition or deadline will settle the wait. */ }
  await activated;
 }else if(installing){
  await waitUntil(service,'controllerchange',()=>service.controller===installing,()=>installing.state==='redundant',6000);
 }else if(registration.active!==service.controller || (!service.controller&&before)){
  throw Error('Updated app is not in control');
 }
}
async function check(){if(offered||document.hidden)return;try{const r=await fetch('/version.json',{cache:'no-store'});if(!r.ok)return;const latest=await r.json();if(!latest.version)return;let previous;try{previous=localStorage.getItem(key)}catch{return}if(!previous){localStorage.setItem(key,latest.version);return}if(previous===latest.version)return;offered=true;const dialog=document.createElement('dialog');dialog.setAttribute('aria-labelledby','mishwar-update-title');dialog.style.cssText='border:0;border-radius:20px;padding:25px;max-width:400px;width:calc(100% - 36px);font:inherit;color:#083344;line-height:1.9;z-index:10000';dialog.innerHTML='<h2 id="mishwar-update-title" style="font-size:23px;margin:0 0 10px">تحديث جديد للتطبيق</h2><p style="font-size:13px;color:#6d8895">يتوفر إصدار أحدث. تحديث التطبيق يحافظ على حسابك، وتستعيد الرحلة الجارية من الخادم بعد فتحه.</p><div style="display:flex;gap:10px"><button id="accept-app-update" style="flex:1;border:0;border-radius:10px;padding:13px;background:#06b6d4;color:#083344;font:inherit;font-weight:bold">حدّث التطبيق</button><button id="skip-app-update" style="flex:1;border:1px solid #dce8ed;border-radius:10px;padding:13px;background:white;color:#64808e;font:inherit">تخطي</button></div><p id="app-update-error" style="font-size:12px"></p>';document.body.append(dialog);dialog.querySelector('#skip-app-update').onclick=()=>{dialog.close();dialog.remove()};dialog.querySelector('#accept-app-update').onclick=async e=>{e.target.disabled=true;try{await confirmAppUpdate(navigator.serviceWorker);localStorage.setItem(key,latest.version);location.reload()}catch{e.target.disabled=false;dialog.querySelector('#app-update-error').textContent='تعذر إكمال التحديث. تحقق من الاتصال وأعد المحاولة.'}};if(document.querySelector('dialog[open]')){const wait=()=>{if(!document.querySelector('dialog[open]')){dialog.showModal();document.removeEventListener('close',wait,true)}};document.addEventListener('close',wait,true)}else dialog.showModal()}catch{}}
check();window.addEventListener('pageshow',check);document.addEventListener('visibilitychange',check);
})();
