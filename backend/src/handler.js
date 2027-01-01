import { createRankingRepository } from './repositories/rankingRepository.js'
import { createRouter } from './router.js'
import { createRankingService } from './services/rankingService.js'

// ランキング投稿の本文は数十バイトのため、上限を大きく超える本文は
// JSONとして解析する前に413で弾く（無制限に解析させない）
export const MAX_BODY_BYTES = 2048

// DynamoDBクライアント・repository・serviceの組み立てをここに閉じ込め、他はAWS SDKに
// 依存させない（dev-standards docs/serverless-api-dynamodb-pattern.md）
const repository = createRankingRepository({ tableName: process.env.RANKING_TABLE_NAME })
const rankingService = createRankingService(repository)
const router = createRouter({ rankingService })

// API Gateway HTTP API（payload format 2.0）のeventを受け取り、routerへ委譲する
// 純粋な変換層。ANY /{proxy+}ルートはOPTIONSメソッドにも一致してしまい、HTTP APIの
// CORS自動プリフライト応答が働かないため、ここでOPTIONSを最初に判定し204を返す
// （dev-standards docs/serverless-api-dynamodb-pattern.md「CORSとOPTIONSプリフライト」）
export async function handler(event) {
  const method = event.requestContext?.http?.method
  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: {}, body: '' }
  }

  // API Gatewayが本文をbase64化して渡す場合（isBase64Encoded）があるため復号する。
  // そのまま渡すとJSONとして読めず、正しい投稿まで400になってしまう
  const rawBody = event.body ?? undefined
  const body =
    typeof rawBody === 'string' && event.isBase64Encoded
      ? Buffer.from(rawBody, 'base64').toString('utf-8')
      : rawBody
  if (typeof body === 'string' && Buffer.byteLength(body) > MAX_BODY_BYTES) {
    return {
      statusCode: 413,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'リクエストボディが大きすぎます' }),
    }
  }

  const result = await router.handleRequest({
    method,
    path: event.requestContext?.http?.path,
    body,
  })

  return {
    statusCode: result.statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(result.body),
  }
}

// 定期実行（serverless.ymlのschedule）の入口。投稿の処理から分離した削除を行う（issue #169）
export async function cleanupHandler() {
  const deletedCount = await rankingService.cleanupRanking()
  console.log(`ランキングのクリーンアップ: ${deletedCount}件を削除`)
  return { deletedCount }
}
