import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePoiMotion } from './usePoiMotion'

// ポイ操作フックの許可状態とフォールバック操作。センサー値の物理計算は
// poiMotion.test.ts・scoopGesture.test.tsで検証済みのため、ここでは
// 許可の判定・ポインタ位置の丸め・破れた後の凍結（issue #79）だけを見る
const originalDeviceMotionEvent = window.DeviceMotionEvent
const originalDeviceOrientationEvent = window.DeviceOrientationEvent

function stubMotionEvent(requestPermission?: () => Promise<'granted' | 'denied'>) {
  class FakeDeviceMotionEvent extends Event {
    static readonly requestPermission = requestPermission
  }
  window.DeviceMotionEvent = FakeDeviceMotionEvent as unknown as typeof DeviceMotionEvent
}

afterEach(() => {
  window.DeviceMotionEvent = originalDeviceMotionEvent
  window.DeviceOrientationEvent = originalDeviceOrientationEvent
  vi.restoreAllMocks()
})

describe('usePoiMotion', () => {
  it('モーションAPIが無い環境ではunsupportedで、ポインタ操作は使える', () => {
    // @ts-expect-error 非対応環境の再現のため削除する
    delete window.DeviceMotionEvent
    const { result } = renderHook(() => usePoiMotion())
    expect(result.current.permission).toBe('unsupported')
    expect(result.current.pose).toEqual({ xPercent: 50, yPercent: 50, angleDeg: 0 })

    act(() => result.current.setPositionFromPointer(150, -10))
    expect(result.current.pose.xPercent).toBe(100)
    expect(result.current.pose.yPercent).toBe(0)
  })

  it('許可APIが無い環境では最初からgrantedになる', () => {
    stubMotionEvent(undefined)
    const { result } = renderHook(() => usePoiMotion())
    expect(result.current.permission).toBe('granted')
  })

  it('許可APIがある環境ではunknownから始まり、許可されるとgrantedになる', async () => {
    stubMotionEvent(vi.fn().mockResolvedValue('granted'))
    const { result } = renderHook(() => usePoiMotion())
    expect(result.current.permission).toBe('unknown')

    await act(async () => {
      await result.current.requestPermission()
    })
    expect(result.current.permission).toBe('granted')
    expect(result.current.debug.lastPermissionResult).toBe('granted')
  })

  it('許可が拒否・例外のときはdeniedになり、結果がデバッグ情報に残る', async () => {
    stubMotionEvent(vi.fn().mockResolvedValue('denied'))
    const denied = renderHook(() => usePoiMotion())
    await act(async () => {
      await denied.result.current.requestPermission()
    })
    expect(denied.result.current.permission).toBe('denied')
    expect(denied.result.current.debug.lastPermissionResult).toBe('denied')
    denied.unmount()

    stubMotionEvent(vi.fn().mockRejectedValue(new Error('user gesture required')))
    const failed = renderHook(() => usePoiMotion())
    await act(async () => {
      await failed.result.current.requestPermission()
    })
    expect(failed.result.current.permission).toBe('denied')
    expect(failed.result.current.debug.lastPermissionResult).toContain('user gesture required')
  })

  it('ポイが破れた後はポインタ操作を受け付けず、位置が凍結される（issue #79）', () => {
    stubMotionEvent(undefined)
    const { result, rerender } = renderHook(({ isTorn }) => usePoiMotion(isTorn), {
      initialProps: { isTorn: false },
    })
    act(() => result.current.setPositionFromPointer(20, 80))
    expect(result.current.pose).toMatchObject({ xPercent: 20, yPercent: 80 })

    rerender({ isTorn: true })
    act(() => result.current.setPositionFromPointer(90, 10))
    expect(result.current.pose).toMatchObject({ xPercent: 20, yPercent: 80 })
  })
})
