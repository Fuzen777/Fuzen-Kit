import { defineConfig } from "@playwright/test";

const port = Number(process.env.FUZEN_KIT_TEST_PORT ?? 5199);

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.spec.ts",
  globalSetup: "./tests/browser/warmUp.ts",
  fullyParallel: false,
  timeout: 30_000,
  globalTimeout: 180_000,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: "msedge",
    headless: true,
    viewport: { width: 1024, height: 720 },
  },
  webServer: {
    command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/tests/browser/scroll-harness.html`,
    reuseExistingServer: false,
    timeout: 20_000,
  },
});
