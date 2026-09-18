import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:5174",
    reducedMotion: "reduce",
    launchOptions: {
      executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
      args: ["--no-sandbox"],
    },
  },
  webServer: {
    command: "PORT=5174 DB_PATH=:memory: node server/index.js",
    url: "http://127.0.0.1:5174/api/health",
    reuseExistingServer: false,
  },
});
