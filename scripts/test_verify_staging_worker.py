"""Regression coverage for the staging deployment's source isolation guard."""
from copy import deepcopy
import unittest

from verify_staging_worker import load, verify


class StagingIsolationTest(unittest.TestCase):
    def setUp(self):
        self.prod = load("wrangler.toml")
        self.stage = load("wrangler.staging.toml")

    def test_reviewed_pair_passes(self):
        verify(self.prod, self.stage)

    def test_matching_changed_preview_and_staging_ids_are_still_blocked(self):
        self.stage["d1_databases"][0]["database_id"] = "aabbccdd-1111-2222-3333-445566778899"
        self.prod["previews"]["d1_databases"] = deepcopy(self.stage["d1_databases"])
        with self.assertRaisesRegex(ValueError, "approved identifier"):
            verify(self.prod, self.stage)

    def test_approval_cannot_override_production_d1_overlap(self):
        self.prod["d1_databases"][0]["database_id"] = self.stage["d1_databases"][0]["database_id"]
        with self.assertRaisesRegex(ValueError, "database overlaps"):
            verify(self.prod, self.stage)

    def test_approval_cannot_override_production_r2_overlap(self):
        self.prod["r2_buckets"][0]["bucket_name"] = self.stage["r2_buckets"][0]["bucket_name"]
        with self.assertRaisesRegex(ValueError, "resource overlaps"):
            verify(self.prod, self.stage)
