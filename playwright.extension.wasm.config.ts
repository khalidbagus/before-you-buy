import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /extension-serverless\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  use: {
    headless: true,
    launchOptions: {
      args: ["--no-proxy-server"],
    },
  },
});
