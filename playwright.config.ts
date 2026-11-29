import { defineConfig } from '@playwright/test';

// E2E against a static build whose AI is the scripted DemoProvider (VITE_FAKE_AI=1).
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:4174', viewport: { width: 1400, height: 900 } },
  webServer: {
    command: 'npm run build:e2e && npx vite preview --outDir dist-e2e --port 4174 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4174',
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
