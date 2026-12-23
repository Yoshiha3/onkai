import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { handleThemeProtocolRequest, THEME_CUSTOM_SCHEME } from '../../src/main/themeProtocol'
import { VISUALIZER_CUSTOM_SCHEME } from '../../src/main/visualizerProtocol'
import { buildThemeAssetUrl } from '@packs/themeProtocol'

describe('handleThemeProtocolRequest', () => {
  let tempDir = ''

  afterEach(() => {
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = ''
    }
  })

  it('serves validated PNG assets inside loaded theme pack directories', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'onkai-theme-proto-'))
    const packDir = join(tempDir, 'my-pack')
    mkdirSync(join(packDir, 'textures'), { recursive: true })
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    writeFileSync(join(packDir, 'textures', 'ui-button.png'), pngBytes)
    writeFileSync(join(packDir, 'secret.js'), 'console.log("no")')

    const deps = {
      getPackDirectory: (id: string) => (id === 'my-pack' ? packDir : undefined)
    }

    const okRes = handleThemeProtocolRequest(
      buildThemeAssetUrl('my-pack', 'textures/ui-button.png'),
      deps
    )
    expect(okRes.status).toBe(200)
    expect(okRes.headers['Content-Type']).toBe('image/png')
    expect(okRes.body).toBeInstanceOf(Uint8Array)

    // Rejects disallowed file extensions
    const jsRes = handleThemeProtocolRequest(buildThemeAssetUrl('my-pack', 'secret.js'), deps)
    expect(jsRes.status).toBe(403)

    // Rejects path traversal
    const traversalRes = handleThemeProtocolRequest(
      'onkai-theme://assets/packs/my-pack/..%2Fsecret.png',
      deps
    )
    expect(traversalRes.status).toBe(403)

    // Returns 404 for unknown pack
    const unknownRes = handleThemeProtocolRequest(
      buildThemeAssetUrl('missing-pack', 'textures/ui-button.png'),
      deps
    )
    expect(unknownRes.status).toBe(404)

    // Rejects wrong origin
    const badOriginRes = handleThemeProtocolRequest(
      'onkai-theme://evil/packs/my-pack/textures/ui-button.png',
      deps
    )
    expect(badOriginRes.status).toBe(403)
  })

  it('exports custom scheme definitions registered in a single privileged call', () => {
    expect(VISUALIZER_CUSTOM_SCHEME).toEqual({
      scheme: 'onkai-vis',
      privileges: {
        standard: true,
        secure: true,
        corsEnabled: true
      }
    })
    expect(THEME_CUSTOM_SCHEME).toEqual({
      scheme: 'onkai-theme',
      privileges: {
        standard: true,
        secure: true,
        corsEnabled: true,
        supportFetchAPI: true
      }
    })

    // Electron requires protocol.registerSchemesAsPrivileged to be called only once before app ready
    const indexSource = readFileSync(join(process.cwd(), 'src/main/index.ts'), 'utf-8')
    const matches = indexSource.match(/registerSchemesAsPrivileged\s*\(/g) ?? []
    expect(matches).toHaveLength(1)
    expect(indexSource).toContain(
      'protocol.registerSchemesAsPrivileged([VISUALIZER_CUSTOM_SCHEME, THEME_CUSTOM_SCHEME])'
    )
  })
})
