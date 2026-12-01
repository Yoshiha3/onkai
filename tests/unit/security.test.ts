import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { pathToFileURL } from 'url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertTrustedIpcEvent,
  createGuardedIpcMain,
  isAllowedRendererUrl,
  isAllowedSubframeUrl,
  PRODUCTION_CSP
} from '../../src/main/security'
import {
  handleVisualizerProtocolRequest,
  VISUALIZER_SANDBOX_CSP
} from '../../src/main/visualizerProtocol'

describe('Electron Security Helpers', () => {
  const rendererPath = resolve('/app/out/renderer/index.html')
  const rendererFileUrl = pathToFileURL(rendererPath).href

  it('allows only the packaged renderer HTML file in production mode', () => {
    expect(isAllowedRendererUrl(rendererFileUrl, rendererPath)).toBe(true)
    expect(isAllowedRendererUrl(`${rendererFileUrl}?view=edit#top`, rendererPath)).toBe(true)

    expect(
      isAllowedRendererUrl(pathToFileURL(resolve('/app/out/other.html')).href, rendererPath)
    ).toBe(false)
    expect(isAllowedRendererUrl('https://example.com/', rendererPath)).toBe(false)
    expect(isAllowedRendererUrl('javascript:alert(1)', rendererPath)).toBe(false)
    expect(isAllowedRendererUrl('', rendererPath)).toBe(false)
  })

  it('allows only matching dev server origin in dev mode', () => {
    const devUrl = 'http://localhost:5173'
    expect(isAllowedRendererUrl('http://localhost:5173/', rendererPath, devUrl)).toBe(true)
    expect(isAllowedRendererUrl('http://localhost:5173/index.html?x=1', rendererPath, devUrl)).toBe(
      true
    )

    expect(isAllowedRendererUrl('http://localhost:5174/', rendererPath, devUrl)).toBe(false)
    expect(isAllowedRendererUrl('https://evil.example/', rendererPath, devUrl)).toBe(false)
    expect(isAllowedRendererUrl(rendererFileUrl, rendererPath, devUrl)).toBe(false)
  })

  it('guards IPC handlers against untrusted sender frames', () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
    const rawIpcMain = {
      handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => {
        handlers.set(channel, listener)
      }
    }

    const guarded = createGuardedIpcMain(rawIpcMain, (event) =>
      assertTrustedIpcEvent(event, rendererPath)
    )
    const spy = vi.fn((_event: unknown, value: unknown) => `ok:${String(value)}`)
    guarded.handle('test:channel', spy)

    const registered = handlers.get('test:channel')!
    expect(registered({ senderFrame: { url: rendererFileUrl } }, 42)).toBe('ok:42')
    expect(spy).toHaveBeenCalledTimes(1)

    expect(() => registered({ senderFrame: { url: 'https://evil.example' } }, 42)).toThrow(
      /Untrusted IPC sender/
    )
    expect(() => registered({ senderFrame: null }, 42)).toThrow(/Untrusted IPC sender/)
    expect(() => registered(null, 42)).toThrow(/Untrusted IPC sender/)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('defines a strict production CSP blocking external connections and scripts', () => {
    expect(PRODUCTION_CSP).toContain("default-src 'self'")
    expect(PRODUCTION_CSP).toContain("script-src 'self'")
    expect(PRODUCTION_CSP).toContain('frame-src onkai-vis:')
    expect(PRODUCTION_CSP).toContain("connect-src 'none'")
    expect(PRODUCTION_CSP).toContain("object-src 'none'")
  })

  it('allows only the isolated visualizer sandbox host URL for subframes', () => {
    expect(isAllowedSubframeUrl('onkai-vis://sandbox/host.html')).toBe(true)
    expect(isAllowedSubframeUrl('onkai-vis://sandbox/host.html?v=1')).toBe(true)
    expect(isAllowedSubframeUrl('onkai-vis://sandbox/packs/minimal-flow/index.js')).toBe(false)
    expect(isAllowedSubframeUrl('https://example.com/')).toBe(false)
    expect(isAllowedSubframeUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedSubframeUrl('')).toBe(false)
  })
})

describe('Visualizer Sandbox Protocol Handler', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('serves sandbox host and validated pack assets with strict CSP while blocking escapes', () => {
    const root = mkdtempSync(join(tmpdir(), 'onkai-visproto-'))
    tempDirs.push(root)

    const hostJs = join(root, 'host.js')
    const packDir = join(root, 'my-vis')
    const libDir = join(packDir, 'lib')
    const outsideDir = join(root, 'outside')
    mkdirSync(libDir, { recursive: true })
    mkdirSync(outsideDir, { recursive: true })

    writeFileSync(hostJs, 'console.log("host")', 'utf-8')
    writeFileSync(join(packDir, 'index.js'), 'import "./lib/three.mjs"; export default () => {}')
    writeFileSync(join(libDir, 'three.mjs'), 'export const VERSION = 1')
    writeFileSync(join(packDir, 'secret.html'), '<h1>nope</h1>')
    writeFileSync(join(outsideDir, 'leak.js'), 'export const secret = 1')
    symlinkSync(join(outsideDir, 'leak.js'), join(packDir, 'escape.js'))

    const deps = {
      hostScriptPath: hostJs,
      getPackDirectory: (id: string) => (id === 'my-vis' ? packDir : undefined)
    }

    const hostHtml = handleVisualizerProtocolRequest('onkai-vis://sandbox/host.html', deps)
    expect(hostHtml.status).toBe(200)
    expect(hostHtml.headers['Content-Security-Policy']).toBe(VISUALIZER_SANDBOX_CSP)
    expect(String(hostHtml.body)).toContain('color-scheme: light dark')
    expect(VISUALIZER_SANDBOX_CSP).toContain('connect-src onkai-vis://sandbox')
    expect(VISUALIZER_SANDBOX_CSP).toContain('script-src onkai-vis://sandbox')

    const hostScript = handleVisualizerProtocolRequest('onkai-vis://sandbox/host.js', deps)
    expect(hostScript.status).toBe(200)
    expect(hostScript.headers['Content-Type']).toContain('text/javascript')

    // Valid pack entry and nested ES module import
    const entry = handleVisualizerProtocolRequest(
      'onkai-vis://sandbox/packs/my-vis/index.js?v=1',
      deps
    )
    expect(entry.status).toBe(200)
    expect(entry.headers['Content-Type']).toContain('text/javascript')

    const nested = handleVisualizerProtocolRequest(
      'onkai-vis://sandbox/packs/my-vis/lib/three.mjs',
      deps
    )
    expect(nested.status).toBe(200)

    // Security rejections: wrong host, traversal, encoded traversal, backslash, symlink, disallowed ext, unknown pack
    expect(handleVisualizerProtocolRequest('onkai-vis://evil/host.html', deps).status).toBe(403)
    expect(
      handleVisualizerProtocolRequest('onkai-vis://sandbox/packs/my-vis/../outside/leak.js', deps)
        .status
    ).toBe(404)
    expect(
      handleVisualizerProtocolRequest(
        'onkai-vis://sandbox/packs/my-vis/%2e%2e/outside/leak.js',
        deps
      ).status
    ).toBe(404)
    expect(
      handleVisualizerProtocolRequest(
        'onkai-vis://sandbox/packs/my-vis/..%5coutside%5cleak.js',
        deps
      ).status
    ).toBe(403)
    expect(
      handleVisualizerProtocolRequest('onkai-vis://sandbox/packs/my-vis/escape.js', deps).status
    ).toBe(403)
    expect(
      handleVisualizerProtocolRequest('onkai-vis://sandbox/packs/my-vis/secret.html', deps).status
    ).toBe(403)
    expect(
      handleVisualizerProtocolRequest('onkai-vis://sandbox/packs/unknown/index.js', deps).status
    ).toBe(404)
  })
})
