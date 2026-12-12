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
