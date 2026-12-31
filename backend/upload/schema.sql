-- OXS data submission: its table, in the same database as the sign-in service. Safe to run again.

-- One row per dataset handed in for an expression of interest. It outlives that and the account (no foreign keys),
-- because the data it describes does too.
CREATE TABLE IF NOT EXISTS submissions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  eoi_id     INTEGER NOT NULL UNIQUE,
  user_id    INTEGER NOT NULL,
  dataset_id TEXT    NOT NULL UNIQUE COLLATE NOCASE,       -- '<affiliation>/<dataset>', from the token
  repo       TEXT    NOT NULL UNIQUE COLLATE NOCASE,       -- the contributor's own repository on ModelScope
  revision   TEXT    NOT NULL,                             -- its commit when it was handed in
  digest     TEXT    NOT NULL UNIQUE,                      -- the verifier's fingerprint (digestOf in src/worker.js)
  files      INTEGER NOT NULL,
  bytes      INTEGER NOT NULL,
  token      TEXT    NOT NULL,
  card       TEXT    NOT NULL,                             -- meta/dataset_card.json as handed in
  invited    TEXT    NOT NULL DEFAULT '',                  -- the team's ModelScope account they invited, as they said
  state      TEXT    NOT NULL DEFAULT 'submitted',         -- submitted; then the team's: accepted
  created_at INTEGER NOT NULL,                             -- milliseconds since 1970
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS submissions_user ON submissions (user_id);

-- Which of the team's ModelScope accounts (INVITE) each expression of interest is asked to invite. Given once, evenly.
CREATE TABLE IF NOT EXISTS invites (
  eoi_id  INTEGER PRIMARY KEY,
  account TEXT    NOT NULL
);

-- Who is behind each of those ModelScope accounts, for the admin page. Filled in by hand (README.md); an account without a
-- row is shown by its own name.
CREATE TABLE IF NOT EXISTS managers (
  account TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  user_id INTEGER                                          -- their account on this site: whose list "mine" is
);
