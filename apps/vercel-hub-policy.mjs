// These are distinct Workers. Never use a caller-provided URL or redirect to
// select a Worker for a Vercel deployment.
const productionHub = "https://mishwar-api.abduuallah3.workers.dev";
const pilotHub = "https://mishwar-api-private-pilot.abduuallah3.workers.dev";
const stagingHub = "https://mishwar-api-staging.abduuallah3.workers.dev";
const productionHosts = {
  captain: "mishwar-captain.vercel.app",
  rider: "mishwar-rider.vercel.app",
  admin: "mishwar-admin-gamma.vercel.app"
};

const stagingHosts = {
  rider: "mishwar-rider-staging.vercel.app",
  admin: "mishwar-admin-staging.vercel.app"
};
const serviceKeyNames = {
  rider: ["HUB_SERVICE_KEY", "MISHWAR_STAGING_RIDER_KEY"],
  admin: ["ADMIN_SERVICE_KEY", "MISHWAR_STAGING_ADMIN_KEY"]
};

const pilotServiceKeyNames = {
  rider:"MISHWAR_PILOT_RIDER_KEY",
  admin:"MISHWAR_PILOT_ADMIN_KEY"
};
const validPilotSecret = value => typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
function pilotProject({role, host, env}) {
  return Object.hasOwn(productionHosts,role) && env.VERCEL==="1" &&
    env.VERCEL_ENV==="production" && env.MISHWAR_STAGING!=="1" &&
    env.MISHWAR_WORKER_ACCESS==="service-token" &&
    host===productionHosts[role] && env.HUB_URL===pilotHub &&
    validPilotSecret(env.MISHWAR_PILOT_ORIGIN_TOKEN);
}

export function configuredServiceKey({role, env}) {
  if (!Object.hasOwn(serviceKeyNames, role)) return "";
  if(env.MISHWAR_PRIVATE_PILOT==="1") {
    const key=env[pilotServiceKeyNames[role]];
    return validPilotSecret(key)&&key!==env.MISHWAR_PILOT_ORIGIN_TOKEN?key:"";
  }
  const isStaging = env.VERCEL === "1" && env.MISHWAR_STAGING === "1";
  const key = String(env[serviceKeyNames[role][isStaging ? 1 : 0]] || "");
  return isStaging && key.length < 32 ? "" : key;
}

export function configuredHub({role, host, env}) {
  if(env.MISHWAR_PRIVATE_PILOT==="1"){
    if(!pilotProject({role,host,env}) || (role!=="captain"&&!configuredServiceKey({role,env})))return "";
    return pilotHub;
  }
  const configured = String(env.HUB_URL || "").trim().replace(/\/+$/, "");
  if (env.VERCEL !== "1") return configured;
  if (!Object.hasOwn(productionHosts, role)) return "";
  if (env.MISHWAR_STAGING === "1") {
    return env.VERCEL_ENV === "production" &&
      String(host || "").toLowerCase() === stagingHosts[role] &&
      configuredServiceKey({role, env}) ? stagingHub : "";
  }
  return env.VERCEL_ENV === "production" &&
    String(host || "").toLowerCase() === productionHosts[role] &&
    configured === productionHub ? productionHub : "";
}


// Staging must be provisioned independently; never fall back to production
// credentials even if they are present in the staging project's environment.
export function configuredOwnerCredentials({env}) {
  if(env.MISHWAR_PRIVATE_PILOT==="1") {
    const password=env.MISHWAR_PILOT_OWNER_PASSWORD;
    const secret=env.MISHWAR_PILOT_OWNER_SESSION_SECRET;
    if(typeof password!=="string"||password.length<16||!validPilotSecret(secret)||
       password===env.ADMIN_LOGIN_PASSWORD||secret===env.ADMIN_SESSION_SECRET||password===secret)return null;
    return {password,secret};
  }
  const staging = env.VERCEL === "1" && env.MISHWAR_STAGING === "1";
  const password = env[staging ? "MISHWAR_STAGING_OWNER_PASSWORD" : "ADMIN_LOGIN_PASSWORD"];
  const secret = env[staging ? "MISHWAR_STAGING_OWNER_SESSION_SECRET" : "ADMIN_SESSION_SECRET"];
  if (!staging) return {password:typeof password === "string" ? password : "", secret:typeof secret === "string" ? secret : ""};
  if (typeof password !== "string" || password.length < 16 ||
      typeof secret !== "string" || secret.length < 32) return null;
  if (password === env.ADMIN_LOGIN_PASSWORD || secret === env.ADMIN_SESSION_SECRET || secret === password) return null;
  return {password, secret};
}

// This credential is sent only by server paths targeting the exact staging Worker.
export function stagingGatewayHeaders({env, hub}) {
  if (env.VERCEL !== "1" || env.VERCEL_ENV !== "production" ||
      env.MISHWAR_STAGING !== "1" || hub !== stagingHub) return {};
  const key = env.MISHWAR_STAGING_GATEWAY_KEY;
  if (typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key))
    throw new Error("Invalid staging gateway configuration");
  return {"X-Mishwar-Stage-Gateway": key};
}

// Vercel project server credentials. Provision distinct Cloudflare service
// tokens in the respective projects, scoped to the production Worker.
// An unset mode preserves the current deployment; required mode never falls
// back to a request without credentials.
export function workerGatewayHeaders({role, host, env, hub}) {
  if(env.MISHWAR_PRIVATE_PILOT==="1") {
    if(hub!==pilotHub||configuredHub({role,host,env})!==pilotHub)throw new Error("Private pilot origin misconfigured");
    const id=env.MISHWAR_PILOT_ACCESS_CLIENT_ID;
    const secret=env.MISHWAR_PILOT_ACCESS_CLIENT_SECRET;
    if(typeof id!=="string"||!(/^[a-zA-Z0-9_-]{16,128}\.access$/.test(id))||
       typeof secret!=="string"||!(/^[a-zA-Z0-9_-]{24,256}$/.test(secret)))
      throw new Error("Private pilot Cloudflare Access credentials missing");
    return {"X-Mishwar-Origin-Token":env.MISHWAR_PILOT_ORIGIN_TOKEN,
      "CF-Access-Client-Id":id,"CF-Access-Client-Secret":secret};
  }
  if (env.VERCEL === "1" && env.MISHWAR_STAGING === "1") {
    return stagingGatewayHeaders({env, hub});
  }
  const mode = env.MISHWAR_WORKER_ACCESS;
  if(mode==="service-token"){
    if(env.VERCEL!=="1" || hub!==productionHub ||
       configuredHub({role,host,env})!==productionHub ||
       typeof env.MISHWAR_ORIGIN_TOKEN!=="string" ||
       !/^[a-f0-9]{64}$/.test(env.MISHWAR_ORIGIN_TOKEN))throw new Error("Worker origin token misconfigured");
    return {"X-Mishwar-Origin-Token":env.MISHWAR_ORIGIN_TOKEN};
  }
  if (mode === undefined) return {};
  if (mode !== "required" || env.VERCEL !== "1" ||
      hub !== productionHub || configuredHub({role, host, env}) !== productionHub) {
    throw new Error("Worker Access misconfigured");
  }
  const id = env.MISHWAR_WORKER_ACCESS_CLIENT_ID;
  const secret = env.MISHWAR_WORKER_ACCESS_CLIENT_SECRET;
  // Reject ambiguous values (whitespace, pasted line breaks or lists).
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{16,128}\.access$/.test(id) ||
      typeof secret !== "string" || !/^[a-zA-Z0-9_-]{24,256}$/.test(secret)) {
    throw new Error("Worker Access misconfigured");
  }
  return {"CF-Access-Client-Id":id, "CF-Access-Client-Secret":secret};
}
