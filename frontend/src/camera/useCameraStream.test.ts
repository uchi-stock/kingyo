import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCameraStream } from './useCameraStream'

// 背面カメラ取得の許可状態。非対応・拒否時にstreamをnullのまま返し、
// 呼び出し側がフォールバック表示へ切り替えられることが前提のため固定する
function stubMediaDevices(value: unknown) {
  Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true })
}

describe('useCameraStream', () => {
  afterEach(() => {
    stubMediaDevices(undefined)
    vi.restoreAllMocks()
  })

  it('カメラAPIが無い環境ではunsupportedで、許可を求めても変わらない', async () => {
    stubMediaDevices(undefined)
    const { result } = renderHook(() => useCameraStream())
    expect(result.current.permission).toBe('unsupported')
    expect(result.current.stream).toBeNull()
    await act(async () => {
      await result.current.requestPermission()
    })
    expect(result.current.permission).toBe('unsupported')
  })

  it('許可されると背面カメラの映像を取得し、unmountでトラックを止める', async () => {
    const stop = vi.fn()
    const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream
    const getUserMedia = vi.fn().mockResolvedValue(stream)
    stubMediaDevices({ getUserMedia })
    const { result, unmount } = renderHook(() => useCameraStream())
    expect(result.current.permission).toBe('unknown')
    await act(async () => {
      await result.current.requestPermission()
    })
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'environment' }, audio: false })
    expect(result.current.permission).toBe('granted')
    expect(result.current.stream).toBe(stream)
    unmount()
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('拒否されるとdeniedになり、streamはnullのままになる', async () => {
    stubMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new Error('NotAllowedError')) })
    const { result } = renderHook(() => useCameraStream())
    await act(async () => {
      await result.current.requestPermission()
    })
    expect(result.current.permission).toBe('denied')
    expect(result.current.stream).toBeNull()
  })
})
