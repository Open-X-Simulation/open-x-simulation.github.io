-- OXS mail desk: a database of its own. Safe to run again. Times are milliseconds since 1970.

CREATE TABLE IF NOT EXISTS mails (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT    NOT NULL,                       -- group, reply, test
  subject    TEXT    NOT NULL,
  body       TEXT    NOT NULL,                       -- plain text; {name} becomes the name of the recipient
  version    TEXT    NOT NULL,                       -- fingerprint of subject, body and recipients: what was previewed is what is sent
  state      TEXT    NOT NULL DEFAULT 'draft',       -- draft, sending, stopped, done
  error      TEXT,                                   -- why it stopped by itself
  reply_to   INTEGER,                                -- inbox.id, for a reply
  by_user    INTEGER NOT NULL,                       -- who wrote and sent it
  by_name    TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at    INTEGER
);

-- One row, and one email, per person.
CREATE TABLE IF NOT EXISTS recipients (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  mail_id    INTEGER NOT NULL REFERENCES mails (id) ON DELETE CASCADE,
  email      TEXT    NOT NULL COLLATE NOCASE,
  name       TEXT    NOT NULL DEFAULT '',
  state      TEXT    NOT NULL DEFAULT 'waiting',     -- waiting, sending, sent, delivered, bounced, complained, failed, unknown
  batch      TEXT,                                   -- the request it went out with: repeated under the same name, it is not sent twice
  claimed_at INTEGER,                                -- counts towards the day's limit
  error      TEXT,
  UNIQUE (mail_id, email)
);
CREATE INDEX IF NOT EXISTS recipients_state ON recipients (state, claimed_at);
CREATE INDEX IF NOT EXISTS recipients_claimed ON recipients (claimed_at);

-- Who gets no more group emails: bounced, complained, or asked for it.
CREATE TABLE IF NOT EXISTS stops (
  email      TEXT    PRIMARY KEY COLLATE NOCASE,
  why        TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

-- What came in. Deleted after KEEP_DAYS (src/worker.js); the original stays in the team's mailbox.
CREATE TABLE IF NOT EXISTS inbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  resend_id   TEXT    NOT NULL UNIQUE,
  sender      TEXT    NOT NULL,
  name        TEXT    NOT NULL DEFAULT '',
  answer_to   TEXT    NOT NULL,                      -- the Reply-To of the letter, or its sender
  subject     TEXT    NOT NULL,
  text        TEXT,                                  -- empty until it could be fetched
  files       TEXT    NOT NULL DEFAULT '[]',         -- names of attachments; the files themselves are not kept
  message_id  TEXT,
  refs        TEXT,
  doubtful    INTEGER NOT NULL DEFAULT 0,            -- failed the DMARC check: the sender may be somebody else
  tries       INTEGER NOT NULL DEFAULT 0,
  received_at INTEGER NOT NULL,
  read_at     INTEGER
);
CREATE INDEX IF NOT EXISTS inbox_received ON inbox (received_at);
