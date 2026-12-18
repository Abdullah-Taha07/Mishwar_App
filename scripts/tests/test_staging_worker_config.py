from copy import deepcopy
from unittest import TestCase

from scripts.verify_staging_worker import load, verify


class StagingWorkerConfigTests(TestCase):
    def setUp(self):
        self.prod = load("wrangler.toml")
        self.stage = load("wrangler.staging.toml")

    def test_checked_in_config(self):
        verify(self.prod, self.stage)

    def test_production_worker_name_is_rejected(self):
        self.stage["name"] = self.prod["name"]
        with self.assertRaises(ValueError):
            verify(self.prod, self.stage)

    def test_database_id_overlap_even_if_preview_agrees(self):
        self.stage["d1_databases"][0]["database_id"] = self.prod["d1_databases"][0]["database_id"]
        self.prod["previews"]["d1_databases"] = deepcopy(self.stage["d1_databases"])
        with self.assertRaisesRegex(ValueError, "overlaps production"):
            verify(self.prod, self.stage)

    def test_bucket_must_not_be_production(self):
        self.stage["r2_buckets"][0]["bucket_name"] = self.prod["r2_buckets"][0]["bucket_name"]
        with self.assertRaisesRegex(ValueError, "wrong staging binding"):
            verify(self.prod, self.stage)

    def test_staging_marker_is_required_and_other_vars_are_rejected(self):
        for value in ({}, {"MISHWAR_STAGING": "0"}, {"MISHWAR_STAGING": "1", "ADMIN_SERVICE_KEY": "synthetic"}):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "unexpected staging environment variables"):
                verify(self.prod, {**self.stage, "vars": value})

    def test_version_urls_must_be_off(self):
        with self.assertRaisesRegex(ValueError, "version URLs must be disabled"):
            verify(self.prod, {**self.stage, "preview_urls": True})

    def test_no_routes_crons_or_extra_bindings(self):
        for key, value in [

            ("routes", ["example.test/*"]),
            ("triggers", {"crons": ["* * * * *"]}),
            ("kv_namespaces", [{"binding": "EXTRA"}]),
        ]:
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "unexpected staging config"):
                verify(self.prod, {**self.stage, key: value})
