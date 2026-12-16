#!/usr/bin/env bash
set -euo pipefail
[[ $# = 1 && ( "$1" = dry-run || "$1" = upload ) ]] || exit 64
mode=$1
[[ "${GITHUB_ACTIONS:-}" = true &&
   "${GITHUB_REPOSITORY:-}" = Abdullah-Taha07/Mishwar_App &&
   "${GITHUB_REF:-}" = refs/heads/main &&
   ( "${GITHUB_EVENT_NAME:-}" = push || "${GITHUB_EVENT_NAME:-}" = workflow_dispatch ) ]] || exit 75

# Never pass host credentials to verification, tooling version checks or dry runs.
cf_account=${CLOUDFLARE_ACCOUNT_ID:-}
cf_token=${CLOUDFLARE_API_TOKEN:-}
unset CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN
[[ -n "${BUILD_MANIFEST:-}" ]] || exit 76
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
test "$(git rev-parse 'HEAD^{tree}')" = "$BUILD_TREE"
test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha')" = "$GITHUB_SHA"
unset GH_TOKEN GITHUB_TOKEN
python3 scripts/verify_staging_worker.py
cmp apps/hub/wrangler.staging.toml worker-promotion/wrangler.staging.toml
python3 scripts/staging_artifact.py verify worker-promotion "$GITHUB_SHA" "$BUILD_TREE" "$BUILD_MANIFEST"
wrangler="$PWD/scripts/staging-upload-toolchain/node_modules/.bin/wrangler"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
export WRANGLER_SEND_METRICS=false XDG_CONFIG_HOME="$scratch/xdg"
mkdir -p "$scratch/worker/dist/server"
cp worker-promotion/index.js "$scratch/worker/dist/server/index.js"
cp worker-promotion/wrangler.staging.toml "$scratch/worker/wrangler.staging.toml"
test "$("$wrangler" --version)" = '4.173.1'
cd "$scratch/worker"
args=(versions upload --config wrangler.staging.toml --strict --keep-vars
  --tag "${GITHUB_SHA:0:12}" --message "Mishwar staging $GITHUB_SHA; unactivated")
if [[ "$mode" = dry-run ]]; then
  "$wrangler" "${args[@]}" --dry-run
  exit 0
fi
export LC_ALL=C
if [[ ! "$cf_account" =~ ^[a-f0-9]{32}$ || ! "$cf_token" =~ ^[A-Za-z0-9_-]{20,128}$ ]]; then
  echo 'Staging upload refused: invalid account or raw token format' >&2
  exit 78
fi
CLOUDFLARE_ACCOUNT_ID="$cf_account" CLOUDFLARE_API_TOKEN="$cf_token" "$wrangler" "${args[@]}"
