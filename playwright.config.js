import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 60000,
  expect: { timeout: 10000 },
  use: {
    baseURL: "http://127.0.0.1:5174",
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    launchOptions: {
      executablePath:
        process.env.CHROME_PATH ||
        (process.env.CI ? undefined : "/usr/bin/google-chrome"),
      args: ["--no-sandbox"],
    },
  },
  webServer: {
    command: "node --env-file-if-exists=.env tests/helpers/browser-server.js",
    url: "http://127.0.0.1:5174/api/health",
    reuseExistingServer: false,
  },
});
