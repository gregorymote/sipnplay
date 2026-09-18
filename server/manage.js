import { openStore } from "./store.js";

const [command, rawEmail] = process.argv.slice(2);
if (!["operator", "assign-legacy"].includes(command) || !rawEmail) {
  console.error(
    "Usage: node server/manage.js <operator|assign-legacy> <email>",
  );
  process.exit(1);
}
const db = openStore(
  process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL,
);
try {
  const user = await db
    .prepare("SELECT id FROM users WHERE email = $1 AND status = 'active'")
    .get(rawEmail.trim().toLowerCase());
  if (!user)
    throw new Error("An active account with that email was not found.");
  if (command === "operator") {
    await db
      .prepare("UPDATE users SET role = 'operator' WHERE id = $1")
      .run(user.id);
    console.log("Operator access granted to the selected account.");
  } else {
    const result = await db
      .prepare(
        "UPDATE events SET owner_id = $1 WHERE owner_id IS NULL AND id != 'public-demo'",
      )
      .run(user.id);
    console.log(
      `Assigned ${result.changes} unowned legacy events to the selected account.`,
    );
  }
} finally {
  await db.close();
}
