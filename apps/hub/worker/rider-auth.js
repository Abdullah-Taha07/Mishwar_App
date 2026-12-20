import{authenticaReady,sendAuthenticaOtp,verifyAuthenticaOtp}from'./authentica.js';
import{freeAuth,publicSession}from'./free-auth.js';
import{secretMatches,logEvent}from'./operations.js';import{phoneNumber}from'../public/validation.js';
import{emailChangeStatements}from'./email-auth.js';
const aj=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
export async function tokenHash(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('')}
// An account context identifier for UI isolation, never a credential or authorization claim.
export async function riderAccountKey(actor){return actor?tokenHash('rider:'+actor):null}
export function smsReady(env){return authenticaReady(env)}
export async function riderSession(env,token){if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;const hash=await tokenHash(token);const row=env.MISHWAR_PRIVATE_PILOT==='1'?null:await env.DB.prepare('SELECT actor,phone,expires_at FROM rider_sessions WHERE token_hash=? AND expires_at>?').bind(hash,new Date().toISOString()).first();if(row)return {...row,tokenHash:hash};const account=await publicSession(env,token,'rider');return account?.phoneVerified?{actor:account.actor,phone:account.phone,tokenHash:hash}:null}
async function authProfile(env,session){const p=await env.DB.prepare('SELECT name,phone,email FROM riders WHERE id=?').bind('rider:'+session.actor).first();return {name:p?.name||'',phone:session.phone,email:p?.email||''}}
async function verifyCall(env,path,form){
 if(path==='Verifications'){await sendAuthenticaOtp(env,form.To);return {status:'pending'}}
 if(path==='VerificationCheck')return {status:await verifyAuthenticaOtp(env,form.To,form.Code)?'approved':'denied'};
 throw Error('عملية SMS غير مدعومة');
}
export async function handleRiderAuth(request,env){if(request.method!=='POST'||!await secretMatches(request.headers.get('x-mishwar-key'),env.RIDER_SERVICE_KEY))return aj({error:'غير مسموح'},403);let b;try{const raw=await request.text();if(raw.length>6000)throw Error();b=JSON.parse(raw)}catch{return aj({error:'بيانات غير صالحة'},400)}
 if(env.MISHWAR_PRIVATE_PILOT==='1'&&!['password-login','session','logout'].includes(b.action))return aj({error:'التجربة مخصّصة للحسابات المجهّزة مسبقًا.',code:'PILOT_AUTH_DISABLED'},403);
 try{if(b.action?.startsWith('email-'))return await freeAuth(env,'rider',b);if(b.action?.startsWith('change-')||['phone-otp-start','phone-otp-check'].includes(b.action))return await freeAuth(env,'rider',b);if(['register','password-login','recovery-start','recovery-status','recovery-finish'].includes(b.action))return await freeAuth(env,'rider',b);const session=await riderSession(env,b.sessionToken);
 if(b.action==='session'&&!session){const free=await publicSession(env,b.sessionToken,'rider');if(free)return await freeAuth(env,'rider',b)}
 if(b.action==='session')return aj({authenticated:!!session,phoneVerified:!!session,accountKey:await riderAccountKey(session?.actor),smsConfigured:smsReady(env),profile:session?await authProfile(env,session):null});
 if(b.action==='logout'){const revoked=await freeAuth(env,'rider',b);if(!revoked.ok)return revoked;if(session){await env.DB.prepare('DELETE FROM rider_sessions WHERE token_hash=?').bind(session.tokenHash).run();await env.DB.prepare('DELETE FROM push_subscriptions WHERE session_hash=?').bind(session.tokenHash).run()}return aj({ok:true})}
 if(b.action==='profile-name'){
  if(!session)return aj({error:'سجّل الدخول وفعّل رقم الجوال أولًا.'},401);
  const key=await riderAccountKey(session.actor),previous=typeof b.previousName==='string'?b.previousName:null;
  if(b.expectedAccountKey!==key)return aj({error:'تغير الحساب. افتح مسودة جديدة.'},409);
  const name=typeof b.name==='string'?b.name.normalize('NFC').trim().replace(/\s+/gu,' '):'';
  if(previous===null||previous.length>100||name.length<3||name.length>100||!/^\p{L}[\p{L}\p{M} .’'\-]*$/u.test(name))
   return aj({error:'اكتب اسمًا صحيحًا من ٣ إلى ١٠٠ حرف.'},400);
  if(name===previous)return aj({error:'الاسم الجديد مطابق للاسم الحالي.'},400);
  const riderId='rider:'+session.actor;
  // Both projections change together only if the same owner's canonical name still matches the confirmed draft.
  try{
   const changes=await env.DB.batch([
    env.DB.prepare("UPDATE public_accounts SET name=? WHERE role='rider' AND actor=? AND EXISTS(SELECT 1 FROM riders WHERE id=? AND COALESCE(name,'')=?)").bind(name,session.actor,riderId,previous),
    env.DB.prepare("UPDATE riders SET name=? WHERE id=? AND COALESCE(name,'')=?").bind(name,riderId,previous),
   ]);
   if(changes[1]?.meta?.changes!==1)return aj({error:'تغير الاسم قبل الحفظ. افتح مسودة جديدة.'},409);
   return aj({ok:true,accountKey:key,name});
  }catch{return aj({error:'تعذر حفظ الاسم. تحقق من ملفك قبل إعادة المحاولة.'},503)}
 }
 if(b.action==='profile'){if(!session)return aj({error:'فعّل رقم الجوال أولًا'},401);const name=typeof b.name==='string'?b.name.trim():'',email=typeof b.email==='string'?b.email.trim().toLowerCase():'';if(name.length<3||name.length>100||email.length>150||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))throw Error('اكتب اسمًا صحيحًا وبريدًا صالحًا إن أضفته');if(email&&(await env.DB.prepare("SELECT actor FROM public_accounts WHERE role='rider' AND actor<>? AND lower(trim(email))=?").bind(session.actor,email).first()||await env.DB.prepare("SELECT id FROM riders WHERE id<>? AND lower(trim(email))=?").bind('rider:'+session.actor,email).first()))throw Error('البريد الإلكتروني مسجل بحساب آخر. استخدم بريدًا مختلفًا');await env.DB.batch([...emailChangeStatements(env,'rider',session.actor,email,new Date().toISOString()),env.DB.prepare("UPDATE public_accounts SET name=?,email=? WHERE role='rider' AND actor=?").bind(name,email,session.actor),env.DB.prepare('UPDATE riders SET name=?,email=? WHERE id=?').bind(name,email,'rider:'+session.actor)]);return aj({ok:true,profile:await authProfile(env,session)})}
 if(!smsReady(env))return aj({error:'تفعيل الجوال غير متاح حاليًا؛ يلزم تهيئة خدمة رسائل SMS. يمكنك تصفح التطبيق كضيف.',code:'SMS_NOT_CONFIGURED'},503);
 if(b.action==='start'){const phone=phoneNumber(b.phone),name=typeof b.name==='string'?b.name.trim():'',email=typeof b.email==='string'?b.email.trim().toLowerCase():'';if(!phone||name.length<3||name.length>100||email.length>150||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))throw Error('أدخل الاسم ورقم جوال سعودي صحيحًا');const at=new Date().toISOString(),hour=new Date(Date.now()-3600000).toISOString(),minute=new Date(Date.now()-60000).toISOString(),ip=await tokenHash(String(b.clientIp||'unknown').slice(0,100));const phoneCount=await env.DB.prepare('SELECT COUNT(*) AS n,MAX(created_at) AS last FROM phone_challenges WHERE phone=? AND created_at>?').bind(phone,hour).first();const ipCount=await env.DB.prepare('SELECT COUNT(*) AS n FROM phone_challenges WHERE ip_hash=? AND created_at>?').bind(ip,hour).first();if(phoneCount.n>=3||phoneCount.last>minute||ipCount.n>=20)return aj({error:'انتظر قليلًا قبل إعادة إرسال الرمز'},429);const bucket=`otp:${await tokenHash(phone)}:${Math.floor(Date.now()/3600000)}`;const limit=await env.DB.prepare('INSERT INTO access_rate_limits(bucket,n) VALUES(?,1) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n').bind(bucket).first();if(limit.n>3)return aj({error:'تم استنفاد ٣ طلبات رمز لهذا الرقم خلال ساعة'},429);const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO phone_challenges(id,phone,name,email,platform_actor,ip_hash,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,phone,name,email,'',ip,at,new Date(Date.now()+10*60000).toISOString()).run();try{const sent=await verifyCall(env,'Verifications',{To:phone,Channel:'sms',Locale:'ar'});if(sent.status!=='pending')throw Error('تعذر بدء التحقق');}catch(e){await env.DB.prepare("UPDATE phone_challenges SET status='failed' WHERE id=?").bind(id).run();throw e}return aj({challengeId:id,phone,retryAfter:60})}
 if(b.action==='check'){const code=String(b.code||'').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));if(!/^\d{4,6}$/.test(code))throw Error('أدخل رمز SMS المكون من ٤ إلى ٦ أرقام');const c=await env.DB.prepare("SELECT * FROM phone_challenges WHERE id=? AND status='pending' AND expires_at>?").bind(String(b.challengeId||'').slice(0,100),new Date().toISOString()).first();if(!c)throw Error('انتهى طلب التحقق. اطلب رمزًا جديدًا');const attempt=await env.DB.prepare("UPDATE phone_challenges SET attempts=attempts+1 WHERE id=? AND attempts<3 AND status='pending'").bind(c.id).run();if(!attempt.meta?.changes)return aj({error:'تجاوزت محاولات التحقق. اطلب رمزًا جديدًا'},429);const checked=await verifyCall(env,'VerificationCheck',{To:c.phone,Code:code});if(checked.status!=='approved')return aj({error:'الرمز غير صحيح أو انتهت صلاحيته'},400);
 const account=await env.DB.prepare('SELECT actor FROM rider_phone_accounts WHERE phone=?').bind(c.phone).first();
 const actor=account?.actor||'phone:'+crypto.randomUUID();
 const token=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join(''),hash=await tokenHash(token),at=new Date().toISOString();
 // Legacy login uses the same atomic proof rules as public-account OTP. The
 // provider response must not revive an expired or concurrently consumed proof.
 const eligible="EXISTS (SELECT 1 FROM phone_challenges WHERE id=? AND phone=? AND status='pending' AND expires_at>?) AND NOT EXISTS (SELECT 1 FROM rider_phone_accounts WHERE phone=? AND actor<>?)";
 const proof=[c.id,c.phone,at,c.phone,actor],ops=[];
 if(!account)ops.push(env.DB.prepare(`INSERT INTO rider_phone_accounts(phone,actor,verified_at) SELECT ?,?,? WHERE ${eligible}`).bind(c.phone,actor,at,...proof));
 ops.push(
  env.DB.prepare(`INSERT INTO phone_challenge_uses(challenge_id) SELECT ? WHERE ${eligible}`).bind(c.id,...proof),
  env.DB.prepare(`INSERT INTO riders(id,name,phone,email,created_at,last_seen) SELECT ?,?,?,?,?,? WHERE ${eligible} ON CONFLICT(id) DO UPDATE SET phone=excluded.phone,last_seen=excluded.last_seen`).bind('rider:'+actor,c.name,c.phone,c.email,at,at,...proof),
  env.DB.prepare(`DELETE FROM rider_sessions WHERE actor=? AND ${eligible}`).bind(actor,...proof),
  env.DB.prepare(`DELETE FROM public_sessions WHERE actor=? AND role=? AND ${eligible}`).bind(actor,'rider',...proof),
  env.DB.prepare(`INSERT INTO rider_sessions(token_hash,actor,phone,expires_at) SELECT ?,?,?,? WHERE ${eligible}`).bind(hash,actor,c.phone,new Date(Date.now()+30*86400000).toISOString(),...proof),
  env.DB.prepare(`UPDATE phone_challenges SET status='consumed' WHERE id=? AND ${eligible}`).bind(c.id,...proof)
 );
 const results=await env.DB.batch(ops);
 if(!results.at(-1)?.meta?.changes)return aj({error:'انتهى طلب التحقق أو استُخدم. اطلب رمزًا جديدًا'},400);
 await logEvent(env,'rider','phone_verified','rider:'+actor,'rider:'+actor).catch(()=>{});
 return aj({authenticated:true,sessionToken:token,profile:await authProfile(env,{actor,phone:c.phone})})}
 return aj({error:'عملية غير معروفة'},400)
 }catch(e){return aj({error:e.message?.includes('RATE_LIMIT')?'انتظر قليلًا قبل طلب رمز جديد':e.message||'تعذر تسجيل الدخول'},e.message?.includes('RATE_LIMIT')?429:400)}}
