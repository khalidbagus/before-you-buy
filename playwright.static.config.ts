import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /static-website\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  use: {
    baseURL: "http://127.0.0.1:4174",
    headless: true,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      args: ["--no-proxy-server"],
    },
  },
  webServer: {
    command: "npm run preview:web:static",
    port: 4174,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
