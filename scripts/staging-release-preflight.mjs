import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {stagingBuildParity} from './staging-build-parity.mjs';
import {stagingRoleReadiness} from './staging-role-readiness.mjs';

export async function stagingReleasePreflight(manifest, {
  parity = stagingBuildParity, probeRoles = stagingRoleReadiness,
} = {}) {
  if (!manifest) throw Error('A pinned release manifest is required');
  const build = await parity({manifest});
  const roleStatus = build.total === 4 && build.matched === 4 ? await probeRoles() : null;
  return {
    expectedRevision: build.expectedRevision,
    status: !roleStatus ? 'build_mismatch' :
      roleStatus.total !== 4 || roleStatus.passed !== 4 ? 'role_checks_failed' :
      roleStatus.stagingRoadConfigured !== true ? 'staging_road_not_configured' : 'route_configured_accounts_unverified',
    build, roleStatus, adminSignedIn: false, fieldAcceptance: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: node scripts/staging-release-preflight.mjs <manifest.json>');
    const report = await stagingReleasePreflight(JSON.parse(await readFile(process.argv[2], 'utf8')));
    console.log(JSON.stringify(report));
    if (report.status !== 'route_configured_accounts_unverified') process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
