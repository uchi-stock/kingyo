// CORSはLambda側で扱う（issue #167）。API Gatewayのcors設定はAPI全体に効き、
// 公開情報を読むだけのGETまで制限してしまうため、POSTだけを本番フロントエンドの
// オリジンに限る。curl等はOriginを付けない・偽装できるため、この制限は
// ブラウザ経由の悪用への抑止にとどまる。
// allowedOriginが未設定の環境（ローカル・テスト）では制限しない。本番は
// serverless.ymlが必ず設定する
function isRestricted(method, allowedOrigin) {
  return method === 'POST' && Boolean(allowedOrigin)
}

export function isOriginAllowed({ method, origin, allowedOrigin }) {
  return !isRestricted(method, allowedOrigin) || origin === undefined || origin === allowedOrigin
}

export function corsHeaders({ method, origin, allowedOrigin }) {
  if (!isRestricted(method, allowedOrigin)) {
    return { 'Access-Control-Allow-Origin': '*' }
  }
  return origin === allowedOrigin
    ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
    : { Vary: 'Origin' }
}

// プリフライトでは、これから送るメソッド（Access-Control-Request-Method）で判定する
export function preflightHeaders({ requestMethod, origin, allowedOrigin }) {
  const headers = corsHeaders({ method: requestMethod, origin, allowedOrigin })
  if (!headers['Access-Control-Allow-Origin']) {
    return headers
  }
  return {
    ...headers,
    'Access-Control-Allow-Methods': 'GET,POST',
    'Access-Control-Allow-Headers': 'Content-Type',
  }
}
