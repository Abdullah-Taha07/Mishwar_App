import {pathToFileURL} from "node:url";

const targets = [
  ["rider", "https://mishwar-rider-staging.vercel.app/api/service-status", 200],
  ["captain", "https://mishwar-captain-staging.vercel.app/api/health", 200],
  ["worker", "https://mishwar-api-staging.abduuallah3.workers.dev/api/health", 200],
  ["admin_guest_guard", "https://mishwar-admin-staging.vercel.app/api/admin/session", 401],
];
const forbidden = ["realtime","sms","payments","applepay","traffic","masked_calls","native_push","payouts","jobs"];

function validate(role, body) {
  if (role === "rider") {
    if (!Array.isArray(body?.features)) return "invalid_status";
    for (const id of forbidden) {
      const flags = body.features.filter(x=>x?.id===id);
      if (flags.length !== 1 || typeof flags[0].ready !== "boolean") return "invalid_status";
      if (flags[0].ready) return "provider_enabled";
    }
    return "ok";
  }
  if (role === "admin_guest_guard") return typeof body?.error === "string" ? "ok" : "invalid_status";
  return [body?.ready, body?.operationsReady, body?.dispatchReady].every(x=>x===true) ? "ok" : "not_ready";
}

export async function stagingRoleReadiness({fetcher=fetch} = {}) {
  const checks = await Promise.all(targets.map(async ([role,url,expected])=>{
    try {
      const response = await fetcher(url, {method:"GET",credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
      const status = response.status;
      if (status!==expected) return {role,status,result:"unexpected_http"};
      if (!/^application\/json\b/i.test(response.headers.get("content-type")||"")) return {role,status,result:"invalid_status"};
      const body=await response.json(),result=validate(role,body);
      return {role,status,result,...(role==="rider"&&result==="ok"?{stagingRoadConfigured:body.stagingRoadConfigured===true}:{})};
    } catch {
      return {role,result:"probe_error"};
    }
  }));
  return {passed:checks.filter(x=>x.result==="ok").length,total:checks.length,stagingRoadConfigured:checks.find(x=>x.role==="rider")?.stagingRoadConfigured===true,adminSignedIn:false,fieldAcceptance:false,checks};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const report=await stagingRoleReadiness();
  console.log(JSON.stringify(report));
  if(report.passed!==report.total) process.exitCode=1;
}
