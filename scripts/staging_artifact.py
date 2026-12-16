"""Seal or verify a local Mishwar staging build, without provider access."""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

FILES = ("index.js", "wrangler.staging.toml")
WORKER = "mishwar-api-staging"

def digest(path):
    if not path.is_file() or path.is_symlink():
        raise ValueError("invalid staging artifact file")
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()

def verify(folder, commit, tree, expected_manifest=None):
    if not all(re.fullmatch("[a-f0-9]{40}", x) for x in (commit, tree)):
        raise ValueError("invalid immutable Git identifiers")
    if {p.name for p in folder.iterdir()} != {*FILES, "manifest.json"}:
        raise ValueError("unexpected staging artifact entries")
    manifest = folder / "manifest.json"
    manifest_hash = digest(manifest)
    if expected_manifest is not None and (
        not re.fullmatch("[a-f0-9]{64}", expected_manifest) or expected_manifest != manifest_hash
    ):
        raise ValueError("staging manifest differs from build job output")
    expected = {"version":1, "worker":WORKER, "commit":commit, "tree":tree,
                "files":{name:digest(folder / name) for name in FILES}}
    if json.loads(manifest.read_text()) != expected:
        raise ValueError("invalid staging artifact manifest")
    return expected

def build(folder, commit, tree):
    folder.mkdir()
    for name, source in zip(FILES, ("apps/hub/dist/server/index.js", "apps/hub/wrangler.staging.toml")):
        digest(Path(source))
        shutil.copyfile(source, folder / name)
    manifest = {"version":1, "worker":WORKER, "commit":commit, "tree":tree,
                "files":{name:digest(folder / name) for name in FILES}}
    (folder / "manifest.json").write_text(json.dumps(manifest, sort_keys=True) + "\n")
    return verify(folder, commit, tree)

if __name__ == "__main__":
    op, folder, commit, tree, *proof = sys.argv[1:]
    if op == "seal" and not proof:
        build(Path(folder), commit, tree)
        print(digest(Path(folder) / "manifest.json"))
    elif op == "verify" and len(proof) == 1:
        print(json.dumps(verify(Path(folder), commit, tree, proof[0]), sort_keys=True))
    else:
        raise SystemExit("usage: staging_artifact.py seal|verify DIR COMMIT TREE [EXPECTED_MANIFEST_SHA256]")
