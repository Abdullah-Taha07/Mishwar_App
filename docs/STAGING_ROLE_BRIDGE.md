# Staging role bridge
The canonical Vercel staging rider and admin hosts use the exact isolated Worker
origin in `apps/vercel-hub-policy.mjs`. They do not consult the inherited
`HUB_URL` or fall back to legacy role keys. Preview deployments and wrong role
hosts cannot use the bridge.

Before publishing a candidate, provision two independently generated,
staging-only secrets (at least 32 characters). Enter them only in the two
corresponding project-scoped stores, never in Git, test output, or shared values.

| Staging Vercel project | Vercel environment name | Secret name on the staging Worker |
|---|---|---|
| `mishwar-rider-staging` | `MISHWAR_STAGING_RIDER_KEY` | `MISHWAR_STAGING_RIDER_KEY` |
| `mishwar-admin-staging` | `MISHWAR_STAGING_ADMIN_KEY` | `MISHWAR_STAGING_ADMIN_KEY` |

Set `MISHWAR_STAGING=1` only on those test projects as applicable. The Worker
must still use its separate D1 and R2 resources and staging provider policy.
Legacy Worker role variables are ignored at staging runtime; leave them
unchanged for the currently active older build and rollback. Do not change
any production projects. The admin's test login/session settings
are separate from these bridge keys. Set independently generated
`MISHWAR_STAGING_OWNER_PASSWORD` (minimum 16 characters) and
`MISHWAR_STAGING_OWNER_SESSION_SECRET` (minimum 32 characters) only in
`mishwar-admin-staging`. Use distinct values, never copy either from production,
and do not send them in chat or commit them. After upgrading, the owner must
sign in again. Missing dedicated credentials disable owner login; they do not
fall back to `ADMIN_LOGIN_PASSWORD` or `ADMIN_SESSION_SECRET`. Staff
authentication continues through the staging Worker.

After the controlled rollout, run `node scripts/staging-role-readiness.mjs` and verify 4/4 version parity, the rider service-status
response through its canonical host, the captain health response, and a signed-in
admin read using a staging account. Verify the actual same trip ID across all
three using isolated test records before inviting a field trial. None of these
checks alone constitutes physical-device or commercial acceptance.

To compare staging against the recorded Dec 12 release without using mutable
local build output, run:

```sh
node scripts/staging-build-parity.mjs --manifest docs/evidence/STAGING_BUILD_657e077.json
```

For a new candidate, record each fingerprint from artifacts built from the
exact reviewed revision, not from the live probes. The probe reports observed
versus expected build fingerprints; it does not attest Git provenance or field
acceptance. Never use the old manifest as evidence for new code.
