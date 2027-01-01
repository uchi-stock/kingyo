import { act } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// issue #166: 未捕捉例外で画面が真っ白のまま復帰不能になることへの対策。
// 実際のエントリポイント（main.tsx）を読み込み、AppがError Boundaryで包まれていることを確認する
const appMock = vi.hoisted(() => ({ shouldThrow: false }))

vi.mock('./App.tsx', () => ({
  default: function MockApp() {
    if (appMock.shouldThrow) throw new Error('テスト用の例外')
    return <p>通常の画面</p>
  },
}))

const originalLocation = window.location

async function renderEntryPoint() {
  await act(async () => {
    await import('./main.tsx')
  })
}

describe('main', () => {
  beforeEach(() => {
    // main.tsxは読み込み時に描画するため、テストごとにモジュールを読み直す
    vi.resetModules()
    appMock.shouldThrow = false
    document.body.innerHTML = '<div id="root"></div>'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, 'location', { value: originalLocation, configurable: true })
    document.body.innerHTML = ''
  })

  it('例外が無ければ、アプリをそのまま表示する', async () => {
    await renderEntryPoint()

    expect(screen.getByText('通常の画面')).toBeInTheDocument()
    expect(screen.queryByText('エラーが発生しました')).not.toBeInTheDocument()
  })

  it('描画中に例外が起きたら、真っ白にせずフォールバック画面を表示する', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    appMock.shouldThrow = true

    await renderEntryPoint()

    expect(screen.getByText('エラーが発生しました')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '再読み込み' })).toBeInTheDocument()
    expect(consoleError).toHaveBeenCalledWith(
      'ErrorBoundaryが例外を捕捉しました:',
      expect.objectContaining({ message: 'テスト用の例外' }),
      expect.anything(),
    )
  })

  it('フォールバック画面の再読み込みボタンで、ページを読み込み直す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    Object.defineProperty(window, 'location', { value: { ...originalLocation, reload }, configurable: true })
    appMock.shouldThrow = true
    await renderEntryPoint()

    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }))

    expect(reload).toHaveBeenCalledTimes(1)
  })
})
