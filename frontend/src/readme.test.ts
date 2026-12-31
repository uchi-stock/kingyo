/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// frontend/README.mdの手順が実態とずれないよう、書かれたスクリプトと
// ディレクトリが実在することを固定する
const frontendDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const readme = readFileSync(join(frontendDir, 'README.md'), 'utf8')
const pkg = JSON.parse(readFileSync(join(frontendDir, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
}

describe('frontend/README.md', () => {
  it('案内するnpmスクリプトがすべてpackage.jsonに実在する', () => {
    const documented = [...readme.matchAll(/npm run (\w+)/g)].map((m) => m[1])
    expect(documented.length).toBeGreaterThan(0)
    for (const name of new Set(documented)) {
      expect(pkg.scripts, `npm run ${name}`).toHaveProperty(name)
    }
    expect(readme).toContain('npm test')
    expect(pkg.scripts).toHaveProperty('test')
  })

  it('ディレクトリ構成に挙げたパスがすべて実在する', () => {
    const paths = [...readme.matchAll(/`((?:src|public)\/[^`]*\/)`/g)].map((m) => m[1])
    expect(paths.length).toBeGreaterThan(0)
    for (const path of paths) {
      expect(existsSync(join(frontendDir, path)), path).toBe(true)
    }
  })

  it('workspaces構成とバックエンドAPI前提を明記する', () => {
    expect(readme).toContain('npm workspaces')
    expect(readme).toContain('npm run dev --workspace frontend')
    expect(readme).toContain('バックエンドAPI')
  })
})
