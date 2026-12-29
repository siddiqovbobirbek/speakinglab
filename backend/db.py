import json
import sqlite3
import time
from contextlib import contextmanager

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pw TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student', created REAL NOT NULL, last_seen REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS srs(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, kind TEXT NOT NULL, key TEXT NOT NULL,
  status TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0, due REAL, data TEXT NOT NULL DEFAULT '{}', updated REAL NOT NULL,
  PRIMARY KEY(user_id, kind, key));
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', ts REAL NOT NULL);
CREATE INDEX IF NOT EXISTS events_user ON events(user_id, kind, ts);
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  title TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', done REAL, by_name TEXT NOT NULL, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS partners(user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, profile TEXT NOT NULL, visible INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites(
  id TEXT PRIMARY KEY, a INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, b INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  topic TEXT NOT NULL, status TEXT NOT NULL, ts REAL NOT NULL);
CREATE TABLE IF NOT EXISTS ratings(invite TEXT NOT NULL, rater INTEGER NOT NULL, ratee INTEGER NOT NULL, good INTEGER NOT NULL, PRIMARY KEY(invite, rater));
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  from_mentor INTEGER NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL, ts REAL NOT NULL);
CREATE TABLE IF NOT EXISTS recordings(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, which TEXT NOT NULL, mime TEXT NOT NULL,
  peaks TEXT NOT NULL, ts REAL NOT NULL, PRIMARY KEY(user_id, which));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, reporter INTEGER NOT NULL, reported INTEGER NOT NULL, invite TEXT NOT NULL, reason TEXT NOT NULL, ts REAL NOT NULL);
-- What the admin typed in for a lesson; content/videos.txt stays the default.
CREATE TABLE IF NOT EXISTS videos(id TEXT PRIMARY KEY, url TEXT NOT NULL, professor TEXT NOT NULL, length TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS classes(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, code TEXT UNIQUE NOT NULL, owner INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  public INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS members(
  class_id INTEGER NOT NULL REFERENCES classes ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  joined REAL NOT NULL, PRIMARY KEY(class_id, user_id));
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);
CREATE TABLE IF NOT EXISTS goals(user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, track TEXT NOT NULL, day TEXT NOT NULL, target TEXT NOT NULL);
-- A tongue twister challenge and everybody's best try at it, the challenger's included.
CREATE TABLE IF NOT EXISTS duels(id TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, twister TEXT NOT NULL, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS plays(
  duel TEXT NOT NULL REFERENCES duels ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  score INTEGER NOT NULL, seconds REAL NOT NULL, PRIMARY KEY(duel, user_id));
CREATE INDEX IF NOT EXISTS plays_user ON plays(user_id);
-- Chats that get the daily question; user_id is empty for people who started the bot without an account.
CREATE TABLE IF NOT EXISTS telegram(chat INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, sent_day INTEGER NOT NULL DEFAULT 0);
"""

DAY = 86400
INTERVALS = [3, 7, 14]  # days


@contextmanager
def connect():
    con = sqlite3.connect(config.DATA_DIR / "speakinglab.db", timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    try:
        with con:
            yield con
    finally:
        con.close()


def init():
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    with connect() as con:
        con.execute("PRAGMA journal_mode=WAL")
        con.executescript(SCHEMA)
        have = {r["name"] for r in con.execute("PRAGMA table_info(users)")}
        for name, kind in (("blocked", "INTEGER NOT NULL DEFAULT 0"), ("age", "TEXT NOT NULL DEFAULT ''"), ("source", "TEXT NOT NULL DEFAULT ''")):  # age: kid, teen, adult or empty
            if name not in have:
                con.execute(f"ALTER TABLE users ADD COLUMN {name} {kind}")


def log(con, user_id, kind, ref="", data=None):
    con.execute("INSERT INTO events(user_id,kind,ref,data,ts) VALUES(?,?,?,?,?)",
                (user_id, kind, ref, json.dumps(data or {}, ensure_ascii=False), time.time()))


def srs_add(con, user_id, kind, key, status, data=None):
    """Queue an item; an item the learner already has keeps its progress."""
    cur = con.execute("INSERT OR IGNORE INTO srs VALUES(?,?,?,?,0,NULL,?,?)",
                      (user_id, kind, key, status, json.dumps(data or {}, ensure_ascii=False), time.time()))
    return cur.rowcount


def srs_pass(con, user_id, kind, key, status, data=None):
    """Record a successful spoken use. Only the first pass and passes on due items move the 3/7/14-day schedule."""
    now = time.time()
    srs_add(con, user_id, kind, key, status, data)
    row = con.execute("SELECT * FROM srs WHERE user_id=? AND kind=? AND key=?", (user_id, kind, key)).fetchone()
    step, due = row["step"], row["due"]
    if step == 0 or (due is not None and due <= now):
        due = now + INTERVALS[step] * DAY if step < len(INTERVALS) else None
        step += 1
    con.execute("UPDATE srs SET status=?, step=?, due=?, updated=? WHERE user_id=? AND kind=? AND key=?",
                (status, step, due, now, user_id, kind, key))
    return {"key": key, "status": status, "step": step, "due": due}


def srs_list(con, user_id, kind):
    return [{**dict(r), "data": json.loads(r["data"])} for r in
            con.execute("SELECT kind,key,status,step,due,data,updated FROM srs WHERE user_id=? AND kind=? ORDER BY updated DESC", (user_id, kind))]
