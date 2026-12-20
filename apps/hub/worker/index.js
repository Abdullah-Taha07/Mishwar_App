import {privateOriginGuard} from './private-origin.js';
import {privatePilotBindings} from './private-pilot-bindings.js';
import {captainUploadPath,handleCaptainUpload} from './captain-upload-route.js';
import {isCanonicalStagingWorker, isIsolatedStage, isolatedStageBindings} from './staging-providers.js';
import {allowedApiOrigin, apiPreflight, withApiCors} from './request-policy.js';
import {acquireMaintenanceScope,maintenanceReply,maintenanceSnapshot} from './maintenance.js';
import {staffAuth,authenticateStaff,guardStaff,securityAdmin,audit as staffAudit,reply as staffReply} from './staff-security.js';
import{renewDocument}from'./document-renewal.js';
import{sharedTrip,providerReadiness}from'./launch-features.js';import{runPlatformJobs}from'./launch-operations.js';import{commercialPlaces}from'./commercial-maps.js';
import{captainAuth,publicSession}from'./free-auth.js';
import{routeEstimate}from'./routing.js';
import{handleRiderAuth}from'./rider-auth.js';
import{handleCaptainBackground,handleRiderBackground}from'./background.js';
import{handleLiveRider,handleDriver}from'./commerce.js';
import{handleMoyasarWebhook}from'./payment-webhook.js';
import{handleRiderBridge,handleOperations,handleCaptainPresence,secretMatches,logEvent}from'./operations.js';
import{handleAdmin}from'./admin.js';
import{DOCUMENTS,phoneNumber,digits,validatePersonal,validateVehicle,fileError}from'../public/validation.js';

const MAX_BODY=26*1024*1024;

// ✅ التعديل الأول: تعريف الدومين المسموح له بالاتصال (تطبيق الكابتن على Vercel)
const ALLOWED_ORIGIN = 'https://mishwar-captain.vercel.app'; 

// ✅ التعديل الثاني: إضافة رؤوس الـ CORS لدالة الـ json عشان المتصفح يقبل الاستجابة
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Credentials': 'true'
}});

const summary=row=>({id:row.id,reference:'KM-'+row.id.slice(0,8).toUpperCase(),status:row.status,submittedAt:row.submitted_at,reviewedAt:row.reviewed_at||null,reason:row.review_reason||''});

async function record(env,user){
    return env.DB.prepare('SELECT a.id, a.user_id, a.phone, a.status, a.submitted_at, a.reviewed_at, r.reason AS review_reason FROM captain_applications a LEFT JOIN captain_reviews r ON r.application_id=a.id WHERE a.user_id = ?').bind(user).first()
}

async function limitedBody(request){
    const reader=request.body?.getReader();
    if(!reader)throw Error('EMPTY');
    let size=0;
    const chunks=[];
    while(true){
        const{done,value}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>MAX_BODY){await reader.cancel();throw Error('SIZE')}
        chunks.push(value)
    }
    return new Blob(chunks)
}

function signature(bytes,type){
    const a=new Uint8Array(bytes);
    if(type==='image/jpeg')return a[0]===255&&a[1]===216&&a[2]===255;
    if(type==='image/png')return [137,80,78,71,13,10,26,10].every((v,i)=>a[i]===v);
    const head=new TextDecoder().decode(a.slice(0,12));
    if(type==='application/pdf')return head.startsWith('%PDF-');
    return type==='image/webp'&&head.startsWith('RIFF')&&head.slice(8)==='WEBP'
}

export async function handleApi(request,env){
    const url=new URL(request.url),user=request.headers.get('oai-authenticated-user-id');
    if(!user)return json({error:'سجّل الدخول بحسابك أولًا.'},401);
    const pilot=env.MISHWAR_PRIVATE_PILOT==='1';
    const pilotReadOnly=(request.method==='POST'&&url.pathname==='/api/login')||
        (request.method==='GET'&&url.pathname==='/api/application');
    if(!env.DB||(pilot?(env.BUCKET||!pilotReadOnly):!env.BUCKET))
        return json({error:'خدمة التسجيل غير جاهزة حاليًا، حاول لاحقًا.'},503);
    
    if(request.method==='GET'&&url.pathname==='/api/application'){
        const row=await record(env,user);
        return row&&(!pilot||row.status==='active')?json(summary(row)):json({error:'لا يوجد طلب مسجل لهذا الحساب.'},404)
    }
    
    if(request.method==='POST'){
        // ✅ التعديل الثالث: السماح بالطلبات القادمة من Vercel أو من نفس الدومين
        const origin = request.headers.get('origin');
        if(origin && !allowedApiOrigin(request,env)) {
            return json({error:'طلب غير مسموح.'}, 403);
        }
        
        if(url.pathname==='/api/login'){
            let data;
            try{data=await request.json()}catch{return json({error:'طلب غير صالح.'},400)}
            const phone=phoneNumber(data.phone),row=await record(env,user);
            if(!phone||!row||row.phone!==phone||(pilot&&row.status!=='active'))return json({error:'لا يوجد حساب مطابق تحت حساب الدخول الحالي. تأكد من الرقم أو سجّل ككابتن جديد.'},403);
            return json(summary(row))
        }
        
        if(url.pathname==='/api/application'){
            const existing=await record(env,user);
            if(existing)return json(summary(existing));
            if(Number(request.headers.get('content-length')||0)>MAX_BODY)return json({error:'إجمالي الملفات كبير. الحد الإجمالي ٢٥ ميجابايت.'},413);
            if(!request.headers.get('content-type')?.startsWith('multipart/form-data;'))return json({error:'ارفع البيانات والمستندات مع الطلب.'},400);
            let form,p,v;
            try{
                const body=await limitedBody(request);
                form=await new Response(body,{headers:{'Content-Type':request.headers.get('content-type')}}).formData();
                p=JSON.parse(form.get('personal'));
                v=JSON.parse(form.get('vehicle'));
                if(!p||typeof p!=='object'||!v||typeof v!=='object')throw Error()
            }catch(error){
                return json({error:error.message==='SIZE'?'إجمالي الملفات يتجاوز الحد المسموح.':'تعذر قراءة بيانات الطلب.'},400)
            }
            
            if(Object.entries(p).some(([k,x])=>k!=='consent'&&typeof x!=='string')||Object.values(v).some(x=>typeof x!=='string'))return json({error:'نوع البيانات غير صحيح.'},400);
            
            const account=await env.DB.prepare("SELECT phone FROM public_accounts WHERE role='captain' AND actor=?").bind(user).first();
            if(account&&phoneNumber(p.phone)!==account.phone)return json({error:'رقم الطلب يجب أن يطابق رقم حسابك الموثق'},403);
            
            const fields={...validatePersonal(p),...validateVehicle(v)};
            if(Object.keys(fields).length)return json({error:'أكمل البيانات المطلوبة بصورة صحيحة.',fields},400);
            if(form.get('consent')!=='true')return json({error:'يجب تأكيد صحة البيانات والموافقة على المراجعة.'},400);
            
            const accountEmail=String(p.email).trim().toLowerCase();
            if(await env.DB.prepare("SELECT actor FROM public_accounts WHERE role='captain' AND actor<>? AND lower(trim(email))=?").bind(user,accountEmail).first()||await env.DB.prepare('SELECT id FROM captain_applications WHERE lower(trim(email))=?').bind(accountEmail).first())return json({error:'البريد الإلكتروني مسجل لكابتن آخر. استخدم تسجيل الدخول إلى حسابك المسجل.'},409);
            
            const validated=[];
            let total=0;
            for(const[key,,]of DOCUMENTS){
                const file=form.get(key),imageOnly=DOCUMENTS.findIndex(d=>d[0]===key)>=4;
                const message=fileError(file,imageOnly);
                if(message)return json({error:message,field:key},400);
                total+=file.size;
                if(total>25*1024*1024)return json({error:'الحد الإجمالي للملفات ٢٥ ميجابايت.'},413);
                if(!signature(await file.slice(0,12).arrayBuffer(),file.type))return json({error:'أحد الملفات غير مطابق لنوعه. اختر صورة أو ملف PDF صالحًا.',field:key},400);
                validated.push([key,file])
            }
            
            const id=crypto.randomUUID(),created=new Date().toISOString(),docs={},uploaded=[];
            try{
                for(const[key,file]of validated){
                    const storageKey='applications/'+id+'/'+key;
                    await env.BUCKET.put(storageKey,await file.arrayBuffer(),{httpMetadata:{contentType:file.type}});
                    uploaded.push(storageKey);
                    docs[key]={key:storageKey,type:file.type,size:file.size}
                }
                
                const cleanPersonal=Object.fromEntries(['name','birthDate','nationality','identityType','identityNumber','city','district','street','building','postalCode'].map(k=>[k,String(p[k]??'').trim()]));
                cleanPersonal.identityNumber=digits(cleanPersonal.identityNumber);
                cleanPersonal.postalCode=digits(cleanPersonal.postalCode);
                
                const cleanVehicle=Object.fromEntries(['make','model','year','color','plate','seats','ownership','identityExpiry','licenseExpiry','registrationExpiry','insuranceExpiry'].map(k=>[k,String(v[k]).trim()]));
                
                await env.DB.prepare('INSERT INTO captain_applications (id,user_id,phone,email,personal_json,vehicle_json,documents_json,status,submitted_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id,user,phoneNumber(p.phone),String(p.email).trim().toLowerCase(),JSON.stringify(cleanPersonal),JSON.stringify(cleanVehicle),JSON.stringify(docs),'pending',created).run();
                await logEvent(env,'captain','captain_registered',user,id).catch(()=>{});
                
                return json({id,reference:'KM-'+id.slice(0,8).toUpperCase(),status:'pending',submittedAt:created},201)
            }catch(error){
                await Promise.allSettled(uploaded.map(key=>env.BUCKET.delete(key)));
                const row=await record(env,user);
                if(row)return json(summary(row));
                return json({error:'لم يتم حفظ الطلب. أعد المحاولة وتأكد من عدم استخدام رقم الجوال في حساب آخر.'},409)
            }
        }
    }
    return json({error:'المسار غير موجود.'},404)
}

const worker = {
    async fetch(request,env,ctx){
        // ✅ التعديل الرابع: معالجة طلبات الفحص المسبق (Preflight) التي يرسلها المتصفح
        if (request.method === 'OPTIONS') {
            return new Response(null, {
                headers: {
                    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
                    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
                    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
                    'Access-Control-Allow-Credentials': 'true',
                }
            });
        }

        const url=new URL(request.url);
        try{
            if(url.pathname==='/api/payments/moyasar-webhook')return await handleMoyasarWebhook(request,env);
            if(url.pathname.startsWith('/api/auth/'))return await captainAuth(request,env);
            
            const token=(request.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-mishwar_captain=([a-f0-9]{64})(?:;|$)/)?.[1];
            // Never trust user-identity headers supplied to the public workers.dev endpoint.
            // Captain operations are authenticated exclusively with our signed-in HTTP-only session.
            if(['/api/driver','/api/application','/api/login','/api/captain-presence','/api/background','/api/documents/renew'].includes(url.pathname)){
                const authenticated=token?await publicSession(env,token,'captain'):null;
                const headers=new Headers(request.headers);
                headers.delete('oai-authenticated-user-id');
                headers.delete('oai-authenticated-user-email');
                headers.delete('x-mishwar-session-hash');
                if(authenticated?.phoneVerified){
                    headers.set('oai-authenticated-user-id',authenticated.actor);
                    headers.set('x-mishwar-session-hash',authenticated.token_hash);
                }
                request=new Request(request,{headers});
            }
            
            if (['/internal/services','/internal/share'].includes(url.pathname)) {
                if (!await secretMatches(request.headers.get('x-mishwar-key'),env.RIDER_SERVICE_KEY)) return json({error:'غير مسموح'},403);
                return url.pathname === '/internal/services' ? json({features:providerReadiness(env),...(env.MISHWAR_STAGING==='1'?{stagingRoadConfigured:!!env.OSRM_BASE_URL}:{})}) : sharedTrip(env,url.searchParams.get('token'));
            }
            if(url.pathname.startsWith('/internal/places/'))return commercialPlaces(request,env);
            if(url.pathname==='/api/map-config')return json({provider:env.TOMTOM_MAPS_BROWSER_KEY?'TomTom':'OpenStreetMap',browserKey:env.TOMTOM_MAPS_BROWSER_KEY||null,googleMapsBrowserKey:env.GOOGLE_MAPS_BROWSER_KEY||null});
            if(url.pathname===captainUploadPath||url.pathname.startsWith(captainUploadPath+'/'))return handleCaptainUpload(request,env);
            if(url.pathname==='/api/documents/renew')return renewDocument(request,env);
            if(url.pathname==='/internal/route-estimate')return await routeEstimate(request,env);
            if(url.pathname==='/internal/rider-auth')return await handleRiderAuth(request,env);
            if(url.pathname==='/internal/rider-background')return await handleRiderBackground(request,env);
            if(url.pathname==='/api/background')return await handleCaptainBackground(request,env);
            if(url.pathname==='/internal/live-rider')return await handleLiveRider(request,env,ctx);
            if(url.pathname==='/api/driver')return await handleDriver(request,env,ctx);
            if(url.pathname==='/internal/rider')return await handleRiderBridge(request,env);
            
            if(url.pathname.startsWith('/internal/administration/')){
                if(!await secretMatches(request.headers.get('x-mishwar-key'),env.ADMIN_SERVICE_KEY))return json({error:'غير مسموح'},403);
                if(url.pathname.startsWith('/internal/administration/staff-auth/'))return await staffAuth(request,env);
                const staffToken=request.headers.get('x-mishwar-staff-session');
                const staff=staffToken?await authenticateStaff(env,staffToken):null;
                if(staffToken&&!staff)return staffReply({error:'انتهت الجلسة أو تم إلغاء الوصول'},401);
                const target=new URL(request.url);
                target.pathname=target.pathname.replace('/internal/administration/','/api/admin/');
                const headers=new Headers(request.headers);
                headers.set('origin',target.origin);
                headers.set('oai-authenticated-user-id',staff?staff.staff_id:'administration-service');
                headers.set('oai-authenticated-user-email',env.CAPTAIN_ADMIN_EMAIL||'');
                const trusted=new Request(target,{method:request.method,headers,...(request.method==='GET'?{}:{body:request.body,duplex:'half'})});
                if(target.pathname.startsWith('/api/admin/security/'))return await securityAdmin(trusted,env,!staff,staff);
                if(staff){const denied=await guardStaff(trusted,env,staff);if(denied)return denied;}
                if(staff&&target.pathname==='/api/admin/notifications'){
                 const base=await handleAdmin(trusted,env);const data=await base.json();
                 const sections={applications:'applications','account-recovery':'captains','account-changes':'captains','safety-center':'support',live:'trips'};
                 const allowed=JSON.parse(staff.permissions);data.items=data.items.filter(x=>sections[x.page]&&allowed.includes(sections[x.page]+':view'));data.total=data.items.reduce((n,x)=>n+x.count,0);return staffReply(data);
                }
                if(!staff&&target.pathname==='/api/admin/notifications'){
                 const base=await handleAdmin(trusted,env);const data=await base.json();
                 const pending=await env.DB.prepare("SELECT (SELECT COUNT(*) FROM staff_accounts WHERE status='pending')+(SELECT COUNT(*) FROM staff_approvals WHERE status='pending' AND expires_at>?) AS n").bind(Math.floor(Date.now()/1000)).first();
                 data.items.push({page:'staff-access',label:'طلبات الموظفين والدخول والعمليات',count:pending.n});data.total+=pending.n;return staffReply(data);
                }
                const response=await handleAdmin(trusted,env);
                if(staff)await staffAudit(env,staff.staff_id,request.method==='GET'?'read':'mutation',target.pathname,response.ok?'success':'failed',target.pathname);
                return response
            }
            
            if(url.pathname==='/api/captain-presence')return await handleCaptainPresence(request,env);
            
            if(url.pathname==='/api/health'){
                const pilot=env.MISHWAR_PRIVATE_PILOT==='1';
                if(!env.DB||(pilot?env.BUCKET:!env.BUCKET))return json({ready:false},503);
                await env.DB.prepare('SELECT id FROM captain_applications LIMIT 1').bind().first();
                await env.DB.prepare('SELECT application_id FROM captain_reviews LIMIT 1').bind().first();
                await env.DB.prepare('SELECT id FROM trips LIMIT 1').bind().first();
                return json({ready:true,adminConfigured:!!env.CAPTAIN_ADMIN_EMAIL,operationsReady:true,dispatchReady:true})
            }
            
            if(url.pathname.startsWith('/api/admin/'))return json({error:'غير مسموح'},403);
            if(url.pathname.startsWith('/api/'))return await handleApi(request,env);
            
            let path=url.pathname;
            if(path==='/install')path='/install.html';
            if(path==='/launch')path='/index.html';
            
            if(['/admin','/admin/','/admin.html'].includes(path)){
                const target = {
                    'https://mishwar-api-staging.abduuallah3.workers.dev': 'https://mishwar-admin-staging.vercel.app/',
                    'https://mishwar-captain-staging.vercel.app': 'https://mishwar-admin-staging.vercel.app/',
                    'https://mishwar-api.abduuallah3.workers.dev': 'https://mishwar-admin-gamma.vercel.app/',
                    'https://mishwar-captain.vercel.app': 'https://mishwar-admin-gamma.vercel.app/'
                }[url.origin];
                return target
                    ? new Response(null,{status:302,headers:{Location:target,'Cache-Control':'no-store'}})
                    : new Response('Not Found',{status:404,headers:{'Cache-Control':'no-store'}});
            }
            
            if(['/dashboard','/dashboard.html'].includes(path)){
                // A verified HttpOnly captain cookie, NOT a request header, authorizes navigation.
                const signedIn=token?await publicSession(env,token,'captain'):null;
                if(!signedIn?.phoneVerified||!env.DB)return Response.redirect(url.origin+'/launch?login=1#login',302);
                const row=await record(env,signedIn.actor);
                if(row?.status!=='active')return Response.redirect(url.origin+'/launch?login=1#login',302);
                path='/dashboard.html';
            }
            
            if(path==='/'){
                // Same session model for both the homepage and the dashboard.
                const signedIn=token?await publicSession(env,token,'captain'):null;
                if(signedIn?.phoneVerified){
                    const saved=await record(env,signedIn.actor);
                    if(saved?.status==='active')return Response.redirect(url.origin+'/dashboard',302)
                }
                path='/index.html'
            }
            
            const item=ASSETS[path];
            if(!item)return new Response('Not found',{status:404});
            
            const headers={
                'Content-Type':item.type,
                'X-Content-Type-Options':'nosniff',
                'Referrer-Policy':'same-origin',
                'Cache-Control':path.endsWith('.html')||path==='/sw.js'?'no-store':'no-cache'
            };
            
            if(path.endsWith('.apk'))headers['Content-Disposition']='attachment; filename="'+path.split('/').pop()+'"';
            if(path==='/sw.js')headers['Service-Worker-Allowed']='/';
            
            const bytes=Uint8Array.from(atob(item.data),c=>c.charCodeAt(0));
            return new Response(bytes,{headers});
        }catch{
            return json({error:'تعذر إكمال العملية الآن. أعد المحاولة لاحقًا.'},500)
        }
    }
};

export default {
    async fetch(request,env,ctx){
        const originDenied=await privateOriginGuard(request,env);
        if(originDenied)return originDenied;
        if(env.MISHWAR_PRIVATE_PILOT==='1'){
            env=await privatePilotBindings(env);
            if(!env)return json({code:'PILOT_NOT_READY'},503);
        }
        const started=Date.now();
        const path=new URL(request.url).pathname,publicApi=path.startsWith('/api/');
        const isolatedStage=isIsolatedStage(env,request);
        const canonicalStage = isCanonicalStagingWorker(request);
        if (canonicalStage && (env.MISHWAR_STAGING !== "1" || env.MISHWAR_STAGING_REQUIRE_GATEWAY !== "1")) {
            return json({error:"هذه البيئة مخصصة للاختبار الخاص."},403);
        }
        if (isolatedStage && env.MISHWAR_STAGING_REQUIRE_GATEWAY === "1") {
            const expected = env.MISHWAR_STAGING_GATEWAY_KEY;
            const supplied = request.headers.get("X-Mishwar-Stage-Gateway");
            if (!/^[a-f0-9]{64}$/.test(expected ?? "") || !/^[a-f0-9]{64}$/.test(supplied ?? ""))
                return json({error:"هذه البيئة مخصصة للاختبار الخاص."},403);
            let difference=0;
            for(let i=0;i<64;i++) difference|=expected.charCodeAt(i)^supplied.charCodeAt(i);
            if(difference!==0)return json({error:"هذه البيئة مخصصة للاختبار الخاص."},403);
        }
        // Read only the bundled fingerprint through the private staging gateway.
        // No database, provider, diagnostic details, or credential reach this response.
        if(path==='/api/staging-release'){
            if(!isolatedStage || env.MISHWAR_STAGING_REQUIRE_GATEWAY!=='1')return json({error:'Not found'},404);
            if(request.method!=='GET')return json({error:'Method not allowed'},405);
            const asset=typeof ASSETS==='undefined' ? undefined : ASSETS['/version.json'];
            try{
                const version=JSON.parse(atob(asset.data)).version;
                if(typeof version==='string' && /^v-[a-f0-9]{12}$/.test(version))
                    return json({version},200);
            }catch{}
            return json({error:'Build fingerprint unavailable'},503);
        }
        if(isolatedStage)env=isolatedStageBindings(env);
        if(publicApi&&request.method==='OPTIONS')return apiPreflight(request,env);
        if(publicApi&&request.headers.has('origin')&&!allowedApiOrigin(request,env))return new Response(JSON.stringify({error:'غير مسموح'}),{status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store',Vary:'Origin'}});
        if(isolatedStage&&path==='/api/payments/moyasar-webhook')return withApiCors(json({error:'المدفوعات غير مفعّلة في بيئة الاختبار.'},503),request,env);
        // These exact paths do not authenticate, write metrics, or run jobs.
        if(path==='/api/maintenance'&&request.method==='GET'){
            try{const state=await maintenanceSnapshot(env.DB);return withApiCors(json({ready:state.mode==='open',mode:state.mode},state.mode==='open'?200:503),request,env)}
            catch{return withApiCors(maintenanceReply(),request,env)}
        }
        if(path==='/api/health'&&request.method==='GET'){
            try{
                const state=await maintenanceSnapshot(env.DB),response=await worker.fetch(request,env,ctx);
                if(state.mode!=='open')return withApiCors(json({ready:false,maintenance:true,mode:state.mode,schemaReady:response.ok},503),request,env);
                return withApiCors(response,request,env);
            }
            catch{return withApiCors(maintenanceReply(),request,env)}
        }
        const assetPath=path==='/install'?'/install.html':path==='/launch'?'/index.html':path;
        if(request.method==='GET'&&['/dashboard','/dashboard.html'].includes(path)&&!env.DB&&!/(?:^|;\s*)__Host-mishwar_captain=[a-f0-9]{64}(?:;|$)/.test(request.headers.get('cookie')||''))return Response.redirect(new URL(request.url).origin+'/launch?login=1#login',302);
        if(!['/','/dashboard','/dashboard.html'].includes(path)&&!/^\/(?:api|internal)(?:\/|$)/.test(path)&&!['/admin','/admin/','/admin.html'].includes(path)&&typeof ASSETS!=='undefined'){if(ASSETS[assetPath])return worker.fetch(request,env,ctx);return new Response('Not Found',{status:404});}
        let scope;
        try{
            scope=await acquireMaintenanceScope(env,ctx,'request');
            const response=await worker.fetch(request,scope.env,scope.ctx);
            if(scope.blocked)return publicApi?withApiCors(maintenanceReply(),request,env):maintenanceReply();
            if(scope.env.DB && ctx?.waitUntil && /^(?:\/api|\/internal)\//.test(path) && Math.random()<0.1){
                scope.ctx.waitUntil(scope.env.DB.prepare('INSERT INTO request_metrics VALUES(?,?,?,?,?)')
                    .bind(crypto.randomUUID(),path,response.status,Date.now()-started,new Date().toISOString())
                    .run().catch(()=>{}));
            }
            return publicApi?withApiCors(response,request,env):response;
        }catch(error){
            const response=error?.code==='MAINTENANCE_UNAVAILABLE'||!scope?maintenanceReply():json({error:'تعذر إكمال العملية الآن. أعد المحاولة لاحقًا.'},500);
            return publicApi?withApiCors(response,request,env):response;
        }
        finally{
            if(scope){const finish=scope.finish().catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(finish);else await finish}
        }
    },
    async scheduled(_event,env,ctx){
        if(env.MISHWAR_PRIVATE_PILOT==='1'||isIsolatedStage(env)||env.SCHEDULER_ENABLED!=='true')return;
        let scope;
        try{scope=await acquireMaintenanceScope(env,ctx,'scheduled');await runPlatformJobs(scope.env,scope.ctx)}
        catch(error){if(error?.code!=='MAINTENANCE_UNAVAILABLE')throw error}
        finally{if(scope){const finish=scope.finish().catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(finish);else await finish}}
    },
};
