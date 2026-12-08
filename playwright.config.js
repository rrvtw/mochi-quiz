const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 180000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3099',
    channel: 'chrome',
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-dev-shm-usage',
        '--no-sandbox',
      ],
    },
  },
  webServer: {
    command: 'npm start',
    url: 'http://127.0.0.1:3099/api/health',
    reuseExistingServer: false,
    timeout: 30000,
    env: {
      PORT: '3099',
      PUBLIC_URL: 'http://127.0.0.1:3099',
    },
  },
});
