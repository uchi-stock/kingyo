import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInMemoryRankingRepository } from '../../test/helpers/inMemoryRankingRepository.js'
import { createRankingService } from './rankingService.js'

describe('rankingService', () => {
  let repository
  let service

  beforeEach(() => {
    repository = createInMemoryRankingRepository()
    service = createRankingService(repository)
  })

  it('記録が無い場合は空配列を返す', async () => {
    expect(await service.getRanking()).toEqual([])
  })

  it('記録を追加すると取得できる', async () => {
    await service.addRankingEntry({ timeMs: 12345, catchCount: 3 })
    const entries = await service.getRanking()
    expect(entries).toHaveLength(1)
    expect(entries[0].timeMs).toBe(12345)
    expect(entries[0].catchCount).toBe(3)
    expect(typeof entries[0].recordedAt).toBe('string')
  })

  it('記録時間が長い順（降順）に並べ替えられる', async () => {
    await service.addRankingEntry({ timeMs: 1000, catchCount: 1 })
    await service.addRankingEntry({ timeMs: 3000, catchCount: 3 })
    const entries = await service.addRankingEntry({ timeMs: 2000, catchCount: 2 })
    expect(entries.map((entry) => entry.timeMs)).toEqual([3000, 2000, 1000])
  })

  // 記録時間が1000, 2000, ... の記録をcount件投稿する
  async function addEntries(count) {
    for (let i = 1; i <= count; i += 1) {
      await service.addRankingEntry({ timeMs: i * 1000, catchCount: 1 })
    }
  }

  const timesOf = (entries) => entries.map((entry) => entry.timeMs)

  it('10件を超えて投稿しても書き込み時には削除せず、表示は上位10件に絞る（issue #169）', async () => {
    const deleteById = vi.spyOn(repository, 'deleteById')
    await addEntries(12)
    const expected = [12000, 11000, 10000, 9000, 8000, 7000, 6000, 5000, 4000, 3000]
    expect(timesOf(await service.getRanking())).toEqual(expected)
    expect(await repository.list()).toHaveLength(12)
    expect(deleteById).not.toHaveBeenCalled()
  })

  it('timeMsが数値でない場合はバリデーションエラーになる', async () => {
    await expect(service.addRankingEntry({ timeMs: 'invalid', catchCount: 1 })).rejects.toMatchObject({
      name: 'ValidationError',
      statusCode: 400,
    })
  })

  it('timeMsが負の値の場合はバリデーションエラーになる', async () => {
    await expect(service.addRankingEntry({ timeMs: -1, catchCount: 1 })).rejects.toMatchObject({
      name: 'ValidationError',
    })
  })

  it('catchCountが数値でない場合はバリデーションエラーになる', async () => {
    await expect(service.addRankingEntry({ timeMs: 100, catchCount: 'invalid' })).rejects.toMatchObject({
      name: 'ValidationError',
    })
  })

  it('露骨に不正な記録（timeMs 0でcatchCount 999999）は拒否される（issue #167）', async () => {
    await expect(service.addRankingEntry({ timeMs: 0, catchCount: 999999 })).rejects.toMatchObject({
      name: 'ValidationError',
      statusCode: 400,
    })
    expect(await service.getRanking()).toEqual([])
  })

  it('catchCountが整数でない場合は拒否される', async () => {
    await expect(service.addRankingEntry({ timeMs: 10000, catchCount: 1.5 })).rejects.toMatchObject({
      name: 'ValidationError',
    })
  })

  it('短すぎる時間に多すぎる捕獲数は拒否される', async () => {
    await expect(service.addRankingEntry({ timeMs: 100, catchCount: 8 })).rejects.toMatchObject({
      name: 'ValidationError',
    })
  })

  it('通常の記録（1匹目が即時・ボーナスで8匹超え）は受け付けられる', async () => {
    await service.addRankingEntry({ timeMs: 0, catchCount: 1 })
    const entries = await service.addRankingEntry({ timeMs: 60000, catchCount: 12 })
    expect(entries).toHaveLength(2)
  })

  it('並行投稿では1件も削除されず、表示は上位10件になる（issue #169）', async () => {
    await addEntries(10)
    const deleteById = vi.spyOn(repository, 'deleteById')
    await Promise.all(
      [20000, 21000, 500, 600].map((timeMs) => service.addRankingEntry({ timeMs, catchCount: 1 })),
    )
    expect(timesOf(await service.getRanking())).toEqual([
      21000, 20000, 10000, 9000, 8000, 7000, 6000, 5000, 4000, 3000,
    ])
    expect(await repository.list()).toHaveLength(14)
    expect(deleteById).not.toHaveBeenCalled()
  })

  it('件数が20件以下なら、クリーンアップは何も削除しない', async () => {
    await addEntries(20)
    expect(await service.cleanupRanking()).toBe(0)
    expect(await repository.list()).toHaveLength(20)
  })

  it('件数が20件を超えたら、クリーンアップは上位10件だけを残す', async () => {
    await addEntries(21)
    expect(await service.cleanupRanking()).toBe(11)
    expect(timesOf(await repository.list()).sort((a, b) => a - b)).toEqual([
      12000, 13000, 14000, 15000, 16000, 17000, 18000, 19000, 20000, 21000,
    ])
  })

  it('クリーンアップの読み取り後に投稿された記録は削除されない（issue #169）', async () => {
    await addEntries(21)
    // クリーンアップがlist()した直後、削除する前に、別の投稿が割り込む
    const racingRepository = {
      ...repository,
      async list() {
        const snapshot = await repository.list()
        await service.addRankingEntry({ timeMs: 99000, catchCount: 1 })
        return snapshot
      },
    }
    await createRankingService(racingRepository).cleanupRanking()
    expect(timesOf(await service.getRanking())[0]).toBe(99000)
    expect(await repository.list()).toHaveLength(11)
  })

  it('getRankingの戻り値にidフィールドは含まれない（公開APIの形状を最小限にする）', async () => {
    await service.addRankingEntry({ timeMs: 100, catchCount: 1 })
    const [entry] = await service.getRanking()
    expect(entry).toEqual({ timeMs: 100, catchCount: 1, recordedAt: expect.any(String) })
  })
})
