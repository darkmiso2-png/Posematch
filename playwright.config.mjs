import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.PLAYWRIGHT_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: BASE_URL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    trace: "off"
  },
  projects: [
    {
      name: "mobile-chromium",
      use: {
        browserName: "chromium"
      }
    }
  ],
  webServer: {
    command: "node e2e/static-server.mjs",
    url: BASE_URL,
    env: {
      PORT: String(PORT)
    },
    reuseExistingServer: !process.env.CI,
    timeout: 15_000
  }
});
