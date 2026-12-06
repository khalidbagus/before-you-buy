import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:3000",
    headless: true,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      args: ["--no-proxy-server"],
    },
  },
  webServer: {
    command: "node dist/src/api/server.js",
    port: 3000,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: "3000",
      HOST: "127.0.0.1",
      NODE_ENV: "production",
      BYB_STATIC_DIR: "web/dist-http",
    },
  },
});
