import { randomUUID } from 'node:crypto'
import { ValidationError } from '../lib/errors.js'

// 保持する記録の上限件数。frontend/src/ranking/ranking.tsの既存ロジック（issue #89, #99）
// と同じ値・同じ並び替え規則（記録時間の降順）をサーバー側へ移した
const MAX_ENTRIES = 10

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

      // 上位MAX_ENTRIES件のみを保持し、それ以外は削除する（無制限にレコードが
      // 増え続けるのを防ぐ）。
      // 並行投稿でも上位の記録を誤って消さない（issue #169）: 削除対象は
      // このlist()で見えた記録だけに限られ、記録のtimeMsは不変で、記録は
      // 増える一方のため、ある時点で上位MAX_ENTRIES件の外だった記録が
      // 後から上位へ入ることはない。逆に、並行投稿で一時的に上限を超えて
      // 残ることはあるが、次の投稿のトリムで解消し、表示はgetRanking側の
      // sortAndTrimで常に上位MAX_ENTRIES件に限られる
      const all = await repository.list()
      const top = sortAndTrim(all)
      const topIds = new Set(top.map((item) => item.id))
      await Promise.all(all.filter((item) => !topIds.has(item.id)).map((item) => repository.deleteById(item.id)))

      return top.map(toPublicEntry)
    },
  }
}
