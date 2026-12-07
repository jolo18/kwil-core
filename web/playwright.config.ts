import { defineConfig, devices } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'

// Two ways to run:
//   npx playwright test                 local: backend `kwil dev` (demo AI, dev login) + Vite
//   E2E_TARGET=live npx playwright test  the deployed stack: real sign-in, database and AI.
//     E2E_BASE_URL picks the web app (default: a local Vite build pointed at the live server).
//     Sign-in details come from web/.env.e2e.local (E2E_EMAIL, E2E_PASSWORD).
// Every test records video and screenshots into e2e-artifacts/<local|live>/.
if (existsSync('.env.e2e.local')) {
  for (const line of readFileSync('.env.e2e.local', 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
}

const live = process.env.E2E_TARGET === 'live'
const LIVE_API = process.env.E2E_API_URL ?? 'https://kwil-api-855838837319.asia-south1.run.app'
const LIVE_SUPABASE = 'https://mivdwdznvurjdfpeodbb.supabase.co'
const LIVE_SUPABASE_KEY = 'sb_publishable_ExItUA88wa2bFX3nYhwI_w_7Nmn8WwH'
// Local test servers use their own ports so they never collide with other apps.
const port = live ? 5174 : 5183
const localApi = 'http://127.0.0.1:8090'
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`
const launchOptions = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}

export default defineConfig({
  testDir: './e2e',
  outputDir: `./e2e-artifacts/${live ? 'live' : 'local'}/results`,
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  timeout: live || process.env.E2E_SLOW ? 20 * 60_000 : 3 * 60_000,
  expect: { timeout: live ? 60_000 : 20_000, toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' } },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: `e2e-artifacts/${live ? 'live' : 'local'}/report`, open: 'never' }]],
  // A single click or fill never needs long; this stops a stuck step from eating the test timeout.
  use: { baseURL, trace: 'off', video: 'on', screenshot: 'on', launchOptions, actionTimeout: 30_000 },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium' }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: process.env.E2E_BASE_URL
    ? []
    : live
      ? [
          {
            command: `npx vite --port ${port} --strictPort`,
            url: baseURL,
            reuseExistingServer: true,
            timeout: 60_000,
            env: { VITE_API_URL: LIVE_API, VITE_SUPABASE_URL: LIVE_SUPABASE, VITE_SUPABASE_KEY: LIVE_SUPABASE_KEY },
          },
        ]
      : [
          {
            command: 'cd ../backend && cargo run -q -- dev',
            url: `${localApi}/healthz`,
            reuseExistingServer: true,
            timeout: 600_000,
            env: {
              DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://postgres@localhost:5432/kwil',
              AI_PROVIDER: 'demo',
              AUTH_MODE: 'dev',
              BLOG_BASE_DOMAIN: 'localhost',
              API_PORT: '8090',
              BLOG_PORT: '8091',
            },
          },
          { command: `npx vite --port ${port} --strictPort`, url: baseURL, reuseExistingServer: true, timeout: 60_000, env: { KWIL_API_URL: localApi } },
        ],
})
