import { randomUUID } from 'node:crypto'
import { ValidationError } from '../lib/errors.js'

// 保持する記録の上限件数。frontend/src/ranking/ranking.tsの既存ロジック（issue #89, #99）
// と同じ値・同じ並び替え規則（記録時間の降順）をサーバー側へ移した
const MAX_ENTRIES = 10

// 保存件数がこの値を超えたら、クリーンアップで上位MAX_ENTRIES件以外を削除する
const CLEANUP_THRESHOLD = 20

function sortAndTrim(entries) {
  return [...entries].sort((a, b) => b.timeMs - a.timeMs).slice(0, MAX_ENTRIES)
}

function toPublicEntry({ timeMs, catchCount, recordedAt }) {
  return { timeMs, catchCount, recordedAt }
}

function assertNonNegativeNumber(value, fieldName) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${fieldName}は0以上の数値である必要があります`)
  }
}

// 不正データ防止のための妥当性範囲（issue #167）。
// ログインが無く誰でも投稿できるため、ゲームの物理的制約から導ける範囲外の
// 記録（例: timeMs 0でcatchCount 999999）は拒否する。完全な捏造防止には
// ならないが、露骨な汚染を防ぐ。
// - catchCount上限: 初期の金魚は8匹で、ベストタイミングボーナス（issue #153）で
//   増えるため上限は緩めに取る
// - 最短間隔: 掬うジェスチャーには500msのクールダウンがあるため、2匹目以降は
//   1匹あたり最低でもその程度の時間がかかる。マージンを見て300msで判定する
//   （タイマーは最初の掬いで開始するため、1匹目は0msでもありうる）
// - timeMs上限: 1日を超えるプレイ時間は想定しない
const MAX_CATCH_COUNT = 100
const MIN_MS_PER_ADDITIONAL_CATCH = 300
const MAX_TIME_MS = 24 * 60 * 60 * 1000

function assertPlausibleEntry({ timeMs, catchCount }) {
  if (!Number.isInteger(catchCount) || catchCount > MAX_CATCH_COUNT) {
    throw new ValidationError(`catchCountは${MAX_CATCH_COUNT}以下の整数である必要があります`)
  }
  if (timeMs > MAX_TIME_MS) {
    throw new ValidationError('timeMsが大きすぎます')
  }
  if (catchCount > 1 && timeMs < (catchCount - 1) * MIN_MS_PER_ADDITIONAL_CATCH) {
    throw new ValidationError('timeMsに対してcatchCountが多すぎます')
  }
}

// repositoryのインターフェース（list/put/deleteById）にのみ依存し、AWS SDKを
// 直接importしない。単体テストではtest/helpers/inMemoryRankingRepository.jsに
// 差し替えて、実DynamoDBへ一切アクセスせずに検証する
export function createRankingService(repository) {
  return {
    async getRanking() {
      const entries = await repository.list()
      return sortAndTrim(entries).map(toPublicEntry)
    },

    async addRankingEntry(input) {
      // JSONとして妥当でも、null・配列・数値・文字列は記録の形をしていない。
      // そのまま分割代入するとTypeErrorになり、400ではなく500として返るため、
      // ここで入力検証エラーへ寄せる（issue #167）
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new ValidationError('リクエストボディはオブジェクトである必要があります')
      }
      const { timeMs, catchCount } = input
      assertNonNegativeNumber(timeMs, 'timeMs')
      assertNonNegativeNumber(catchCount, 'catchCount')
      assertPlausibleEntry({ timeMs, catchCount })

      const entry = {
        id: randomUUID(),
        timeMs,
        catchCount,
        recordedAt: new Date().toISOString(),
      }
      await repository.put(entry)

      // 投稿の処理では削除しない（issue #169）。並行投稿が互いの記録に影響しないように
      // するため。削除はcleanupRankingへ分離し、表示はここでの絞り込みで上位に限る
      return sortAndTrim(await repository.list()).map(toPublicEntry)
    },

    // 記録が無制限に増えないようにする削除。戻り値は削除した件数。
    // 削除するのは、list()で見えた記録のうち上位の外だけ。記録のtimeMsは不変で、
    // 後の投稿で順位が上がることは無いため、実行中に投稿があっても上位の記録は消えない
    async cleanupRanking() {
      const all = await repository.list()
      if (all.length <= CLEANUP_THRESHOLD) {
        return 0
      }
      const topIds = new Set(sortAndTrim(all).map((item) => item.id))
      const excess = all.filter((item) => !topIds.has(item.id))
      await Promise.all(excess.map((item) => repository.deleteById(item.id)))
      return excess.length
    },
  }
}
