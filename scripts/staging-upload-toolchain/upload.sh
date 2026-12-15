#!/usr/bin/env bash
set -euo pipefail
[[ $# = 1 && ( "$1" = check || "$1" = dry-run || "$1" = upload ) ]] || exit 64
mode="$1"
wrangler_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
wrangler="$wrangler_dir/node_modules/.bin/wrangler"
test "$(git rev-parse HEAD)" = a8f0ffeb2a264457d052205d54bbd705187b97e4
test "$(git rev-parse 'HEAD^{tree}')" = 51f276f77f5177835ac7048e6f90cbf9efb7831d
sha256sum -c <<'HASHES'
6065c1c3ca0308388fdac06e64dfb8f92405226fd2d446560579b93bb75fdf65  apps/hub/dist/server/index.js
21aab209592d9f878ece32d0637fd8c7f97af70fd310c01257534d1a0facfb3f  apps/hub/wrangler.staging.toml
HASHES
python3 scripts/verify_staging_worker.py
if [[ "$mode" = check ]]; then
  exit 0
fi
# Do not inherit CI's user configuration or enable Wrangler telemetry.
export WRANGLER_SEND_METRICS=false
XDG_CONFIG_HOME="$(mktemp -d)"
export XDG_CONFIG_HOME
trap 'rm -rf -- "$XDG_CONFIG_HOME"' EXIT
test "$(env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID "$wrangler" --version)" = '4.173.1'
cd apps/hub
args=(versions upload --config wrangler.staging.toml --strict --keep-vars
  --tag a8f0ffe --message 'Mishwar staging candidate a8f0ffe; unactivated')
if [[ "$mode" = dry-run ]]; then
  unset CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
  "$wrangler" "${args[@]}" --dry-run
  exit 0
fi
[[ "${GITHUB_ACTIONS:-}" = true &&
   "${GITHUB_REPOSITORY:-}" = Abdullah-Taha07/Mishwar_App &&
   "${GITHUB_REF:-}" = refs/heads/main &&
   "${GITHUB_EVENT_NAME:-}" = workflow_dispatch ]] || exit 75
[[ "${CLOUDFLARE_ACCOUNT_ID:-}" =~ ^[a-f0-9]{32}$ && -n "${CLOUDFLARE_API_TOKEN:-}" ]] || {
  echo 'Staging uploader authorization missing or invalid account ID' >&2
  exit 77
}
# Reject pasted labels, whitespace, CR/LF and non-ASCII without printing the
# value. Otherwise Fetch may include the invalid header in its exception.
export LC_ALL=C
if [[ ! "$CLOUDFLARE_API_TOKEN" =~ ^[A-Za-z0-9_-]{20,128}$ ]]; then
  echo 'Invalid staging token format: use the raw token on one line' >&2
  exit 78
fi
"$wrangler" "${args[@]}"
