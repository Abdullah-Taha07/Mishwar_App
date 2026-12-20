# Isolated staging rollout — 2026-12-13

The review and tested merge are [PR #8](https://github.com/Abdullah-Taha07/Mishwar_App/pull/8) and [Source checks on main](https://github.com/Abdullah-Taha07/Mishwar_App/actions/runs/49103607327). Both the merged revision and the authorized staging release ref pointed to `2965ba86238f00de7d840c52e1ad4ca9ec87ded0`. No production deployment was requested or performed.

| Component | Expected and observed on its staging URL | Hosting evidence |
| --- | --- | --- |
| Rider | `v-1449c7da468b` | [Vercel](https://vercel.com/abdalla-8e98/mishwar-rider-staging/3bNjk4wEMk3Z4TgekcYC9LQqqQ4M) |
| Captain | `v-d2f0c46d9ae2` | [Vercel](https://vercel.com/abdalla-8e98/mishwar-captain-staging/9hCrJYcWE8yhvg8odsfjN7aiEYG6) |
| Admin | `v-24756fa8334a` | [Vercel](https://vercel.com/abdalla-8e98/mishwar-admin-staging/AkLKMywVDRMUZdCZoNEK9zCMSH1q) |
| API Worker | `v-d2f0c46d9ae2` | Staging version `fc3b99d7`, shown ready at 100% on the staging target |

Expected fingerprints were generated from an archive of the exact revision with `MISHWAR_STAGING=1 node scripts/run.mjs build`. **Set the staging flag before building**: the admin build excludes archived downloads in staging, so a default local build produces a different admin fingerprint. Compare against the recorded JSON:

```sh
node scripts/staging-release-preflight.mjs docs/evidence/STAGING_BUILD_2965ba8.json
```

Observed 4/4 fingerprints and 4/4 service checks: rider/captain/worker returned 200; the admin guest guard returned 401 as intended. Separately, a staging owner signed in through the browser and the protected dashboard loaded. This is not a same-trip test. No secrets, user identifiers, or screenshots containing account records are recorded here.

**Remaining:** One hosted trip with the same ID visible to rider, captain, and admin, using authorized test identities and a permitted route source. SMS and payment providers were not enabled. Do not mark phone ownership on synthetic accounts, import production data, or count a cloud rehearsal as physical field acceptance.
