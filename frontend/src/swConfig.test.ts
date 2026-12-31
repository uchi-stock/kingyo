/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// public/sw-config.jsは、共有Service Worker（symlink先のsw.js）が
// importScriptsで読み込む設定。単一ページ構成（issue #101）と、
// ランキングAPIをキャッシュ対象に含めないこと（issue #110）を固定する
const configText = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sw-config.js'),
  'utf8',
)

describe('sw-config', () => {
  it('先読みはトップページのみで、APIホストはキャッシュ対象に含めない', () => {
    expect(configText).toMatch(/precacheUrls:\s*\[\s*'\/'\s*\]/)
    expect(configText).toMatch(/apiHostnames:\s*\[\s*\]/)
  })

  it('キャッシュ版数が空でない文字列である', () => {
    expect(configText).toMatch(/cacheVersion:\s*'v\d+'/)
  })
})
