import 'dotenv/config';
import { defineConfig } from '@playwright/test';

const previewURL = 'http://127.0.0.1:3099';

export default defineConfig({
  testDir: './e2e',
  testIgnore: [
    '**/funnel-regressions.spec.ts',
    '**/playground-auth-real.spec.ts',
    '**/live-voice-paid.spec.ts',
    '**/auth-real.spec.ts',
    '**/checkout-flow.spec.ts',
    '**/full-flow.spec.ts',
    '**/gpt54-models.spec.ts',
    '**/gpt56-models.spec.ts',
    '**/minimax-m27.spec.ts',
    '**/new-models-live.spec.ts',
    '**/xai-video-live.spec.ts',
  ],
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: previewURL,
    launchOptions: {
      args: ['--disable-features=MediaRouter,DialMediaRouteProvider'],
    },
    viewport: { width: 1920, height: 1080 },
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npx vite preview --port=3099 --host=127.0.0.1 --strictPort',
    url: previewURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
  ],
});
