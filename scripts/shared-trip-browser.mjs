import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {startJourneyServer} from './fixtures/rider-journey-server.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve(process.argv[2]||'.local-verification/shared-trip');
await mkdir(output,{recursive:true});
const temporary=await mkdtemp(join(tmpdir(),'mishwar-browser-tls-'));
const key=join(temporary,'key.pem'),cert=join(temporary,'cert.pem');
const lab=await (async()=>{
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
  return await startJourneyServer({sharedBrowsers:true,tls:{key:await readFile(key),cert:await readFile(cert)}});
 }finally{await rm(temporary,{recursive:true,force:true});}
})();
const evidence={commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),stage:'start',steps:[],blockedOrigins:new Set(),limits:'Synthetic accounts, route provider, and Access principal. No physical phones or production services.'};
let browser,rider,captain,admin;
const observe=async status=>{
 const snapshot=await lab.snapshot();
 assert.equal(snapshot.status,status);
 assert.equal(snapshot.tripCount,1);
 assert.equal(snapshot.liveBookCount,1);
 evidence.steps.push({status,trip:snapshot.trip.id.slice(0,8)});console.log('Verified:',status);
 return snapshot.trip;
};
try{
 const fixture=await lab.resetFixture({returning:true,scenarioId:'shared-browser'});
 const safeCaptainDiagnostic=async tab=>tab.evaluate(async()=>{const r=await fetch('/api/auth/session');const s=await r.json();return {authenticated:s.authenticated,verified:s.phoneVerified,status:s.application?.status,message:document.querySelector('#account-error')?.textContent}});
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-background-networking']});
 const origins=new Set([lab.origin,...Object.values(lab.portalOrigins)]);
 const page=async role=>{
  const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:role==='admin'?{width:1200,height:850}:{width:390,height:844},...(role==='admin'?{}:{isMobile:true,hasTouch:true,...(role==='captain'?{geolocation:fixture.gps,permissions:['geolocation']}:{})})});
  await context.route('**/*',r=>{
   const origin=new URL(r.request().url()).origin;
   if(origins.has(origin))return r.continue();
   evidence.blockedOrigins.add(origin);return r.abort('blockedbyclient');
  });
  await context.addInitScript(()=>localStorage.setItem('mishwar-permissions-onboarded-v2','true'));
  const tab=await context.newPage();tab.setDefaultTimeout(12000);return tab;
 };
 [rider,captain,admin]=await Promise.all(['rider','captain','admin'].map(page));
 evidence.stage='open portals and sign in';
 await Promise.all([rider.goto(lab.origin),captain.goto(lab.portalOrigins.captain+'/launch?login=1#login'),admin.goto(lab.portalOrigins.admin+'/#trips')]);
 for(const [selector,value] of Object.entries({phone:fixture.captainCredentials.phone,password:fixture.captainCredentials.password}))
  await captain.locator('#captain-account [name="'+selector+'"]').fill(value);
 await captain.locator('#captain-account button.primary').click();
 await captain.waitForURL(/dashboard/,{timeout:6000}).catch(async err=>{evidence.captainAuth=await safeCaptainDiagnostic(captain);evidence.captainCookies=(await captain.context().cookies()).map(x=>x.name);throw err});
 await rider.waitForFunction(()=>window.MishwarAccountContext?.snapshot().status==='ready');
 await rider.locator('.mobile-nav [data-open-menu]').click();
 await rider.locator('#drawer [data-section="profile"]').click();
 for(const [selector,value] of Object.entries({phone:fixture.credentials.phone,password:fixture.credentials.password}))
  await rider.locator('#rider-password-form [name="'+selector+'"]').fill(value);
 await rider.locator('#rider-password-form [type="submit"]').click();
 await rider.locator('.profile-state.verified').waitFor();
 await rider.locator('#modal [data-action="close"]').click();
 evidence.stage='select route and book';
 await rider.locator('.mw-destination-entry').click();
 for(const name of ['pickup','destination']){
  await rider.locator('#search-'+name).fill(fixture.places[name].name);
  await rider.locator('#search-results-list [data-search-select]').filter({hasText:fixture.places[name].name}).first().click();
 }
 await rider.locator('#panel [data-action="book"]').click();
 const heading=rider.locator('#panel .live-trip h2');
 const title=async text=>heading.filter({hasText:text}).waitFor();
 await title('بانتظار قبول الكابتن');
 const trip=await observe('matching');
 evidence.stage='captain accepts';
 await captain.locator('[data-accept="'+trip.id+'"]').click();
 await title('الكابتن في الطريق');await observe('arriving');
 evidence.stage='captain arrives';
 await captain.locator('[data-status="arrived"]').click();
 await title('الكابتن وصل');await observe('arrived');
 evidence.stage='start with rider PIN';
 const pin=(await rider.locator('.trip-pin-card strong').textContent()).trim();
 assert.match(pin,/^\d{4}$/);
 await captain.locator('#trip-start-pin').fill(pin);
 await captain.locator('[data-status="riding"]').click();
 await title('رحلتك جارية');await observe('riding');
 evidence.stage='complete cash trip';
 await captain.locator('#cash-received').check();
 await captain.locator('[data-status="completed"]').click();
 await title('وصلتم بالسلامة');await observe('completed');
 evidence.stage='match admin and rider history';
 await admin.reload();
 await admin.locator('[data-trip="'+trip.id+'"]').click();
 await admin.locator('[data-admin-trip-view]').waitFor();
 if(await rider.locator('[data-live-home]').count())await rider.locator('[data-live-home]').click();
 await rider.locator('.mobile-nav [data-page="trips"]').click();
 await rider.locator('[data-mw-history]').click();
 await rider.locator('[data-journey="'+trip.id+'"] .journey-status.completed').waitFor();
 const done=await lab.snapshot();
 assert.equal(done.counts.settlements,1);assert.equal(done.ledgerTotal,0);
 assert.equal(lab.audit.externalBlocked.length,0,'server must not attempt non-fixture network');
 evidence.stage='passed';evidence.settlements=done.counts.settlements;
 await rider.screenshot({path:resolve(output,'rider-history.png')});
 await admin.screenshot({path:resolve(output,'admin-trip.png')});
 console.log('PASS shared rider/captain/admin browser trip, five persisted states and one settlement');
}catch(error){
 evidence.failure=String(error.message).split('\n')[0].slice(0,240);
 console.error('FAILED STEP:',evidence.stage,evidence.failure);
 for(const [role,tab] of Object.entries({rider,captain,admin})){
  if(tab)try{evidence[role]={path:new URL(tab.url()).pathname,heading:await tab.locator('h1,h2').allTextContents()};}catch{}
 }
 throw error;
}finally{
 await browser?.close();
 evidence.blockedOrigins=[...evidence.blockedOrigins];
 evidence.api=lab.audit.requests.filter(x=>x.scenarioId==='shared-browser').map(({phase,path,action,status})=>({phase,path,action,status}));
 await lab.close();
 await writeFile(resolve(output,'evidence.json'),JSON.stringify(evidence,null,2));
}
