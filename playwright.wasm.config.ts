import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /wasm-.*\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  use: {
    baseURL: "http://127.0.0.1:4173",
    headless: true,
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      args: ["--no-proxy-server"],
    },
  },
  webServer: {
    command: "npm run wasm:poc:preview",
    port: 4173,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
