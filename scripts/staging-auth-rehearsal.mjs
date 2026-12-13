import {randomBytes} from "node:crypto";
import {stagingRoleReadiness} from "./staging-role-readiness.mjs";

const trial = {
  rider: {origin:"https://mishwar-rider-staging.vercel.app",cookie:"__Host-mishwar_sid",phone:"0500000098"},
  captain: {origin:"https://mishwar-captain-staging.vercel.app",cookie:"__Host-mishwar_captain",phone:"0500000099"},
  worker: {origin:"https://mishwar-api-staging.abduuallah3.workers.dev"},
};
const makeHeaders = (origin,cookie,body) => ({Accept:"application/json",
  ...(body?{"Content-Type":"application/json",Origin:origin}:{}), ...(cookie?{Cookie:cookie}:{})});
async function call(origin,path,{cookie,body}={}){
  const response=await fetch(new URL(path,origin),{
    method:body?"POST":"GET",headers:makeHeaders(origin,cookie,body),
    ...(body?{body:JSON.stringify(body)}:{}),
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(18000),
  });
  return {status:response.status,body:/^application\/json\b/i.test(response.headers.get("content-type")||"")?await response.json():{},
    setCookie:response.headers.getSetCookie()};
}
function checkedCookie(result,name){
  const expected = new RegExp("^"+name+"=[a-f0-9]{64};");
  const match = result.setCookie.find(value=>expected.test(value) && /;\s*HttpOnly(?:;|$)/i.test(value) &&
    /;\s*Secure(?:;|$)/i.test(value) && /;\s*Path=\/(?:;|$)/i.test(value));
  return match?.split(";")[0] || "";
}

async function rehearse(role,runId){
  const {origin,cookie:name,phone}=trial[role], password=randomBytes(34).toString("base64url"),
    email=`mishwar-qa-${runId}-${role}@example.test`, auth=(action,opts)=>call(origin,"/api/auth/"+action,opts);
  const results=[]; let cookie="",pass=true;
  function step(id,result,ok){results.push({id,status:result.status,ok});pass&&=ok;return ok;}
  try {
    const guest=await auth("session");
    if(!step("guest",guest,guest.status===200&&guest.body.authenticated===false)) return {role,pass,results};
    const registration=await auth("register",{body:{name:`حساب اختبار مشوار ${role}`,phone,email,password}});
    cookie=checkedCookie(registration,name);
    if(!step("register",registration,registration.status===201&&registration.body.authenticated===true&&
      registration.body.phoneVerified===false&&registration.body.smsConfigured===false&&!!cookie)) return {role,pass,results};
    const loggedIn=await auth("password-login",{body:{email,password}});
    cookie=checkedCookie(loggedIn,name)||cookie;
    if(!step("password_login",loggedIn,loggedIn.status===200&&loggedIn.body.authenticated===true&&
      loggedIn.body.phoneVerified===false&&!!checkedCookie(loggedIn,name)))return {role,pass,results};
    const session=await auth("session",{cookie});
    if(!step("protected_session",session,session.status===200&&session.body.authenticated===true&&
      session.body.phoneVerified===false&&session.body.smsConfigured===false&&session.body.pendingVerification===true)){
      return {role,pass,results};
    }
    const logout=await auth("logout",{cookie,body:{}});
    step("logout",logout,logout.status===200&&logout.body.ok===true&&logout.setCookie.some(x=>x.startsWith(name+"=;")));
    const ended=await auth("session",{cookie});
    step("session_revoked",ended,ended.status===200&&ended.body.authenticated===false);
    if(pass)cookie="";
  } catch {
    pass=false;results.push({id:"transport_or_contract_error",ok:false});
  } finally {
    if(cookie)await auth("logout",{cookie,body:{}}).catch(()=>{});
  }
  return {role,pass,results};
}

const [approval,runId,...versions]=process.argv.slice(2);
if(approval!=="--confirm-synthetic-account-writes"||!/^[a-z0-9]{5,22}$/.test(runId||"")||
   versions.length!==3||versions.some(x=>!/^v-[a-f0-9]{12}$/.test(x))){
  console.error("Usage: node scripts/staging-auth-rehearsal.mjs --confirm-synthetic-account-writes <run-id> <rider-version> <captain-version> <worker-version>");
  process.exitCode=2;
} else {
  try {
    const observed=await Promise.all(Object.values(trial).map(({origin})=>call(origin,"/version.json")));
    if(observed.some((actual,i)=>actual.status!==200||actual.body.version!==versions[i]))throw Error("staging_build_mismatch");
    const gate=await stagingRoleReadiness();
    if(gate.passed!==gate.total)throw Error("staging_readiness_failed");
    const flows=[];
    for(const role of ["rider","captain"])flows.push(await rehearse(role,runId));
    console.log(JSON.stringify({scope:"hosted_staging_synthetic_account_auth",flows,phoneOwnershipVerified:false,
      adminSignedIn:false,tripRun:false,fieldAcceptance:false}));
    if(flows.some(x=>!x.pass))process.exitCode=1;
  }catch(error){
    console.error(["staging_build_mismatch","staging_readiness_failed"].includes(error.message)?error.message:"staging_preflight_failed");
    process.exitCode=1;
  }
}
