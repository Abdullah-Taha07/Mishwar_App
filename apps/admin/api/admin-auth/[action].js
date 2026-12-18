import {workerGatewayHeaders, configuredHub, configuredServiceKey, configuredOwnerCredentials} from "../../../vercel-hub-policy.mjs";
import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "__Host-mishwar_admin";
const MAX_AGE = 8 * 60 * 60;

function json(res, status, data) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}
function sign(payload, secret) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
function inspectCookie(req, secret) {
  const raw = String(req.headers.cookie || "");
  const match = raw.match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  if (!match) return { authenticated: false, reason: "cookie_missing" };
  const [payload, signature, extra] = match[1].split(".");
  if (!payload || !signature || extra) return { authenticated: false, reason: "cookie_malformed" };
  if (!safeEqual(sign(payload, secret), signature)) return { authenticated: false, reason: "signature_invalid" };
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (session.role !== "admin" || !Number.isFinite(session.exp)) return { authenticated: false, reason: "payload_invalid" };
    if (session.exp <= Date.now()) return { authenticated: false, reason: "expired" };
    return { authenticated: true };
  } catch { return { authenticated: false, reason: "payload_invalid" }; }
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  return origin === `https://${req.headers.host}`;
}

export default async function handler(req, res) {
  const hub = configuredHub({role: "admin", host: req.headers.host, env: process.env});
  const serviceKey = configuredServiceKey({role: "admin", env: process.env});
  if (process.env.VERCEL === "1" && (!hub || !serviceKey)) {
    return json(res, 503, {error: "خادم الإدارة غير متصل بهذه النسخة."});
  }
  const credentials = configuredOwnerCredentials({env:process.env});
  if (!credentials || credentials.password.length < 16 || credentials.secret.length < 32) return json(res, 503, { error: "إعداد دخول الإدارة غير مكتمل على Vercel." });
  const {password: ownerPassword, secret} = credentials;
  const action = String(req.query?.action || "");
  if (req.method === "GET" && action === "session") {
    return json(res, 200, inspectCookie(req, secret));
  }
  if (req.method !== "POST" || !sameOrigin(req)) {
    return json(res, 403, { error: "طلب غير مسموح." });
  }
  if (action === "login") {
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const success=safeEqual(password, ownerPassword);
    // Preserve the owner's existing password/cookie protocol. Use the durable Worker
    // limiter when the operational bridge is configured, as it is for protected APIs.
    if(hub && serviceKey){
      try{
        const auditResponse=await fetch(hub+'/internal/administration/staff-auth/owner-attempt',{method:'POST',headers:{...workerGatewayHeaders({role:"admin", host:req.headers.host, env:process.env, hub}),'Content-Type':'application/json','x-mishwar-key':serviceKey},body:JSON.stringify({success,source:String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0]}),redirect: "error", signal:AbortSignal.timeout(10000)});
        if(!auditResponse.ok)return json(res,auditResponse.status===429?429:503,{error:'تعذر اعتماد محاولة الدخول؛ أعد المحاولة لاحقًا.'});
      }catch{return json(res,503,{error:'تعذر التحقق الأمني؛ أعد المحاولة لاحقًا.'});}
    }
    if (!success) {
      return json(res, 401, { error: "كلمة المرور غير صحيحة." });
    }
    const payload = Buffer.from(JSON.stringify({ role: "admin", exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
    const value = `${payload}.${sign(payload, secret)}`;
    res.setHeader("Set-Cookie", `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}`);
    return json(res, 200, { authenticated: true });
  }
  if (action === "logout") {
    res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
    return json(res, 200, { authenticated: false });
  }
  return json(res, 404, { error: "المسار غير موجود." });
}
