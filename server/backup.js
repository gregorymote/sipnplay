import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const directory = process.env.BACKUP_DIR || "data/backups";
mkdirSync(directory, { recursive: true });
const destination = join(
  directory,
  `sipnplay-${new Date().toISOString().replaceAll(":", "-")}.sqlite`,
);
const db = new DatabaseSync(process.env.DB_PATH || "data/sipnplay.sqlite", {
  readOnly: true,
});
try {
  await backup(db, destination);
  console.log(`Backup created: ${destination}`);
} finally {
  db.close();
}
