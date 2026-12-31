/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// public/manifest.webmanifestはPWAの表示名・アイコン・テーマ色を決める
// （issue #97）。index.htmlのtheme-colorと食い違うと、起動画面と
// ブラウザの色がずれるため、両者の一致とアイコンの実在を固定する
const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const manifest = JSON.parse(readFileSync(join(publicDir, 'manifest.webmanifest'), 'utf8')) as {
  name: string
  short_name: string
  start_url: string
  display: string
  theme_color: string
  background_color: string
  icons: { src: string; sizes: string; type: string; purpose?: string }[]
}
const indexHtml = readFileSync(join(publicDir, '..', 'index.html'), 'utf8')

describe('manifest.webmanifest', () => {
  it('表示名・起動URL・表示モードが単一ページ構成に合っている', () => {
    expect(manifest.name).toBe('金魚掬い')
    expect(manifest.short_name).toBe(manifest.name)
    expect(manifest.start_url).toBe('/')
    expect(manifest.display).toBe('standalone')
  })

  it('テーマ色がindex.htmlのtheme-colorと一致する', () => {
    const themeColor = indexHtml.match(/<meta name="theme-color" content="([^"]+)"/)?.[1]
    expect(themeColor).toBeDefined()
    expect(manifest.theme_color).toBe(themeColor)
    expect(manifest.background_color).toBe(themeColor)
  })

  it('192pxと512pxのアイコンが通常用とmaskable用の両方あり、実ファイルが存在する', () => {
    for (const sizes of ['192x192', '512x512']) {
      const icons = manifest.icons.filter((icon) => icon.sizes === sizes)
      expect(icons.some((icon) => icon.purpose === undefined)).toBe(true)
      expect(icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
    }
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png')
      expect(existsSync(join(publicDir, icon.src.replace(/^\//, '')))).toBe(true)
    }
  })
})
