import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useGoldfishSchool } from './useGoldfishSchool'

describe('useGoldfishSchool', () => {
  describe('ベストタイミングボーナス（issue #153）', () => {
    it('中心（金魚の位置ちょうど）で捕獲すると、金魚が1匹追加される', () => {
      const { result } = renderHook(() => useGoldfishSchool(4))
      const targetX = result.current.goldfish[0].xPercent
      const targetY = result.current.goldfish[0].yPercent
      const beforeCount = result.current.goldfish.length

      act(() => {
        result.current.catchNearestGoldfish({ xVw: targetX, yVh: targetY })
      })

      // 捕獲された金魚はアニメーション中のためまだ配列に残り、そこへ1匹追加されるので+1
      expect(result.current.goldfish).toHaveLength(beforeCount + 1)
    })

    it('ベストタイミング範囲外（中心から5離れた位置）で捕獲しても、金魚は追加されない', () => {
      const { result } = renderHook(() => useGoldfishSchool(4))
      const targetX = result.current.goldfish[0].xPercent + 5
      const targetY = result.current.goldfish[0].yPercent
      const beforeCount = result.current.goldfish.length

      act(() => {
        result.current.catchNearestGoldfish({ xVw: targetX, yVh: targetY })
      })

      expect(result.current.goldfish).toHaveLength(beforeCount)
    })
  })

  describe('フレーム間隔の上限', () => {
    afterEach(() => {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    })

    it('タブを切り替えて戻っても、金魚が一気に壁まで飛ばない', () => {
      let now = 1000
      vi.spyOn(performance, 'now').mockImplementation(() => now)
      let frameCallback: FrameRequestCallback | null = null
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        frameCallback = callback
        return 1
      })
      vi.stubGlobal('cancelAnimationFrame', () => {})

      const { result, unmount } = renderHook(() => useGoldfishSchool(4))
      // 通常の1フレーム（16ms）進める
      now += 16
      act(() => frameCallback?.(now))
      const before = result.current.goldfish[0]
      // バックグラウンドに60秒置いて戻った想定。dtをそのまま使うと
      // 速度3%/秒×60秒で壁（余白10%）まで飛んでしまう
      now += 60_000
      act(() => frameCallback?.(now))
      const after = result.current.goldfish[0]
      const moved = Math.hypot(after.xPercent - before.xPercent, after.yPercent - before.yPercent)
      // 上限0.1秒ぶん（速度3%/秒で最大0.3%）しか進まない
      expect(moved).toBeLessThan(1)
      unmount()
    })
  })
})
