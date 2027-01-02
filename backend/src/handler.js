import { corsHeaders, isOriginAllowed, preflightHeaders } from './lib/cors.js'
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

function jsonResponse(statusCode, body, headers) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }
}

// API Gateway HTTP API（payload format 2.0）のeventを受け取り、routerへ委譲する
// 純粋な変換層。ANY /{proxy+}ルートはOPTIONSメソッドにも一致してしまい、HTTP APIの
// CORS自動プリフライト応答が働かないため、ここでOPTIONSを最初に判定し204を返す
// （dev-standards docs/serverless-api-dynamodb-pattern.md「CORSとOPTIONSプリフライト」）。
// CORSヘッダーもここで付ける（lib/cors.js。issue #167）
export async function handler(event) {
  const method = event.requestContext?.http?.method
  // 呼び出しのたびに読む（テストで差し替えられるようにする）
  const allowedOrigin = process.env.ALLOWED_ORIGIN
  // HTTP APIのpayload format 2.0では、ヘッダー名は小文字で渡る
  const origin = event.headers?.origin

  if (method === 'OPTIONS') {
    const requestMethod = event.headers?.['access-control-request-method']
    return { statusCode: 204, headers: preflightHeaders({ requestMethod, origin, allowedOrigin }), body: '' }
  }

  const headers = corsHeaders({ method, origin, allowedOrigin })
  // 許可ヘッダーを返さないだけでは、ブラウザが応答を読めないだけで記録は残るため、
  // サーバー側でも拒否する
  if (!isOriginAllowed({ method, origin, allowedOrigin })) {
    return jsonResponse(403, { message: '許可されていないオリジンです' }, headers)
  }

  // API Gatewayが本文をbase64化して渡す場合（isBase64Encoded）があるため復号する。
  // そのまま渡すとJSONとして読めず、正しい投稿まで400になってしまう
  const rawBody = event.body ?? undefined
  const body =
    typeof rawBody === 'string' && event.isBase64Encoded
      ? Buffer.from(rawBody, 'base64').toString('utf-8')
      : rawBody
  if (typeof body === 'string' && Buffer.byteLength(body) > MAX_BODY_BYTES) {
    return jsonResponse(413, { message: 'リクエストボディが大きすぎます' }, headers)
  }

  const result = await router.handleRequest({
    method,
    path: event.requestContext?.http?.path,
    body,
  })

  return jsonResponse(result.statusCode, result.body, headers)
}
