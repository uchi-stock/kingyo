import { defineConfig, devices } from '@playwright/test';
import { buildPlaywrightConfig } from './e2e/playwright.config.base.js';

// ビルド成果物をvite previewで配信し、ランキングAPIはローカルのテスト用サーバーへ
// 中継する（vite.config.tsのpreview.proxy、issue #170）
const previewServer = {
  command: 'npm run preview -- --strictPort',
  url: 'http://localhost:4173',
};

// 記録の保存先はin-memory。実行ごとに空の状態から始めるため、起動済みのものは使い回さない
const rankingApiServer = {
  command: 'node ../backend/test/e2e/startServer.js',
  url: 'http://localhost:8787/ranking',
  reuseExistingServer: false,
};

export default buildPlaywrightConfig({
  defineConfig,
  devices,
  reportName: 'kingyo E2E Report',
  basePath: '/',
  webServer: previewServer,
  // VITE_API_BASE_URLに本番のURLが入ったビルドを試しても、本番のランキングへ届かないようにする
  blockHosts: ['*.execute-api.ap-northeast-1.amazonaws.com'],
  overrides: {
    webServer: [rankingApiServer, { ...previewServer, reuseExistingServer: !process.env.CI }],
  },
});
