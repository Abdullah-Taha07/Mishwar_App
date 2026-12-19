"""Verify staging isolation in source without reading secrets or contacting Cloudflare."""
import tomllib
from pathlib import Path

STAGING_D1_ID = "9f88415f-4e4c-4fe8-8f79-f19b51165263"
HUB = Path(__file__).resolve().parents[1] / "apps" / "hub"

def load(name):
    with (HUB / name).open("rb") as f:
        return tomllib.load(f)

def verify(prod, stage):
    if prod.get("name") != "mishwar-api" or stage.get("name") != "mishwar-api-staging":
        raise ValueError("wrong Worker target")
    if set(stage) != {"name", "main", "compatibility_date", "workers_dev", "preview_urls", "d1_databases", "r2_buckets", "vars"}:
        raise ValueError("unexpected staging config keys")
    if (stage["main"] != "dist/server/index.js" or stage["main"] != prod["main"]
            or stage["compatibility_date"] != prod["compatibility_date"]
            or stage["workers_dev"] is not True):
        raise ValueError("staging entry point differs")
    if stage["preview_urls"] is not False:
        raise ValueError("staging version URLs must be disabled")
    if stage["vars"] != {
        "MISHWAR_STAGING": "1",
        "MISHWAR_STAGING_REQUIRE_GATEWAY": "1",
        "REQUIRE_COMMERCIAL_ROUTES": "true",
        "TOMTOM_ENABLED": "true",
    }:
        raise ValueError("unexpected staging environment variables")
    expected = {
        "d1_databases": ("DB", "database_name", "mishwar-db-staging", {"binding", "database_name", "database_id", "migrations_dir"}),
        "r2_buckets": ("BUCKET", "bucket_name", "mishwar-storage-staging", {"binding", "bucket_name"}),
    }
    for kind, (binding, name_key, name, fields) in expected.items():
        rows = stage[kind]
        if len(rows) != 1 or set(rows[0]) != fields:
            raise ValueError("unexpected staging binding structure")
        row = rows[0]
        if row["binding"] != binding or row[name_key] != name:
            raise ValueError("wrong staging binding")
        if prod["previews"][kind] != rows:
            raise ValueError("staging target disagrees with the reviewed preview bindings")
        if any(live[name_key] == name for live in prod[kind]):
            raise ValueError("staging resource overlaps production")
        if kind == "d1_databases":
            if row["migrations_dir"] != "drizzle" or any(
                live["database_id"] == row["database_id"] for live in prod[kind]
            ):
                raise ValueError("staging database overlaps production or wrong migrations path")
            if row["database_id"] != STAGING_D1_ID:
                raise ValueError("staging database does not match the approved identifier")

if __name__ == "__main__":
    verify(load("wrangler.toml"), load("wrangler.staging.toml"))
    print("STAGING_SOURCE_ISOLATION_OK (not a cloud or field verification)")
