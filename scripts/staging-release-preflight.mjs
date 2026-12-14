import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {stagingBuildParity} from './staging-build-parity.mjs';
import {stagingRoleReadiness} from './staging-role-readiness.mjs';
import {stagingRouteProbe} from './staging-route-probe.mjs';

export async function stagingReleasePreflight(manifest, {
  parity = stagingBuildParity, probeRoles = stagingRoleReadiness, routeFixture, probeRoute = stagingRouteProbe,
} = {}) {
  if (!manifest) throw Error('A pinned release manifest is required');
  const build = await parity({manifest});
  const roleStatus = build.total === 4 && build.matched === 4 ? await probeRoles() : null;
  const status = !roleStatus ? 'build_mismatch' :
    roleStatus.total !== 4 || roleStatus.passed !== 4 ? 'role_checks_failed' :
    roleStatus.stagingRoadConfigured !== true ? 'staging_road_not_configured' : 'route_configured_accounts_unverified';
  const routeProbe = status === 'route_configured_accounts_unverified' && routeFixture !== undefined
    ? await probeRoute(routeFixture) : null;
  return {
    expectedRevision: build.expectedRevision,
    status: routeProbe ? (routeProbe.result === 'estimate_verified' ? 'route_estimate_verified_accounts_unverified' : routeProbe.result==='staging_road_not_configured' ? 'staging_road_not_configured' : 'stage_route_probe_failed') : status,
    build, roleStatus, routeProbe, adminSignedIn: false, fieldAcceptance: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (![3,4].includes(process.argv.length)) throw Error('Usage: node scripts/staging-release-preflight.mjs <manifest.json> [approved-test-points.json]');
    const routeFixture = process.argv[3] ? JSON.parse(await readFile(process.argv[3], 'utf8')) : undefined;
    const report = await stagingReleasePreflight(JSON.parse(await readFile(process.argv[2], 'utf8')), {routeFixture});
    console.log(JSON.stringify(report));
    if (!['route_configured_accounts_unverified','route_estimate_verified_accounts_unverified'].includes(report.status)) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
