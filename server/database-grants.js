const identifier = (value) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(value))
    throw new Error("Invalid database identifier");
  return `"${value}"`;
};

// Reapply after migrations so new tables are usable without granting DDL access.
export async function applyDatabaseGrants(
  db,
  {
    schema = "public",
    runtime = "sipnplay_runtime",
    backup = "sipnplay_backup",
  } = {},
) {
  const s = identifier(schema);
  for (const [role, writable] of [
    [runtime, true],
    [backup, false],
  ]) {
    if (
      !(await db.prepare("SELECT 1 FROM pg_roles WHERE rolname = $1").get(role))
    )
      continue;
    const r = identifier(role);
    await db.exec(`REVOKE ALL ON SCHEMA ${s} FROM ${r}`);
    await db.exec(`GRANT USAGE ON SCHEMA ${s} TO ${r}`);
    await db.exec(`REVOKE ALL ON ALL TABLES IN SCHEMA ${s} FROM ${r}`);
    await db.exec(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA ${s} FROM ${r}`);
    await db.exec(`GRANT SELECT ON ALL TABLES IN SCHEMA ${s} TO ${r}`);
    if (writable) {
      const tables = await db
        .prepare(
          "SELECT tablename FROM pg_tables WHERE schemaname = $1 AND tablename != 'schema_migrations'",
        )
        .all(schema);
      for (const { tablename } of tables)
        await db.exec(
          `GRANT INSERT, UPDATE, DELETE ON ${s}.${identifier(tablename)} TO ${r}`,
        );
      await db.exec(
        `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${s} TO ${r}`,
      );
    } else
      await db.exec(`GRANT SELECT ON ALL SEQUENCES IN SCHEMA ${s} TO ${r}`);
  }
}
