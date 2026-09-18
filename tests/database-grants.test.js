import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { testStore } from "./helpers/database.js";
import { applyDatabaseGrants } from "../server/database-grants.js";

test("runtime can use app tables but cannot alter schema; backup is read-only", async () => {
  const db = await testStore({ seedLegacy: false });
  const runtime = `runtime_${randomUUID().replaceAll("-", "")}`;
  const backup = `backup_${randomUUID().replaceAll("-", "")}`;
  try {
    const { schema } = await db
      .prepare("SELECT current_schema() AS schema")
      .get();
    await db.exec(`CREATE ROLE ${runtime} NOLOGIN`);
    await db.exec(`CREATE ROLE ${backup} NOLOGIN`);
    await applyDatabaseGrants(db, { schema, runtime, backup });
    async function as(role, sql) {
      return db.transaction(async () => {
        await db.exec(`SET LOCAL ROLE ${role}`);
        return db.exec(sql);
      });
    }
    await as(runtime, "SELECT * FROM events LIMIT 0");
    await as(
      runtime,
      "INSERT INTO users (email) VALUES ('role-test@example.com')",
    );
    await as(
      runtime,
      "UPDATE users SET email = 'updated@example.com' WHERE email = 'role-test@example.com'",
    );
    await as(runtime, "DELETE FROM users WHERE email = 'updated@example.com'");
    for (const sql of [
      "CREATE TABLE forbidden (id INT)",
      "DROP TABLE events",
      "TRUNCATE events",
      "DELETE FROM schema_migrations",
      "CREATE ROLE forbidden_role",
    ]) {
      await assert.rejects(as(runtime, sql), { code: "42501" });
    }
    await as(backup, "SELECT * FROM events LIMIT 0");
    await assert.rejects(as(backup, "DELETE FROM events"), { code: "42501" });
    await db.exec("CREATE TABLE future_feature (id SERIAL PRIMARY KEY)");
    await applyDatabaseGrants(db, { schema, runtime, backup });
    await as(runtime, "INSERT INTO future_feature DEFAULT VALUES");
    await as(backup, "SELECT * FROM future_feature");
  } finally {
    await db.exec(`DROP OWNED BY ${runtime}, ${backup}`);
    await db.exec(`DROP ROLE ${runtime}, ${backup}`);
    await db.close();
  }
});
