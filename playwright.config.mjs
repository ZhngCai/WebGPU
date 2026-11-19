import { defineConfig } from '@playwright/test'

const preview = process.env.LAB_PREVIEW === '1'
const port = preview ? 4176 : 4175
const baseURL = `http://127.0.0.1:${port}`
const browser = process.env.LAB_BROWSER ?? 'chrome'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 30000,
  use: {
    baseURL,
    ...(browser === 'webkit' ? { browserName: 'webkit' } : { channel: browser }),
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run ${preview ? 'preview' : 'dev'} -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
})
