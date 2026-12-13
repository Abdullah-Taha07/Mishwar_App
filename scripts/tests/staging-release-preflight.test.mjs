import test from 'node:test';
import assert from 'node:assert/strict';
import {stagingReleasePreflight} from '../staging-release-preflight.mjs';

const manifest = {revision:'a'.repeat(40),versions:{}};
const parity = matched => async ({manifest:received}) => {
  assert.equal(received, manifest);
  return {expectedRevision:manifest.revision,matched,total:4};
};

test('an older or partially published version stops before role probes', async () => {
  const result = await stagingReleasePreflight(manifest, {
    parity:parity(3), probeRoles:async()=>assert.fail('do not accept mixed releases'),
  });
  assert.equal(result.status,'build_mismatch');
  assert.equal(result.roleStatus,null);
  assert.equal(result.fieldAcceptance,false);
});

test('all four role checks are mandatory after build parity, with no signed-in or field claim', async () => {
  for (const [passed,stagingRoadConfigured,status] of [[3,true,'role_checks_failed'],[4,undefined,'staging_road_not_configured'],[4,false,'staging_road_not_configured'],[4,true,'route_configured_accounts_unverified']]) {
    const result = await stagingReleasePreflight(manifest, {
      parity:parity(4),probeRoles:async()=>({passed,total:4,stagingRoadConfigured}),
    });
    assert.equal(result.status,status);
    assert.equal(result.expectedRevision,manifest.revision);
    assert.equal(result.adminSignedIn,false);
    assert.equal(result.fieldAcceptance,false);
  }
});

test('a missing manifest stops without making any request', async () => {
  await assert.rejects(stagingReleasePreflight(null, {parity:async()=>assert.fail()}), /pinned release/);
});
