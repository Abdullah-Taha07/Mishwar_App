-- Private upload reservations. No storage permission or application is created here.
CREATE TABLE captain_upload_intents (
  id TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL,
  session_hash TEXT NOT NULL CHECK(length(session_hash)=64),
  purpose TEXT NOT NULL CHECK(purpose IN ('application','renewal')),
  manifest_json TEXT NOT NULL CHECK(length(manifest_json) BETWEEN 2 AND 4096),
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL CHECK(expires_ms > created_ms)
);
CREATE INDEX captain_upload_actor_expiry ON captain_upload_intents(actor, expires_ms);
