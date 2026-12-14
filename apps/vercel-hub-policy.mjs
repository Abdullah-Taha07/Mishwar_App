// These are distinct Workers. Never use a caller-provided URL or redirect to
// select a Worker for a Vercel deployment.
const productionHub = "https://mishwar-api.abduuallah3.workers.dev";
const stagingHub = "https://mishwar-api-staging.abduuallah3.workers.dev";
const productionHosts = {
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

export function configuredServiceKey({role, env}) {
  if (!Object.hasOwn(serviceKeyNames, role)) return "";
  const isStaging = env.VERCEL === "1" && env.MISHWAR_STAGING === "1";
  const key = String(env[serviceKeyNames[role][isStaging ? 1 : 0]] || "");
  return isStaging && key.length < 32 ? "" : key;
}

export function configuredHub({role, host, env}) {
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
