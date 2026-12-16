import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from staging_artifact import verify


class BuildJobBinding(unittest.TestCase):
    def test_manifest_rewritten_with_replacement_bundle_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            commit, tree = 'a' * 40, 'b' * 40
            def write_package(bundle):
                files = {"index.js": bundle, "wrangler.staging.toml": b"unchanged"}
                for name, content in files.items():
                    (folder / name).write_bytes(content)
                manifest = json.dumps({
                    "worker": "mishwar-api-staging", "version": 1, "commit": commit,
                    "tree": tree, "files": {n: hashlib.sha256(b).hexdigest() for n, b in files.items()},
                }).encode()
                (folder / "manifest.json").write_bytes(manifest)
                return hashlib.sha256(manifest).hexdigest()
            approved = write_package(b"candidate bundle")
            verify(folder, commit, tree, approved)
            write_package(b"different bundle")
            with self.assertRaisesRegex(ValueError, "differs from build job"):
                verify(folder, commit, tree, approved)

    def test_missing_or_malformed_job_proof_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for name in ("index.js", "wrangler.staging.toml", "manifest.json"):
                (folder / name).write_bytes(b"")
            for proof in ("", "latest"):
                with self.subTest(proof=proof):
                    with self.assertRaisesRegex(ValueError, "differs from build job"):
                        verify(folder, "a" * 40, "b" * 40, proof)
