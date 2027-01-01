import { describe, expect, it, vi } from 'vitest'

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

const { handler, cleanupHandler } = await import('./handler.js')

const event = (method, path, body) => ({
  requestContext: { http: { method, path } },
  body,
})

describe('handler（API Gateway HTTP API payload format 2.0の変換層）', () => {
  it('OPTIONSプリフライトはrouterへ委譲せず204を返す', async () => {
    const response = await handler(event('OPTIONS', '/ranking'))
    expect(response).toEqual({ statusCode: 204, headers: {}, body: '' })
  })

  it('GET /rankingはJSON文字列のbodyとContent-Typeで返す', async () => {
    const response = await handler(event('GET', '/ranking'))
    expect(response.statusCode).toBe(200)
    expect(response.headers).toEqual({ 'Content-Type': 'application/json' })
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

  it('定期実行のクリーンアップは、増えた記録を上位10件まで削除する（issue #169）', async () => {
    for (let i = 0; i < 21; i += 1) {
      await handler(event('POST', '/ranking', JSON.stringify({ timeMs: 30000 + i, catchCount: 1 })))
    }

    const { deletedCount } = await cleanupHandler()

    expect(deletedCount).toBeGreaterThanOrEqual(11)
    expect(await cleanupHandler()).toEqual({ deletedCount: 0 })
    const get = await handler(event('GET', '/ranking'))
    expect(JSON.parse(get.body)).toHaveLength(10)
  })
})
