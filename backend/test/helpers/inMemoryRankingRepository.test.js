import { describe, expect, it } from 'vitest'
import { createInMemoryRankingRepository } from './inMemoryRankingRepository.js'

// rankingRepository.jsと同じインターフェース（list/put/deleteById）を持つ
// テスト用in-memory実装（issue #112）。単体テスト・E2Eの土台のため、
// 実DynamoDB版と食い違う挙動（上書き・削除・インスタンス間の独立性）を固定する
describe('createInMemoryRankingRepository', () => {
  it('初期状態では空の一覧を返す', async () => {
    const repository = createInMemoryRankingRepository()
    await expect(repository.list()).resolves.toEqual([])
  })

  it('putした記録がlistに現れ、同じidのputは上書きになる', async () => {
    const repository = createInMemoryRankingRepository()
    await repository.put({ id: 'a', timeMs: 1000, catchCount: 1 })
    await repository.put({ id: 'b', timeMs: 2000, catchCount: 2 })
    await repository.put({ id: 'a', timeMs: 3000, catchCount: 3 })

    const entries = await repository.list()
    expect(entries).toHaveLength(2)
    expect(entries.find((entry) => entry.id === 'a')).toEqual({
      id: 'a',
      timeMs: 3000,
      catchCount: 3,
    })
  })

  it('deleteByIdで消え、存在しないidの削除でも例外を投げない', async () => {
    const repository = createInMemoryRankingRepository()
    await repository.put({ id: 'a', timeMs: 1000, catchCount: 1 })

    await repository.deleteById('a')
    await expect(repository.list()).resolves.toEqual([])
    await expect(repository.deleteById('missing')).resolves.toBeUndefined()
  })

  it('インスタンスごとに保存内容が独立している', async () => {
    const first = createInMemoryRankingRepository()
    const second = createInMemoryRankingRepository()
    await first.put({ id: 'a', timeMs: 1000, catchCount: 1 })

    await expect(second.list()).resolves.toEqual([])
  })
})
