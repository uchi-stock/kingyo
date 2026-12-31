/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// index.htmlは検索結果・共有時の説明文と、PWA向けリンクの入口になる。
// 説明文が無いと共有時に内容が伝わらず、icon・manifestの参照先が
// ずれるとホーム画面追加が静かに壊れるため、メタ情報と実在を固定する
const frontendDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const indexHtml = readFileSync(join(frontendDir, 'index.html'), 'utf8')

describe('index.html', () => {
  it('日本語ページとしてタイトルと説明文を持つ', () => {
    expect(indexHtml).toContain('<html lang="ja">')
    expect(indexHtml).toContain('<title>金魚掬い</title>')
    const description = indexHtml.match(/<meta name="description" content="([^"]+)"/)?.[1]
    expect(description).toBeDefined()
    expect(description).toContain('金魚掬い')
  })

  it('セーフエリア対応のviewportを持つ', () => {
    expect(indexHtml).toMatch(/<meta name="viewport" content="[^"]*viewport-fit=cover[^"]*"/)
  })

  it('favicon・apple-touch-icon・manifestの参照先が実在する', () => {
    for (const href of ['/favicon.png', '/apple-touch-icon.png', '/manifest.webmanifest']) {
      expect(indexHtml).toContain(`href="${href}"`)
      expect(existsSync(join(frontendDir, 'public', href.slice(1)))).toBe(true)
    }
  })
})
