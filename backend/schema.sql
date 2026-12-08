-- OXS sign-in service: tables. Safe to run again (nothing is dropped or overwritten).

-- One row per account at a provider. The same person signing in with GitHub and with ModelScope is two rows.
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  provider      TEXT    NOT NULL,                       -- 'github' or 'modelscope'
  provider_id   TEXT    NOT NULL,                       -- the provider's own id for the account; never changes
  login         TEXT    NOT NULL,                       -- username at the provider
  name          TEXT,                                   -- display name
  email         TEXT,
  avatar        TEXT,
  status        TEXT    NOT NULL DEFAULT 'registered',  -- ours to set: registered, approved, blocked ...
  created_at    INTEGER NOT NULL,                       -- milliseconds since 1970, like every time below
  last_login_at INTEGER NOT NULL,
  UNIQUE (provider, provider_id)
);

-- Signed-in browsers. Only the SHA-256 of the token is kept.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

-- One-time codes handed to the site after the provider's page; traded for a session within two minutes.
CREATE TABLE IF NOT EXISTS grants (
  code_hash  TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  challenge  TEXT    NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Stage 1: expressions of interest. A contributor may file one per dataset.
CREATE TABLE IF NOT EXISTS eois (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  dataset_name TEXT    NOT NULL,                        -- also inside data; here for easy listing
  data         TEXT    NOT NULL,                        -- the whole form as JSON (fields: EOI_FIELDS in src/worker.js)
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS eois_user ON eois (user_id);

-- The organising team: who may open the admin pages. 'owner' is set by hand (README.md) and may let others in;
-- 'admin' is given by an owner and may look. Everybody else has no row here.
CREATE TABLE IF NOT EXISTS roles (
  user_id    INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  role       TEXT    NOT NULL,                          -- 'owner' or 'admin'
  granted_by INTEGER,                                   -- the owner who gave it; empty for owners
  granted_at INTEGER NOT NULL
);

-- What a contributor tells us about themself on profile.html. It fills in the forms they start afterwards and gives
-- the organising team a way to reach them. Everything in it is optional.
CREATE TABLE IF NOT EXISTS profiles (
  user_id    INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  data       TEXT    NOT NULL,                          -- JSON (fields: PROFILE_FIELDS in src/worker.js)
  updated_at INTEGER NOT NULL
);

-- Messages from the organising team to one contributor, shown on their pages until they dismiss them. One kind so
-- far: 'removed', written when the team deletes a submission (DELETE /admin/eois/<id>). `data` keeps the name, the
-- reason given and the submission as it was, so a deletion made by mistake can be put back by hand.
CREATE TABLE IF NOT EXISTS notices (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL,
  data       TEXT    NOT NULL,                          -- JSON: { dataset_name, reason, filed_at, eoi }
  created_by INTEGER,                                   -- the member of the team who did it
  created_at INTEGER NOT NULL,
  read_at    INTEGER                                    -- when the contributor dismissed it; empty until then
);
CREATE INDEX IF NOT EXISTS notices_user ON notices (user_id);
