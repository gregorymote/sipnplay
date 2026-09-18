import { createApp } from "./app.js";
import { openStore, pruneDemoAttempts } from "./store.js";
import { createServer as createHttpServer } from "node:http";

const db = openStore();
await db.prepare("SELECT 1 FROM schema_migrations LIMIT 1").get();
const cleanup = setInterval(
  () =>
    pruneDemoAttempts(db).catch((error) =>
      console.error("Cleanup failed:", error.message),
    ),
  15 * 60 * 1000,
);
cleanup.unref();
const app = createApp(db);
const server = createHttpServer(app);
if (process.env.NODE_ENV !== "production") {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true, hmr: { server } },
    appType: "spa",
  });
  for (const page of ["about", "privacy", "terms"]) {
    app.get([`/${page}`, `/${page}/`], (req, _res, next) => {
      req.url = `/${page}.html`;
      next();
    });
  }
  app.use(vite.middlewares);
} else {
  const { default: express } = await import("express");
  const { resolve } = await import("node:path");
  for (const page of ["about", "privacy", "terms"]) {
    app.get([`/${page}`, `/${page}/`], (_req, res) =>
      res.sendFile(resolve(`dist/${page}.html`)),
    );
  }
  app.use(express.static("dist"));
  app.get("/{*path}", (_req, res) => res.sendFile(resolve("dist/index.html")));
}
const port = Number(process.env.PORT || 5173);
server.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});
server.listen(port, "0.0.0.0", () =>
  console.log(`Sip & Play is running at http://localhost:${port}`),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => {
    clearInterval(cleanup);
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  });
