// SQLite is retained only for importing existing local installations.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { template } from "./template.js";

export const DEMO_ID = "public-demo";
export const DEMO_SLUG = "sip-and-play-demo";

export function pruneDemoAttempts(db) {
  db.prepare(
    "DELETE FROM attempts WHERE event_id = ? AND created <= datetime('now', '-24 hours')",
  ).run(DEMO_ID);
  if (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'auth_challenges'",
      )
      .get()
  ) {
    db.prepare("DELETE FROM auth_challenges WHERE expires <= ?").run(
      Date.now(),
    );
    db.prepare("DELETE FROM sessions WHERE expires <= ?").run(Date.now());
    // Retention is opt-in for legacy events; new events retain results for 90 days after closing.
    db.prepare(
      "DELETE FROM attempts WHERE event_id IN (SELECT id FROM events WHERE status = 'closed' AND retention_days IS NOT NULL AND closed_at + retention_days * 86400000 <= ?)",
    ).run(Date.now());
  }
}

function migrateOwnership(db, path) {
  if (db.prepare("SELECT value FROM settings WHERE key = 'ownership_v1'").get())
    return;
  if (
    path !== ":memory:" &&
    db.prepare("SELECT id FROM admins LIMIT 1").get()
  ) {
    db.prepare("VACUUM INTO ?").run(`${path}.pre-ownership-${Date.now()}.bak`);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'host' CHECK(role IN ('host','operator')), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')), email_verified INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE password_credentials (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, password_hash TEXT NOT NULL);
      CREATE TABLE identities (provider TEXT NOT NULL, subject TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, email TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(provider, subject), UNIQUE(user_id, provider));
      CREATE TABLE auth_challenges (token TEXT PRIMARY KEY, expires INTEGER NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE);
      INSERT INTO users (id, email, role) SELECT id, email, CASE WHEN id = (SELECT MIN(id) FROM admins) THEN 'operator' ELSE 'host' END FROM admins;
      INSERT INTO password_credentials (user_id, password_hash) SELECT id, password FROM admins;
      CREATE TABLE sessions_v2 (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL, authenticated_at INTEGER NOT NULL DEFAULT 0);
      INSERT INTO sessions_v2 (token, user_id, expires) SELECT token, admin_id, expires FROM sessions;
      DROP TABLE sessions;
      ALTER TABLE sessions_v2 RENAME TO sessions;
      DROP TABLE admins;
      ALTER TABLE events ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
      ALTER TABLE events ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE events ADD COLUMN closed_at INTEGER;
      ALTER TABLE events ADD COLUMN retention_days INTEGER;
      ALTER TABLE attempts ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
      UPDATE events SET owner_id = (SELECT MIN(id) FROM users) WHERE id != 'public-demo';
      UPDATE events SET locked = 1 WHERE EXISTS (SELECT 1 FROM attempts WHERE attempts.event_id = events.id);
      CREATE INDEX events_owner ON events(owner_id);
      CREATE TABLE reports (id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed')), created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE INDEX reports_status ON reports(status, created);
      INSERT INTO settings (key, value) VALUES ('ownership_v1', '1');
    `);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function openStore(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, status TEXT NOT NULL, config TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL, answers TEXT NOT NULL DEFAULT '[]', score INTEGER NOT NULL DEFAULT 0, completed INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS attempts_event ON attempts(event_id);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  if (
    !db.prepare("SELECT value FROM settings WHERE key = 'ownership_v1'").get()
  ) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, admin_id INTEGER REFERENCES admins(id), expires INTEGER NOT NULL);
    `);
  }
  if (!db.prepare("SELECT value FROM settings WHERE key = 'seeded'").get()) {
    db.prepare(
      "INSERT OR IGNORE INTO events (id, slug, status, config) VALUES (?, ?, ?, ?)",
    ).run(
      "sample-wedding",
      "emma-and-james",
      "live",
      JSON.stringify(template()),
    );
    db.prepare("INSERT INTO settings VALUES ('seeded', 'true')").run();
  }
  db.prepare(
    "INSERT OR IGNORE INTO events (id, slug, status, config) VALUES (?, ?, ?, ?)",
  ).run(DEMO_ID, DEMO_SLUG, "live", JSON.stringify(template()));
  migrateOwnership(db, path);
  pruneDemoAttempts(db);
  return db;
}
