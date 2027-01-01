import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// handler.jsはモジュール読み込み時にDynamoDB用のrepositoryを組み立てるため、
// in-memory実装へ差し替えて、実DynamoDBへ一切アクセスせずに検証する
vi.mock('./repositories/rankingRepository.js', () => ({
  createRankingRepository: () => {
    const store = new Map()
    return {
      async list() {
        return [...store.values()]
      },
      async put(entry) {
        store.set(entry.id, entry)
      },
      async deleteById(id) {
        store.delete(id)
      },
    }
  },
}))

const { handler } = await import('./handler.js')

const event = (method, path, body, headers) => ({
  requestContext: { http: { method, path } },
  headers,
  body,
})

describe('handler（API Gateway HTTP API payload format 2.0の変換層）', () => {
  it('OPTIONSプリフライトはrouterへ委譲せず204を返す', async () => {
    const response = await handler(event('OPTIONS', '/ranking'))
    expect(response).toMatchObject({ statusCode: 204, body: '' })
  })

  it('GET /rankingはJSON文字列のbodyとContent-Typeで返す', async () => {
    const response = await handler(event('GET', '/ranking'))
    expect(response.statusCode).toBe(200)
    expect(response.headers).toEqual({
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    })
    expect(JSON.parse(response.body)).toEqual([])
  })

  it('POST /rankingで投稿した記録がGETで返る', async () => {
    const post = await handler(
      event('POST', '/ranking', JSON.stringify({ timeMs: 12345, catchCount: 3 })),
    )
    expect(post.statusCode).toBe(200)
    expect(JSON.parse(post.body)).toHaveLength(1)

    const get = await handler(event('GET', '/ranking'))
    expect(JSON.parse(get.body)[0]).toMatchObject({ timeMs: 12345, catchCount: 3 })
  })

  it('不正な投稿は400、未定義のルートは404をJSONで返す', async () => {
    const invalid = await handler(event('POST', '/ranking', '{invalid'))
    expect(invalid.statusCode).toBe(400)
    expect(JSON.parse(invalid.body).message).toBeTruthy()

    const unknown = await handler(event('GET', '/unknown'))
    expect(unknown.statusCode).toBe(404)
    expect(JSON.parse(unknown.body)).toEqual({ message: 'Not Found' })
  })

  it('requestContextが無いeventでも例外にせず404を返す', async () => {
    const response = await handler({})
    expect(response.statusCode).toBe(404)
  })

  it('base64化された本文のPOSTも復号して受け付ける', async () => {
    const encoded = Buffer.from(JSON.stringify({ timeMs: 23456, catchCount: 4 })).toString('base64')
    const response = await handler({ ...event('POST', '/ranking', encoded), isBase64Encoded: true })
    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toContainEqual(
      expect.objectContaining({ timeMs: 23456, catchCount: 4 }),
    )
  })

  it('上限を超える本文は解析せず413を返す', async () => {
    const huge = JSON.stringify({ timeMs: 1, catchCount: 1, padding: 'x'.repeat(4096) })
    const response = await handler(event('POST', '/ranking', huge))
    expect(response.statusCode).toBe(413)
    expect(JSON.parse(response.body).message).toBeTruthy()
  })
})

describe('CORS: POSTだけを本番フロントエンドのオリジンに制限する（issue #167）', () => {
  const ALLOWED = 'https://example.cloudfront.net'
  const OTHER = 'https://evil.example.com'
  const body = JSON.stringify({ timeMs: 34567, catchCount: 2 })

  beforeEach(() => {
    vi.stubEnv('ALLOWED_ORIGIN', ALLOWED)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const preflight = (origin, requestMethod) =>
    handler(
      event('OPTIONS', '/ranking', undefined, {
        origin,
        'access-control-request-method': requestMethod,
      }),
    )

  it('本番オリジンからのPOSTのプリフライトは許可する', async () => {
    const response = await preflight(ALLOWED, 'POST')
    expect(response.statusCode).toBe(204)
    expect(response.headers).toMatchObject({
      'Access-Control-Allow-Origin': ALLOWED,
      'Access-Control-Allow-Methods': 'GET,POST',
      'Access-Control-Allow-Headers': 'Content-Type',
    })
  })

  it('他のオリジンからのPOSTのプリフライトは許可ヘッダーを返さない', async () => {
    const response = await preflight(OTHER, 'POST')
    expect(response.headers['Access-Control-Allow-Origin']).toBeUndefined()
  })

  it('他のオリジンからのGETのプリフライトは許可する', async () => {
    const response = await preflight(OTHER, 'GET')
    expect(response.headers['Access-Control-Allow-Origin']).toBe('*')
  })

  it('本番オリジンからのPOSTは受け付け、そのオリジンを許可して返す', async () => {
    const response = await handler(event('POST', '/ranking', body, { origin: ALLOWED }))
    expect(response.statusCode).toBe(200)
    expect(response.headers).toMatchObject({
      'Access-Control-Allow-Origin': ALLOWED,
      Vary: 'Origin',
    })
  })

  it('本番オリジンからの不正なPOSTの400も、画面から読めるようにする', async () => {
    const response = await handler(event('POST', '/ranking', '{invalid', { origin: ALLOWED }))
    expect(response.statusCode).toBe(400)
    expect(response.headers['Access-Control-Allow-Origin']).toBe(ALLOWED)
  })

  it('他のオリジンからのPOSTは403で拒否し、記録しない', async () => {
    const before = await handler(event('GET', '/ranking'))
    const response = await handler(event('POST', '/ranking', body, { origin: OTHER }))
    expect(response.statusCode).toBe(403)
    expect(response.headers['Access-Control-Allow-Origin']).toBeUndefined()
    const after = await handler(event('GET', '/ranking'))
    expect(after.body).toBe(before.body)
  })

  it('Originの無いPOSTは受け付ける（CORSはブラウザ以外を防がない）', async () => {
    const response = await handler(event('POST', '/ranking', body))
    expect(response.statusCode).toBe(200)
  })

  it('他のオリジンからのGETは制限しない', async () => {
    const response = await handler(event('GET', '/ranking', undefined, { origin: OTHER }))
    expect(response.statusCode).toBe(200)
    expect(response.headers['Access-Control-Allow-Origin']).toBe('*')
  })
})
