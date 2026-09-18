import { randomUUID } from "node:crypto";
import { openStore } from "../../server/store.js";
import { migrate } from "../../server/migrate.js";
import { template } from "../../server/template.js";

export async function testStore({ seedLegacy = true } = {}) {
  if (!process.env.TEST_DATABASE_URL)
    throw new Error(
      "Set TEST_DATABASE_URL to a disposable PostgreSQL database.",
    );
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = openStore(process.env.TEST_DATABASE_URL);
  await admin.exec(`CREATE SCHEMA ${schema}`);
  const db = openStore(process.env.TEST_DATABASE_URL, {
    options: `-c search_path=${schema} -c timezone=UTC`,
  });
  try {
    await migrate(db);
    if (seedLegacy)
      await db
        .prepare(
          "INSERT INTO events (id, slug, status, config) VALUES ('sample-wedding', 'emma-and-james', 'live', $1)",
        )
        .run(JSON.stringify(template()));
  } catch (error) {
    await db.close();
    await admin.exec(`DROP SCHEMA ${schema} CASCADE`);
    await admin.close();
    throw error;
  }
  const close = db.close;
  db.close = async () => {
    await close();
    await admin.exec(`DROP SCHEMA ${schema} CASCADE`);
    await admin.close();
  };
  db.connectSibling = () =>
    openStore(process.env.TEST_DATABASE_URL, {
      options: `-c search_path=${schema} -c timezone=UTC`,
    });
  return db;
}
