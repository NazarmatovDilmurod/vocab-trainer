-- Safe to run on every deploy: nothing here drops or changes existing data.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,      -- Telegram user id
  first_name    TEXT,
  username      TEXT,
  lang          TEXT,
  source        TEXT,                     -- start link payload, e.g. t.me/bot?start=ad1
  created_at    INTEGER NOT NULL,         -- unix seconds
  last_seen     INTEGER NOT NULL,
  verified      INTEGER NOT NULL DEFAULT 0, -- has received the trainer link
  remind_min    INTEGER,                  -- reminder time, minutes after midnight Tashkent; NULL = off
  last_reminded TEXT,                     -- YYYY-MM-DD (Tashkent) of the last reminder
  blocked       INTEGER NOT NULL DEFAULT 0, -- user blocked the bot
  state         TEXT                      -- what the bot is waiting for from this user
);

CREATE INDEX IF NOT EXISTS users_reminders ON users (remind_min, last_reminded)
  WHERE blocked = 0 AND verified = 1;

CREATE TABLE IF NOT EXISTS channels (
  id          INTEGER PRIMARY KEY,        -- Telegram chat id (-100...)
  title       TEXT,
  username    TEXT,
  type        TEXT,
  is_admin    INTEGER NOT NULL DEFAULT 0,
  can_invite  INTEGER NOT NULL DEFAULT 0,
  invite_link TEXT,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS broadcasts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id     INTEGER NOT NULL,
  from_chat_id INTEGER NOT NULL,
  message_id   INTEGER NOT NULL,
  status       TEXT NOT NULL,             -- draft | sending | done | stopped | cancelled
  cursor       INTEGER NOT NULL DEFAULT 0, -- last user id handled
  total        INTEGER NOT NULL DEFAULT 0,
  sent         INTEGER NOT NULL DEFAULT 0,
  failed       INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS approvals (
  user_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS approvals_at ON approvals (at);
