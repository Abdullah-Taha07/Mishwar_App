#!/usr/bin/env bash
set -euo pipefail
[[ $# = 1 && ( "$1" = check || "$1" = dry-run || "$1" = upload ) ]] || exit 64
mode="$1"
wrangler_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
wrangler="$wrangler_dir/node_modules/.bin/wrangler"
reviewed_root="$(cd -- "$wrangler_dir/../.." && pwd)"
reviewed_config="$reviewed_root/apps/hub/wrangler.staging.toml"
test "$(git rev-parse HEAD)" = 1348c52f41ab735165f0b792d146a3112b7741aa
test "$(git rev-parse 'HEAD^{tree}')" = 2c17e6e4072a670fc59759a3007ead8b6171ee42
sha256sum -c <<'HASHES'
791d876b1e2d6c63220026949bf9f86030c8e9a02f4fef70940d351bd4cce6dc  apps/hub/dist/server/index.js
9a040a47c9be02f218534dc656a1bc9758ee3101134c88673baec4d6e57de5f9  apps/hub/wrangler.staging.toml
HASHES
# The candidate code and original configuration stay pinned. Validate the
# separately reviewed upload configuration before using it for either run.
python3 scripts/verify_staging_worker.py
printf '%s  %s\n' 'a5bc49257ef0c65c67280e345f57d343cdb3fefa4b3d77d9f4fe03dbb5d79614' "$reviewed_config" | sha256sum -c
python3 "$reviewed_root/scripts/verify_staging_worker.py"
if [[ "$mode" = check ]]; then
  exit 0
fi
# Do not inherit CI's user configuration or enable Wrangler telemetry.
export WRANGLER_SEND_METRICS=false
XDG_CONFIG_HOME="$(mktemp -d)"
export XDG_CONFIG_HOME
upload_config=
trap 'rm -rf -- "$XDG_CONFIG_HOME"; if [[ -n "$upload_config" ]]; then rm -f -- "$upload_config"; fi' EXIT
test "$(env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID "$wrangler" --version)" = '4.173.1'
cd apps/hub
upload_config="$(mktemp --suffix=.toml .mishwar-staging-upload.XXXXXX)"
# Only the D1 binding and ID are present in Cloudflare's version settings.
# Keep name and migrations_dir in the canonical file for local tooling,
# but not in the upload input: Wrangler treats edits inside arrays as conflicts.
sed -e '/^database_name = "mishwar-db-staging"$/d' \
    -e '/^migrations_dir = "drizzle"$/d' -- "$reviewed_config" > "$upload_config"
printf '%s  %s\n' 'b161161a0bee3cedf01d0a942cc15350a8e37760b3e709de4002bd49b9b1814a' "$upload_config" | sha256sum -c
args=(versions upload --config "$upload_config" --strict --keep-vars
  --tag 1348c52 --message 'Mishwar staging candidate 1348c52; unactivated')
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
