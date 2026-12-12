import {pathToFileURL} from "node:url";

const STAGING = "https://mishwar-api-staging.abduuallah3.workers.dev";
const VERSION_PATTERN = /^v-[a-f0-9]{12}$/;

export async function checkStaging({fetcher = fetch, expected} = {}) {
  if (expected !== undefined && !VERSION_PATTERN.test(expected)) throw Error("Invalid expected build version");
  async function request(path, type) {
    const response = await fetcher(new URL(path, STAGING), {
      method: "GET", credentials: "omit", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (response.status !== 200 || !(response.headers.get("content-type") || "").toLowerCase().startsWith(type)) {
      throw Error(`Unexpected staging response: ${path} HTTP ${response.status}`);
    }
    return response;
  }
  const [health, build, launch] = await Promise.all([
    request("/api/health", "application/json").then(r=>r.json()),
    request("/version.json", "application/json").then(r=>r.json()),
    request("/launch", "text/html").then(r=>r.text()),
  ]);
  if (![health?.ready, health?.operationsReady, health?.dispatchReady].every(v=>v===true)) {
    throw Error("Staging Worker did not report operational readiness");
  }
  if (typeof build?.version !== "string" || !VERSION_PATTERN.test(build.version)) throw Error("Invalid staging build version");
  if (expected && build.version !== expected) throw Error(`Staging build mismatch: ${build.version}`);
  if (!/<title>[^<]*مشوار[^<]*<\/title>/.test(launch)) throw Error("Staging did not return the Mishwar captain page");
  return {health: "ready", version: build.version, captainPage: "reachable",
    candidateMatched: expected ? true : null, resourceIsolation: "not_verified", fieldAcceptance: false};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args[0] && !args[0].startsWith("--expected="))) throw Error("Usage: node scripts/staging-live-readiness.mjs [--expected=v-<build>]");
    console.log(JSON.stringify(await checkStaging({expected:args[0]?.slice("--expected=".length)})));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
