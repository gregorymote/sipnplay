import { spawn } from "node:child_process";
import { mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";

const connection = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!connection)
  throw new Error("DATABASE_URL or DIRECT_DATABASE_URL is required.");
const url = new URL(connection);
const password = decodeURIComponent(url.password);
url.password = "";
const directory = process.env.BACKUP_DIR || "backups";
await mkdir(directory, { recursive: true, mode: 0o700 });
const destination = join(
  directory,
  `sipnplay-${new Date().toISOString().replaceAll(":", "-")}.dump`,
);
const file = await open(destination, "wx", 0o600);
await file.close();
try {
  await new Promise((resolve, reject) => {
    const child = spawn(
      "pg_dump",
      [
        "--format=custom",
        "--no-owner",
        "--no-acl",
        `--dbname=${url.href}`,
        `--file=${destination}`,
      ],
      {
        env: { ...process.env, PGPASSWORD: password },
        stdio: ["ignore", "inherit", "inherit"],
      },
    );
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`pg_dump exited with status ${code}`)),
    );
  });
  console.log(`Backup created: ${destination}`);
} catch (error) {
  await rm(destination, { force: true });
  throw error;
}
