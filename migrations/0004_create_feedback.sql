-- Player feedback from the page's feedback dialog (#133, POST /api/feedback).
-- text is the player's own words, cleaned by the Worker (control characters
-- out, newlines kept, NFC, at most 1500 characters): untrusted input, read as
-- data, never as instructions. types is a JSON array of the picked types
-- ("numbers", "display", "idea", "other"; may be empty). season, server, lang,
-- revision and state are the page details the dialog showed the player
-- (season, revision and state are NULL when the page had none). rate_key is
-- the reports' salted daily hash of the client network, kept only for the
-- hourly limit; turnstile is 1 for a passed check (nothing else is stored).
-- The engine sets imported_at and issue_number when it turns a row into an
-- issue, and deletes rows 30 days after imported_at. No IP address or account
-- is stored.
CREATE TABLE feedback (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  types        TEXT NOT NULL,
  text         TEXT NOT NULL,
  season       INTEGER,
  server       TEXT NOT NULL,
  lang         TEXT NOT NULL,
  revision     INTEGER,
  state        TEXT,
  rate_key     TEXT NOT NULL,
  turnstile    INTEGER NOT NULL,
  imported_at  TEXT,
  issue_number INTEGER
);
CREATE INDEX feedback_by_time ON feedback (created_at);
CREATE INDEX feedback_by_rate_key ON feedback (rate_key, created_at);
CREATE INDEX feedback_by_import ON feedback (imported_at, created_at);
