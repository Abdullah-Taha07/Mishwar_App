// These are distinct Workers. Never use a caller-provided URL or redirect to
// select a Worker for a Vercel deployment.
const productionHub = "https://mishwar-api.abduuallah3.workers.dev";
const stagingHub = "https://mishwar-api-staging.abduuallah3.workers.dev";
const productionHosts = {
  rider: "mishwar-rider.vercel.app",
  admin: "mishwar-admin-gamma.vercel.app"
};

export function configuredHub({role, host, env}) {
  const configured = String(env.HUB_URL || "").trim().replace(/\/+$/, "");
  if (env.VERCEL !== "1") return configured;
  if (!Object.hasOwn(productionHosts, role)) return "";
  if (env.MISHWAR_STAGING === "1") {
    return String(host || "").toLowerCase() !== productionHosts[role] &&
      configured === stagingHub ? stagingHub : "";
  }
  return env.VERCEL_ENV === "production" &&
    String(host || "").toLowerCase() === productionHosts[role] &&
    configured === productionHub ? productionHub : "";
}
