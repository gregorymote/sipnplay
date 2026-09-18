import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { openStore, DEMO_ID, DEMO_SLUG } from "./store.js";
import { template } from "./template.js";
import { applyDatabaseGrants } from "./database-grants.js";

export async function migrate(db) {
  await db.transaction(async () => {
    await db.lock("schema-migrations");
    await db.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    );
    const directory = new URL("./migrations/", import.meta.url);
    for (const name of (await readdir(directory))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      const sql = await readFile(new URL(name, directory), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const applied = await db
        .prepare("SELECT checksum FROM schema_migrations WHERE name = $1")
        .get(name);
      if (applied) {
        if (applied.checksum !== checksum)
          throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await db.exec(sql);
      await db
        .prepare(
          "INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)",
        )
        .run(name, checksum);
    }
    await db
      .prepare(
        "INSERT INTO events (id, slug, status, config) VALUES ($1, $2, 'live', $3) ON CONFLICT (id) DO NOTHING",
      )
      .run(DEMO_ID, DEMO_SLUG, JSON.stringify(template()));
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const db = openStore(
    process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL,
  );
  try {
    await migrate(db);
    await db.transaction(() => applyDatabaseGrants(db));
    console.log("Database migrations complete.");
  } finally {
    await db.close();
  }
}
