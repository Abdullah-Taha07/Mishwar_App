import json
import tempfile
import unittest
from pathlib import Path
from staging_artifact import verify

class CandidateTest(unittest.TestCase):
    def test_exact_and_fail_closed(self):
        import hashlib
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            hashes = {}
            for name in ('index.js','wrangler.staging.toml'):
                data = name.encode()
                (p / name).write_bytes(data)
                hashes[name] = hashlib.sha256(data).hexdigest()
            expected = dict(commit='a'*40,tree='b'*40,worker='mishwar-api-staging',version=1,files=hashes)
            manifest = p / 'manifest.json'
            manifest.write_text(json.dumps(expected))
            self.assertEqual(verify(p, 'a'*40, 'b'*40), expected)
            for sha, tree in [('b'*40,'b'*40),('a'*40,'c'*40),('HEAD','b'*40)]:
                with self.assertRaises(ValueError):
                    verify(p,sha,tree)
            manifest.write_text(json.dumps(dict(expected,worker='mishwar-api')))
            with self.assertRaises(ValueError):
                verify(p,'a'*40,'b'*40)
            manifest.write_text(json.dumps(expected))
            (p/'extra').touch()
            with self.assertRaises(ValueError):
                verify(p,'a'*40,'b'*40)
            (p/'extra').unlink()
            (p/'index.js').write_text('tampered')
            with self.assertRaises(ValueError):
                verify(p,'a'*40,'b'*40)
            (p/'index.js').unlink()
            (p/'index.js').symlink_to(p/'wrangler.staging.toml')
            with self.assertRaises(ValueError):
                verify(p,'a'*40,'b'*40)
