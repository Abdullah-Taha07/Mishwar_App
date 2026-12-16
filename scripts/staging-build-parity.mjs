import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

const targets = [
  ["rider","rider","https://mishwar-rider-staging.vercel.app"],
  ["captain","hub","https://mishwar-captain-staging.vercel.app"],
  ["admin","admin","https://mishwar-admin-staging.vercel.app"],
  // Use the fixed, protected Captain gateway; do not probe the public Worker asset.
  ["worker","hub","https://mishwar-captain-staging.vercel.app","/api/staging-release"]
];
const valid = value => typeof value === "string" && /^v-[a-f0-9]{12}$/.test(value);

async function localVersion(app) {
  const file = new URL(`../apps/${app}/dist/public/version.json`,import.meta.url);
  return JSON.parse(await readFile(file,"utf8")).version;
}

function expectedSnapshot(manifest) {
  const roles=targets.map(([role])=>role);
  if (typeof manifest?.revision !== "string" || !/^[a-f0-9]{40}$/.test(manifest.revision)) {
    throw Error("Expected manifest requires a full Git revision");
  }
  const versions=manifest.versions;
  if (!versions || Object.keys(versions).length!==roles.length ||
      !roles.every(role=>Object.hasOwn(versions,role) && valid(versions[role]))) {
    throw Error("Expected manifest requires valid fingerprints for all four staging roles");
  }
  return {revision:manifest.revision,versions:{...versions}};
}

export async function createStagingBuildManifest({revision, readBuild=localVersion} = {}) {
  if(typeof revision!=="string" || !/^[a-f0-9]{40}$/.test(revision))
    throw Error("Expected manifest requires a full Git revision");
  const apps=[...new Set(targets.map(([,app])=>app))];
  const versionsByApp=Object.fromEntries(await Promise.all(apps.map(async app=>[app,await readBuild(app)])));
  const versions=Object.fromEntries(targets.map(([role,app])=>[role,versionsByApp[app]]));
  return expectedSnapshot({revision,versions});
}

export async function stagingBuildParity({fetcher=fetch, readBuild=localVersion, manifest} = {}) {
  const snapshot=manifest===undefined ? null : expectedSnapshot(manifest);
  // Refuse to probe until each expected fingerprint is valid.
  const inputs = await Promise.all(targets.map(async ([role,app,origin,path="/version.json"])=>{
    const expected=snapshot ? snapshot.versions[role] : await readBuild(app);
    if (!valid(expected)) throw Error(`Missing or invalid local build fingerprint: ${role}`);
    return {role,origin,path,expected};
  }));
  const results = await Promise.all(inputs.map(async ({role,origin,path,expected})=>{
    try {
      const response=await fetcher(new URL(path,origin),{
        method:"GET", redirect:"error", credentials:"omit", cache:"no-store",
        signal:AbortSignal.timeout(10000),
      });
      if (response.status!==200) return {role,expected,result:"http_error",status:response.status};
      if (!(response.headers.get("content-type")||"").toLowerCase().startsWith("application/json")) {
        return {role,expected,result:"invalid_version"};
      }
      const body=await response.json();
      if(!valid(body?.version)) return {role,expected,result:"invalid_version"};
      return {role,expected,observed:body.version,result:body.version===expected?"match":"mismatch"};
    }catch{
      return {role,expected,result:"probe_error"};
    }
  }));
  return {matched:results.filter(r=>r.result==="match").length,total:results.length,
    ...(snapshot ? {expectedRevision:snapshot.revision,revisionVerifiedByProbe:false} : {}),
    fieldAcceptance:false,resourceIsolation:"not_checked_by_probe",results};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const args=process.argv.slice(2);
    if(args[0]==="--write-manifest" && args.length===3 && args[1] && args[2]){
      const result=await createStagingBuildManifest({revision:args[2]});
      await writeFile(args[1],JSON.stringify(result,null,2)+"\n",{flag:"wx"});
    }else{
      if(args.length && (args.length!==2 || args[0]!=="--manifest" || !args[1])) {
        throw Error("Usage: node scripts/staging-build-parity.mjs [--manifest <file.json> | --write-manifest <file.json> <git-sha>]");
      }
      const manifest=args.length ? JSON.parse(await readFile(args[1],"utf8")) : undefined;
      const report=await stagingBuildParity({manifest});
      console.log(JSON.stringify(report));
      if(report.matched!==report.total) process.exitCode=1;
    }
  }catch(error){console.error(error.message);process.exitCode=1;}
}
