import { createServer } from "node:http";
import express from "express";
import { resolve } from "node:path";
import { createApp } from "../../server/app.js";
import { testStore } from "./database.js";

const db = await testStore();
const app = createApp(db, {
  googleClientId: "",
  bootstrapToken: "",
  production: false,
  securityHeaders: true,
});
const server = createServer(app);
for (const page of ["about", "privacy", "terms"]) {
  app.get([`/${page}`, `/${page}/`], (_req, res) =>
    res.sendFile(resolve(`dist/${page}.html`)),
  );
}
app.use(express.static("dist"));
app.get("/{*path}", (_req, res) => res.sendFile(resolve("dist/index.html")));
server.listen(5174, "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  });
