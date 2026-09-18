import { createApp } from "./app.js";
import { openStore, pruneDemoAttempts } from "./store.js";
import { createServer as createHttpServer } from "node:http";

const db = openStore(process.env.DB_PATH || "data/sipnplay.sqlite");
setInterval(() => pruneDemoAttempts(db), 15 * 60 * 1000).unref();
const app = createApp(db);
const server = createHttpServer(app);
if (process.env.NODE_ENV !== "production") {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true, hmr: { server } },
    appType: "spa",
  });
  app.use(vite.middlewares);
} else {
  const { default: express } = await import("express");
  const { resolve } = await import("node:path");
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
