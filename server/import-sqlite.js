import { DatabaseSync, backup } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openStore as openLegacyStore } from "./legacy-store.js";
import { openStore } from "./store.js";
import { migrate } from "./migrate.js";

const tables = {
  users: ["id", "email", "name", "role", "status", "email_verified", "created"],
  password_credentials: ["user_id", "password_hash"],
  identities: ["provider", "subject", "user_id", "email", "created"],
  sessions: ["token", "user_id", "expires", "authenticated_at"],
  auth_challenges: ["token", "expires", "user_id"],
  events: [
    "id",
    "slug",
    "status",
    "config",
    "created",
    "owner_id",
    "locked",
    "closed_at",
    "retention_days",
  ],
  attempts: [
    "id",
    "event_id",
    "token",
    "name",
    "answers",
    "score",
    "completed",
    "created",
    "hidden",
  ],
  reports: ["id", "event_id", "reason", "status", "created"],
};

export async function importSqlite(db, path) {
  const directory = await mkdtemp(join(tmpdir(), "sip-import-"));
  let legacy;
  try {
    const snapshot = join(directory, "snapshot.sqlite");
    const source = new DatabaseSync(path, { readOnly: true });
    try {
      await backup(source, snapshot);
    } finally {
      source.close();
    }
    legacy = openLegacyStore(snapshot);
    await migrate(db);
    await db.transaction(async () => {
      await db.lock("schema-migrations");
      await db.lock("accounts");
      if (
        (await db.prepare("SELECT 1 FROM users LIMIT 1").get()) ||
        (await db
          .prepare("SELECT 1 FROM events WHERE id != 'public-demo' LIMIT 1")
          .get()) ||
        (await db.prepare("SELECT 1 FROM attempts LIMIT 1").get())
      ) {
        throw new Error(
          "Import requires an empty destination. Existing data was not changed.",
        );
      }
      await db.exec("DELETE FROM events WHERE id = 'public-demo'");
      for (const [table, columns] of Object.entries(tables)) {
        const insert = db.prepare(
          `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
        );
        for (const row of legacy.prepare(`SELECT * FROM ${table}`).all()) {
          await insert.run(
            ...columns.map((column) =>
              column === "created"
                ? new Date(`${row[column].replace(" ", "T")}Z`)
                : row[column],
            ),
          );
        }
      }
      await db.exec(
        "SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1), EXISTS(SELECT 1 FROM users))",
      );
    });
  } finally {
    legacy?.close();
    await rm(directory, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (!process.argv[2])
    throw new Error("Usage: npm run db:import -- path/to/sipnplay.sqlite");
  const db = openStore(
    process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL,
  );
  try {
    await importSqlite(db, process.argv[2]);
    console.log("SQLite import complete. The source file was not modified.");
  } finally {
    await db.close();
  }
}
