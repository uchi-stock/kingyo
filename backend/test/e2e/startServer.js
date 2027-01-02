import { createTestServer } from './testServer.js'

// frontendのPlaywright E2E（frontend/playwright.config.js）が起動する、ローカルの
// ランキングAPI（issue #170）。router・serviceは本番と同じで、保存先だけが
// in-memoryのため、E2Eの記録は本番のランキングへ入らない。
// ポート番号は、frontend/vite.config.tsのpreview.proxyの向き先と同じ値にする
const PORT = 8787

createTestServer().listen(PORT, () => {
  console.log(`E2E用ランキングAPI: http://localhost:${PORT}`)
})
