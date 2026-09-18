import { openStore } from "./store.js";

const [command, rawEmail] = process.argv.slice(2);
if (!["operator", "assign-legacy"].includes(command) || !rawEmail) {
  console.error(
    "Usage: node server/manage.js <operator|assign-legacy> <email>",
  );
  process.exit(1);
}
const db = openStore(process.env.DB_PATH || "data/sipnplay.sqlite");
try {
  const user = db
    .prepare("SELECT id FROM users WHERE email = ? AND status = 'active'")
    .get(rawEmail.trim().toLowerCase());
  if (!user)
    throw new Error("An active account with that email was not found.");
  if (command === "operator") {
    db.prepare("UPDATE users SET role = 'operator' WHERE id = ?").run(user.id);
    console.log("Operator access granted to the selected account.");
  } else {
    const result = db
      .prepare(
        "UPDATE events SET owner_id = ? WHERE owner_id IS NULL AND id != 'public-demo'",
      )
      .run(user.id);
    console.log(
      `Assigned ${result.changes} unowned legacy events to the selected account.`,
    );
  }
} finally {
  db.close();
}
