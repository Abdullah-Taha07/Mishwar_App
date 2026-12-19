#!/usr/bin/env bash
set -euo pipefail
[[ $# = 1 && ( "$1" = dry-run || "$1" = upload ) ]] || exit 64
mode="$1"
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
test "$(git -C "$root/candidate" rev-parse HEAD)" = 1348c52f41ab735165f0b792d146a3112b7741aa
python3 "$root/scripts/verify_staging_worker.py"
printf '%s  %s\n' a056dbc03011b8b0bafd4cf7ea406e98bb9b2579aa7cb5c81cc1c40cec9410fb "$root/candidate/apps/hub/dist/server/index.js" | sha256sum -c
export WRANGLER_SEND_METRICS=false
XDG_CONFIG_HOME="$(mktemp -d)"
export XDG_CONFIG_HOME
config=
trap 'rm -rf -- "$XDG_CONFIG_HOME"; if [[ -n "$config" ]]; then rm -f -- "$config"; fi' EXIT
wrangler="$root/scripts/staging-upload-toolchain/node_modules/.bin/wrangler"
test "$(env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID "$wrangler" --version)" = '4.173.1'
cd "$root/candidate/apps/hub"
config="$(mktemp --suffix=.toml .mishwar-free-routing-upload.XXXXXX)"
sed -e '/^database_name = "mishwar-db-staging"$/d' \
    -e '/^migrations_dir = "drizzle"$/d' -- "$root/apps/hub/wrangler.staging.toml" > "$config"
printf '%s  %s\n' b161161a0bee3cedf01d0a942cc15350a8e37760b3e709de4002bd49b9b1814a "$config" | sha256sum -c
args=(versions upload --config "$config" --strict --keep-vars
  --tag stage-free-routing-1348c52 --message 'Mishwar staging free routing 1348c52; unactivated')
if [[ "$mode" = dry-run ]]; then
  unset CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
  "$wrangler" "${args[@]}" --dry-run
  exit 0
fi
[[ "${GITHUB_ACTIONS:-}" = true &&
   "${GITHUB_REPOSITORY:-}" = Abdullah-Taha07/Mishwar_App &&
   "${GITHUB_REF:-}" = refs/heads/main &&
   "${GITHUB_EVENT_NAME:-}" = workflow_dispatch ]] || exit 75
export LC_ALL=C
[[ "${CLOUDFLARE_ACCOUNT_ID:-}" =~ ^[a-f0-9]{32}$ &&
   "${CLOUDFLARE_API_TOKEN:-}" =~ ^[A-Za-z0-9_-]{20,128}$ ]] || {
  echo 'Missing or malformed staging upload authorization' >&2
  exit 77
}
"$wrangler" "${args[@]}"
