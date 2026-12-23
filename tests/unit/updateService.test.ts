import { createHash } from 'crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SHA256_SUMS_ASSET_NAME,
  UPDATE_LATEST_RELEASE_API_URL,
  UPDATE_RELEASES_PAGE_URL,
  type UpdateState
} from '@platform/updater'
import {
  UpdateService,
  type AutoUpdaterEventMap,
  type AutoUpdaterLike
} from '../../src/main/updaterService'

function createStreamResponse(
  chunks: Uint8Array[],
  status = 200,
  headers: Record<string, string> = {}
): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }
      controller.close()
    }
  })
  return new Response(stream, { status, headers })
}

function createFakeAutoUpdater() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const emit = <K extends keyof AutoUpdaterEventMap>(
    event: K,
    ...args: Parameters<AutoUpdaterEventMap[K]>
  ): void => {
    for (const fn of listeners.get(event) ?? []) {
      fn(...args)
    }
  }

  const updater: AutoUpdaterLike & {
    emit: typeof emit
    checkForUpdatesMock: ReturnType<typeof vi.fn>
    downloadUpdateMock: ReturnType<typeof vi.fn>
    quitAndInstallMock: ReturnType<typeof vi.fn>
  } = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    checkForUpdatesMock: vi.fn(async () => {}),
    downloadUpdateMock: vi.fn(async () => {}),
    quitAndInstallMock: vi.fn(),
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener as (...args: unknown[]) => void)
      return updater
    },
    off(event, listener) {
      listeners.get(event)?.delete(listener as (...args: unknown[]) => void)
      return updater
    },
    checkForUpdates() {
      return updater.checkForUpdatesMock()
    },
    downloadUpdate() {
      return updater.downloadUpdateMock()
    },
    quitAndInstall(isSilent, isForceRunAfter) {
      updater.quitAndInstallMock(isSilent, isForceRunAfter)
    },
    emit
  }

  return updater
}

describe('UpdateService', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('skips update checks for unpackaged development builds', async () => {
    const fetchMock = vi.fn()
    const shell = {
      openPath: vi.fn(async () => ''),
      showItemInFolder: vi.fn(),
      openExternal: vi.fn(async () => {})
    }
    const service = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: false, platform: 'darwin', arch: 'arm64' },
      shell,
      getDownloadDir: () => tmpdir(),
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const state = await service.checkForUpdates()
    expect(state.mode).toBe('unsupported')
    expect(state.status).toBe('idle')
    expect(fetchMock).not.toHaveBeenCalled()

    await service.openReleasePage()
    expect(shell.openExternal).toHaveBeenCalledWith(UPDATE_RELEASES_PAGE_URL)
  })

  it('completes assisted macOS flow: check -> redirect download -> SHA-256 verify -> open DMG', async () => {
    const downloadDir = mkdtempSync(join(tmpdir(), 'onkai-updater-mac-'))
    tempDirs.push(downloadDir)

    const dmgPayload = new Uint8Array(Buffer.from('fake-dmg-binary-content-v0.3.0'))
    const dmgSha256 = createHash('sha256').update(dmgPayload).digest('hex')
    const dmgUrl =
      'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-mac-arm64.dmg'
    const cdnUrl = 'https://objects.githubusercontent.com/github-production-release-asset/42'
    const sumsUrl = `https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/${SHA256_SUMS_ASSET_NAME}`

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === UPDATE_LATEST_RELEASE_API_URL) {
        return new Response(
          JSON.stringify({
            tag_name: 'v0.3.0',
            html_url: 'https://github.com/Yoshiha3/onkai/releases/tag/v0.3.0',
            body: 'Release notes for 0.3.0',
            assets: [
              {
                name: 'Onkai-0.3.0-mac-arm64.dmg',
                browser_download_url: dmgUrl,
                size: dmgPayload.byteLength
              },
              {
                name: SHA256_SUMS_ASSET_NAME,
                browser_download_url: sumsUrl,
                size: 120
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === dmgUrl) {
        return new Response(null, { status: 302, headers: { location: cdnUrl } })
      }
      if (url === cdnUrl) {
        return createStreamResponse([dmgPayload.subarray(0, 10), dmgPayload.subarray(10)], 200, {
          'content-length': String(dmgPayload.byteLength)
        })
      }
      if (url === sumsUrl) {
        return new Response(`${dmgSha256}  Onkai-0.3.0-mac-arm64.dmg\n`, { status: 200 })
      }
      throw new Error(`Unexpected URL: ${url}`)
    })

    const shell = {
      openPath: vi.fn(async () => ''),
      showItemInFolder: vi.fn(),
      openExternal: vi.fn(async () => {})
    }
    const observedStatuses: UpdateState['status'][] = []
    let clock = 1000
    const service = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'darwin', arch: 'arm64' },
      shell,
      getDownloadDir: () => downloadDir,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => {
        clock += 200
        return clock
      }
    })
    service.subscribe((s) => observedStatuses.push(s.status))

    const checked = await service.checkForUpdates()
    expect(checked.status).toBe('available')
    expect(checked.latestVersion).toBe('0.3.0')
    expect(checked.assetName).toBe('Onkai-0.3.0-mac-arm64.dmg')

    const downloaded = await service.downloadUpdate()
    expect(downloaded.status).toBe('downloaded')
    expect(downloaded.progress?.percent).toBe(100)
    expect(downloaded.downloadedFilePath).toBe(join(downloadDir, 'Onkai-0.3.0-mac-arm64.dmg'))
    expect(readFileSync(downloaded.downloadedFilePath!)).toEqual(Buffer.from(dmgPayload))

    await service.applyUpdate()
    expect(shell.openPath).toHaveBeenCalledWith(join(downloadDir, 'Onkai-0.3.0-mac-arm64.dmg'))

    await service.openReleasePage()
    expect(shell.openExternal).toHaveBeenCalledWith(
      'https://github.com/Yoshiha3/onkai/releases/tag/v0.3.0'
    )
    expect(observedStatuses).toContain('checking')
    expect(observedStatuses).toContain('available')
    expect(observedStatuses).toContain('downloading')
    expect(observedStatuses).toContain('downloaded')
  })

  it('rejects untrusted redirect targets and cleans up partial files on SHA-256 mismatch', async () => {
    const downloadDir = mkdtempSync(join(tmpdir(), 'onkai-updater-sec-'))
    tempDirs.push(downloadDir)

    const dmgUrl =
      'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-mac-arm64.dmg'
    const sumsUrl = `https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/${SHA256_SUMS_ASSET_NAME}`

    // Case 1: Untrusted redirect host must be blocked
    const evilRedirectFetch = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === UPDATE_LATEST_RELEASE_API_URL) {
        return new Response(
          JSON.stringify({
            tag_name: 'v0.3.0',
            html_url: 'https://evil.example.com/phishing',
            assets: [{ name: 'Onkai-0.3.0-mac-arm64.dmg', browser_download_url: dmgUrl }]
          }),
          { status: 200 }
        )
      }
      return new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example.com/malware.dmg' }
      })
    })

    const shell = {
      openPath: vi.fn(async () => ''),
      showItemInFolder: vi.fn(),
      openExternal: vi.fn(async () => {})
    }
    const service1 = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'darwin', arch: 'arm64' },
      shell,
      getDownloadDir: () => downloadDir,
      fetchImpl: evilRedirectFetch as unknown as typeof fetch
    })

    const checked = await service1.checkForUpdates()
    // Spoofed html_url must fall back to the trusted releases root
    expect(checked.releaseUrl).toBe(UPDATE_RELEASES_PAGE_URL)

    const failedRedirect = await service1.downloadUpdate()
    expect(failedRedirect.status).toBe('error')
    expect(failedRedirect.errorMessage).toContain('許可されていないアップデート URL')
    expect(readdirSync(downloadDir)).toEqual([])

    // Case 2: SHA-256 mismatch must fail and delete the partial file
    const badHashFetch = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === UPDATE_LATEST_RELEASE_API_URL) {
        return new Response(
          JSON.stringify({
            tag_name: 'v0.3.0',
            html_url: 'https://github.com/Yoshiha3/onkai/releases/tag/v0.3.0',
            assets: [
              { name: 'Onkai-0.3.0-mac-arm64.dmg', browser_download_url: dmgUrl },
              { name: SHA256_SUMS_ASSET_NAME, browser_download_url: sumsUrl }
            ]
          }),
          { status: 200 }
        )
      }
      if (url === dmgUrl) {
        return createStreamResponse([new Uint8Array(Buffer.from('tampered-bytes'))], 200)
      }
      return new Response(`${'0'.repeat(64)}  Onkai-0.3.0-mac-arm64.dmg\n`, { status: 200 })
    })

    const service2 = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'darwin', arch: 'arm64' },
      shell,
      getDownloadDir: () => downloadDir,
      fetchImpl: badHashFetch as unknown as typeof fetch
    })

    await service2.checkForUpdates()
    const hashFailed = await service2.downloadUpdate()
    expect(hashFailed.status).toBe('error')
    expect(hashFailed.errorMessage).toContain('SHA-256')
    expect(readdirSync(downloadDir)).toEqual([])
    expect(existsSync(join(downloadDir, 'Onkai-0.3.0-mac-arm64.dmg'))).toBe(false)

    // Case 3: Missing entry in SHA256SUMS.txt must also fail verification and delete temp file
    const missingEntryFetch = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === UPDATE_LATEST_RELEASE_API_URL) {
        return new Response(
          JSON.stringify({
            tag_name: 'v0.3.0',
            html_url: 'https://github.com/Yoshiha3/onkai/releases/tag/v0.3.0',
            assets: [
              { name: 'Onkai-0.3.0-mac-arm64.dmg', browser_download_url: dmgUrl },
              { name: SHA256_SUMS_ASSET_NAME, browser_download_url: sumsUrl }
            ]
          }),
          { status: 200 }
        )
      }
      if (url === dmgUrl) {
        return createStreamResponse([new Uint8Array(Buffer.from('unverified-bytes'))], 200)
      }
      return new Response(`${'a'.repeat(64)}  Onkai-0.3.0-linux-x64.AppImage\n`, { status: 200 })
    })

    const service3 = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'darwin', arch: 'arm64' },
      shell,
      getDownloadDir: () => downloadDir,
      fetchImpl: missingEntryFetch as unknown as typeof fetch
    })

    await service3.checkForUpdates()
    const missingEntryResult = await service3.downloadUpdate()
    expect(missingEntryResult.status).toBe('error')
    expect(missingEntryResult.errorMessage).toContain('SHA-256')
    expect(readdirSync(downloadDir)).toEqual([])
    expect(existsSync(join(downloadDir, 'Onkai-0.3.0-mac-arm64.dmg'))).toBe(false)
  })

  it('reveals downloaded portable executable in folder on Windows portable builds', async () => {
    const downloadDir = mkdtempSync(join(tmpdir(), 'onkai-updater-winp-'))
    tempDirs.push(downloadDir)

    const exeUrl =
      'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-win-x64-portable.exe'
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === UPDATE_LATEST_RELEASE_API_URL) {
        return new Response(
          JSON.stringify({
            tag_name: 'v0.3.0',
            html_url: 'https://github.com/Yoshiha3/onkai/releases/tag/v0.3.0',
            assets: [{ name: 'Onkai-0.3.0-win-x64-portable.exe', browser_download_url: exeUrl }]
          }),
          { status: 200 }
        )
      }
      return createStreamResponse([new Uint8Array(Buffer.from('portable-exe'))], 200)
    })

    const shell = {
      openPath: vi.fn(async () => ''),
      showItemInFolder: vi.fn(),
      openExternal: vi.fn(async () => {})
    }
    const service = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'win32', arch: 'x64', isPortableWindows: true },
      shell,
      getDownloadDir: () => downloadDir,
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    await service.checkForUpdates()
    const downloaded = await service.downloadUpdate()
    expect(downloaded.status).toBe('downloaded')

    await service.applyUpdate()
    expect(shell.showItemInFolder).toHaveBeenCalledWith(
      join(downloadDir, 'Onkai-0.3.0-win-x64-portable.exe')
    )
    expect(shell.openPath).not.toHaveBeenCalled()
  })

  it('suppresses errors during silent startup checks', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('Network offline')
    })
    const service = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'darwin', arch: 'arm64' },
      shell: {
        openPath: vi.fn(async () => ''),
        showItemInFolder: vi.fn(),
        openExternal: vi.fn(async () => {})
      },
      getDownloadDir: () => tmpdir(),
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const silentResult = await service.checkForUpdates({ silent: true })
    expect(silentResult.status).toBe('idle')
    expect(silentResult.errorMessage).toBeUndefined()

    const manualResult = await service.checkForUpdates({ silent: false })
    expect(manualResult.status).toBe('error')
    expect(manualResult.errorMessage).toContain('Network offline')
  })

  it('drives electron-updater lifecycle and quitAndInstall in auto mode', async () => {
    const fakeUpdater = createFakeAutoUpdater()
    fakeUpdater.checkForUpdatesMock.mockImplementation(async () => {
      fakeUpdater.emit('update-available', { version: '0.3.0', releaseNotes: 'Bug fixes' })
    })
    fakeUpdater.downloadUpdateMock.mockImplementation(async () => {
      fakeUpdater.emit('download-progress', { percent: 50.4, transferred: 500, total: 1000 })
      fakeUpdater.emit('update-downloaded', { version: '0.3.0' })
    })

    const service = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'win32', arch: 'x64', isPortableWindows: false },
      shell: {
        openPath: vi.fn(async () => ''),
        showItemInFolder: vi.fn(),
        openExternal: vi.fn(async () => {})
      },
      getDownloadDir: () => tmpdir(),
      loadAutoUpdater: async () => fakeUpdater
    })

    const checked = await service.checkForUpdates()
    expect(fakeUpdater.autoDownload).toBe(false)
    expect(fakeUpdater.autoInstallOnAppQuit).toBe(false)
    expect(checked.status).toBe('available')
    expect(checked.latestVersion).toBe('0.3.0')

    const downloaded = await service.downloadUpdate()
    expect(downloaded.status).toBe('downloaded')
    expect(downloaded.progress?.percent).toBe(100)

    await service.applyUpdate()
    expect(fakeUpdater.quitAndInstallMock).toHaveBeenCalledWith(false, true)
  })

  it('cancels an in-flight assisted download and removes temporary part files', async () => {
    const downloadDir = mkdtempSync(join(tmpdir(), 'onkai-updater-cancel-'))
    tempDirs.push(downloadDir)

    const dmgUrl =
      'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-mac-arm64.dmg'

    let signalRef: AbortSignal | undefined
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === UPDATE_LATEST_RELEASE_API_URL) {
        return new Response(
          JSON.stringify({
            tag_name: 'v0.3.0',
            html_url: 'https://github.com/Yoshiha3/onkai/releases/tag/v0.3.0',
            assets: [{ name: 'Onkai-0.3.0-mac-arm64.dmg', browser_download_url: dmgUrl, size: 100 }]
          }),
          { status: 200 }
        )
      }
      signalRef = init?.signal ?? undefined
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]))
          signalRef?.addEventListener('abort', () => {
            controller.error(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
          })
        }
      })
      return new Response(stream, { status: 200, headers: { 'content-length': '100' } })
    })

    const service = new UpdateService({
      currentVersion: '0.2.0',
      env: { isPackaged: true, platform: 'darwin', arch: 'arm64' },
      shell: {
        openPath: vi.fn(async () => ''),
        showItemInFolder: vi.fn(),
        openExternal: vi.fn(async () => {})
      },
      getDownloadDir: () => downloadDir,
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    await service.checkForUpdates()
    const downloadPromise = service.downloadUpdate()
    // Wait until download has started and registered abort listener
    await vi.waitFor(() => expect(signalRef).toBeDefined())

    await service.cancelUpdateDownload()
    const result = await downloadPromise

    expect(result.status).toBe('available')
    expect(result.progress).toBeUndefined()
    expect(readdirSync(downloadDir)).toEqual([])
  })
})
