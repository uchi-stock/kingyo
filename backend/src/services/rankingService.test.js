import { beforeEach, describe, expect, it } from 'vitest'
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

  it('上位10件を超える記録は切り捨てられ、repository側からも削除される', async () => {
    for (let i = 0; i < 12; i += 1) {
      await service.addRankingEntry({ timeMs: i * 1000, catchCount: i })
    }
    const entries = await service.getRanking()
    expect(entries).toHaveLength(10)
    // 上位10件は11, 10, 9, ..., 2（降順）のはず
    expect(entries.map((entry) => entry.timeMs)).toEqual([11000, 10000, 9000, 8000, 7000, 6000, 5000, 4000, 3000, 2000])
    // 切り捨てられた分はrepository側からも消えている（無制限に増え続けない）
    expect(await repository.list()).toHaveLength(10)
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

  it.each([
    ['捕獲数が上限ちょうど', { timeMs: 99 * 300, catchCount: 100 }],
    ['最短間隔ちょうど', { timeMs: 7 * 300, catchCount: 8 }],
    ['記録時間が上限ちょうど', { timeMs: 24 * 60 * 60 * 1000, catchCount: 1 }],
  ])('妥当性範囲の境界内は受け付ける: %s（issue #167）', async (_label, input) => {
    expect(await service.addRankingEntry(input)).toHaveLength(1)
  })

  it.each([
    ['捕獲数が上限超え', { timeMs: 100 * 300, catchCount: 101 }],
    ['最短間隔を1ms下回る', { timeMs: 7 * 300 - 1, catchCount: 8 }],
    ['記録時間が上限超え', { timeMs: 24 * 60 * 60 * 1000 + 1, catchCount: 1 }],
  ])('妥当性範囲の境界外は拒否し、記録しない: %s（issue #167）', async (_label, input) => {
    await expect(service.addRankingEntry(input)).rejects.toMatchObject({ name: 'ValidationError' })
    expect(await service.getRanking()).toEqual([])
  })

  it('並行投稿でも上位10件が消えず、最終的に上位10件だけが残る（issue #169）', async () => {
    // 既存の上位10件（10000〜19000ms）の上に、さらに良い記録と悪い記録を
    // 同時に投稿する。どの順序で処理されても、上位10件は
    // 20000・21000と既存の上位8件（12000〜19000）になるはず
    for (let i = 0; i < 10; i += 1) {
      await service.addRankingEntry({ timeMs: 10000 + i * 1000, catchCount: 1 })
    }
    await Promise.all([
      service.addRankingEntry({ timeMs: 20000, catchCount: 1 }),
      service.addRankingEntry({ timeMs: 21000, catchCount: 1 }),
      service.addRankingEntry({ timeMs: 1000, catchCount: 1 }),
      service.addRankingEntry({ timeMs: 2000, catchCount: 1 }),
    ])
    const expected = [21000, 20000, 19000, 18000, 17000, 16000, 15000, 14000, 13000, 12000]
    expect((await service.getRanking()).map((entry) => entry.timeMs)).toEqual(expected)
    // 並行投稿の直後は上限を超えて残る場合があるが、次の投稿のトリムで
    // repository側も上位10件だけになる
    await service.addRankingEntry({ timeMs: 3000, catchCount: 1 })
    expect(await repository.list()).toHaveLength(10)
    expect((await service.getRanking()).map((entry) => entry.timeMs)).toEqual(expected)
  })

  it('getRankingの戻り値にidフィールドは含まれない（公開APIの形状を最小限にする）', async () => {
    await service.addRankingEntry({ timeMs: 100, catchCount: 1 })
    const [entry] = await service.getRanking()
    expect(entry).toEqual({ timeMs: 100, catchCount: 1, recordedAt: expect.any(String) })
  })
})
