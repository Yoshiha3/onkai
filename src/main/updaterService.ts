import { createHash } from 'crypto'
import { once } from 'events'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'fs'
import { join, resolve } from 'path'
import {
  createInitialUpdateState,
  findSha256SumsAsset,
  isAllowedReleasePageUrl,
  isAllowedUpdateUrl,
  isNewerVersion,
  isSafeAssetFileName,
  normalizeVersion,
  parseSha256Sums,
  selectReleaseAsset,
  UPDATE_LATEST_RELEASE_API_URL,
  UPDATE_RELEASES_PAGE_URL,
  type CheckForUpdatesOptions,
  type GitHubReleaseDto,
  type SelectedReleaseAsset,
  type UpdateEnvironment,
  type UpdateProgress,
  type UpdateState
} from '@platform/updater'
import { isPathInsideDirectory } from './pathSecurity'

const MAX_REDIRECTS = 5
const API_TIMEOUT_MS = 15_000
const PROGRESS_THROTTLE_MS = 100
const MAX_RELEASE_NOTES_LENGTH = 2000

export interface AutoUpdaterEventMap {
  'update-available': (info: { version: string; releaseNotes?: string | null }) => void
  'update-not-available': () => void
  'download-progress': (progress: { percent: number; transferred: number; total: number }) => void
  'update-downloaded': (info: { version: string }) => void
  error: (err: Error) => void
}

export interface AutoUpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  on<K extends keyof AutoUpdaterEventMap>(event: K, listener: AutoUpdaterEventMap[K]): unknown
  off<K extends keyof AutoUpdaterEventMap>(event: K, listener: AutoUpdaterEventMap[K]): unknown
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
}

export interface UpdaterShellLike {
  openPath(path: string): Promise<string>
  showItemInFolder(fullPath: string): void
  openExternal(url: string): Promise<void>
}

export type { CheckForUpdatesOptions }

export interface UpdateServiceDeps {
  currentVersion: string
  env: UpdateEnvironment
  shell: UpdaterShellLike
  getDownloadDir: () => string
  fetchImpl?: typeof fetch
  loadAutoUpdater?: () => Promise<AutoUpdaterLike>
  now?: () => number
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message
  }
  return 'アップデート処理中に予期しないエラーが発生しました'
}

function truncateReleaseNotes(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  return trimmed.length > MAX_RELEASE_NOTES_LENGTH
    ? `${trimmed.slice(0, MAX_RELEASE_NOTES_LENGTH)}…`
    : trimmed
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  )
}

async function defaultLoadAutoUpdater(): Promise<AutoUpdaterLike> {
  // Dynamically imported only in `auto` mode so unpackaged dev builds and macOS
  // assisted builds avoid unnecessary electron-updater initialization side effects.
  const mod = (await import('electron-updater')) as unknown as {
    autoUpdater?: AutoUpdaterLike
    default?: { autoUpdater?: AutoUpdaterLike }
  }
  const updater = mod.autoUpdater ?? mod.default?.autoUpdater
  if (!updater) {
    throw new Error('electron-updater の初期化に失敗しました')
  }
  return updater
}

export class UpdateService {
  private readonly deps: UpdateServiceDeps
  private readonly fetchImpl: typeof fetch
  private readonly loadAutoUpdater: () => Promise<AutoUpdaterLike>
  private readonly now: () => number
  private readonly listeners = new Set<(state: UpdateState) => void>()

  private state: UpdateState
  private pendingAsset: SelectedReleaseAsset | null = null
  private pendingSha256Asset: SelectedReleaseAsset | null = null
  private downloadAbortController: AbortController | null = null
  private autoUpdater: AutoUpdaterLike | null = null
  private autoUpdaterWired = false
  private silentCheckInFlight = false

  constructor(deps: UpdateServiceDeps) {
    this.deps = deps
    this.fetchImpl = deps.fetchImpl ?? fetch
    this.loadAutoUpdater = deps.loadAutoUpdater ?? defaultLoadAutoUpdater
    this.now = deps.now ?? Date.now
    this.state = createInitialUpdateState(deps.currentVersion, deps.env)
  }

  getState(): UpdateState {
    return {
      ...this.state,
      ...(this.state.progress ? { progress: { ...this.state.progress } } : {})
    }
  }

  subscribe(listener: (state: UpdateState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private setState(next: UpdateState): UpdateState {
    this.state = next
    const snapshot = this.getState()
    for (const listener of this.listeners) {
      listener(snapshot)
    }
    return snapshot
  }

  private async ensureAutoUpdater(): Promise<AutoUpdaterLike> {
    if (!this.autoUpdater) {
      this.autoUpdater = await this.loadAutoUpdater()
    }
    if (!this.autoUpdaterWired) {
      this.autoUpdaterWired = true
      const updater = this.autoUpdater
      updater.autoDownload = false
      updater.autoInstallOnAppQuit = false

      updater.on('update-available', (info) => {
        const version = normalizeVersion(info.version)
        const tagUrl = `${UPDATE_RELEASES_PAGE_URL}/tag/v${version}`
        this.setState({
          currentVersion: this.state.currentVersion,
          mode: this.state.mode,
          platform: this.state.platform,
          arch: this.state.arch,
          status: 'available',
          latestVersion: version,
          releaseUrl: isAllowedReleasePageUrl(tagUrl) ? tagUrl : UPDATE_RELEASES_PAGE_URL,
          releaseNotes: truncateReleaseNotes(info.releaseNotes),
          checkedAtMs: this.now()
        })
      })

      updater.on('update-not-available', () => {
        this.setState({
          currentVersion: this.state.currentVersion,
          mode: this.state.mode,
          platform: this.state.platform,
          arch: this.state.arch,
          status: 'up-to-date',
          checkedAtMs: this.now()
        })
      })

      updater.on('download-progress', (progress) => {
        if (this.state.status !== 'downloading') return
        const percent = Math.max(0, Math.min(100, Math.round(progress.percent)))
        this.setState({
          ...this.state,
          status: 'downloading',
          progress: {
            percent,
            transferredBytes: progress.transferred,
            totalBytes: progress.total
          }
        })
      })

      updater.on('update-downloaded', (info) => {
        const version = normalizeVersion(info.version)
        this.setState({
          ...this.state,
          status: 'downloaded',
          latestVersion: version || this.state.latestVersion,
          progress: {
            percent: 100,
            transferredBytes: this.state.progress?.totalBytes ?? 0,
            totalBytes: this.state.progress?.totalBytes ?? 0
          },
          errorMessage: undefined
        })
      })

      updater.on('error', (err) => {
        if (this.silentCheckInFlight && this.state.status === 'checking') {
          this.setState({
            ...this.state,
            status: 'idle',
            errorMessage: undefined
          })
          return
        }
        this.setState({
          ...this.state,
          status: 'error',
          errorMessage: formatErrorMessage(err)
        })
      })
    }
    return this.autoUpdater
  }

  private async fetchWithAllowedRedirects(
    initialUrl: string,
    init: { headers?: Record<string, string>; signal?: AbortSignal }
  ): Promise<Response> {
    let currentUrl = initialUrl
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isAllowedUpdateUrl(currentUrl)) {
        throw new Error('許可されていないアップデート URL へのアクセスをブロックしました')
      }
      const response = await this.fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': `Onkai/${this.state.currentVersion}`,
          ...init.headers
        },
        signal: init.signal
      })

      if (isRedirectStatus(response.status)) {
        const location = response.headers.get('location')
        if (!location) {
          throw new Error('リダイレクト先 URL が見つかりません')
        }
        currentUrl = new URL(location, currentUrl).toString()
        continue
      }

      return response
    }
    throw new Error('リダイレクト回数が上限を超えました')
  }

  async checkForUpdates(options: CheckForUpdatesOptions = {}): Promise<UpdateState> {
    if (this.state.mode === 'unsupported') {
      return this.getState()
    }
    if (this.state.status === 'checking' || this.state.status === 'downloading') {
      return this.getState()
    }

    const silent = options.silent === true
    this.silentCheckInFlight = silent

    this.setState({
      ...this.state,
      status: 'checking',
      errorMessage: undefined
    })

    try {
      if (this.state.mode === 'auto') {
        const updater = await this.ensureAutoUpdater()
        await updater.checkForUpdates()
        return this.getState()
      }

      return await this.checkGitHubRelease(silent)
    } catch (err) {
      if (silent) {
        return this.setState({
          ...this.state,
          status: 'idle',
          errorMessage: undefined
        })
      }
      return this.setState({
        ...this.state,
        status: 'error',
        errorMessage: formatErrorMessage(err)
      })
    } finally {
      this.silentCheckInFlight = false
    }
  }

  private async checkGitHubRelease(silent: boolean): Promise<UpdateState> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS)

    try {
      const response = await this.fetchWithAllowedRedirects(UPDATE_LATEST_RELEASE_API_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal
      })

      if (response.status === 404) {
        return this.setState({
          currentVersion: this.state.currentVersion,
          mode: this.state.mode,
          platform: this.state.platform,
          arch: this.state.arch,
          status: 'up-to-date',
          checkedAtMs: this.now()
        })
      }

      if (!response.ok) {
        throw new Error(`アップデート情報の取得に失敗しました (HTTP ${response.status})`)
      }

      const release = (await response.json()) as Partial<GitHubReleaseDto>
      if (
        typeof release.tag_name !== 'string' ||
        release.draft === true ||
        release.prerelease === true
      ) {
        return this.setState({
          currentVersion: this.state.currentVersion,
          mode: this.state.mode,
          platform: this.state.platform,
          arch: this.state.arch,
          status: 'up-to-date',
          checkedAtMs: this.now()
        })
      }

      const latestVersion = normalizeVersion(release.tag_name)
      const safeReleaseUrl =
        typeof release.html_url === 'string' && isAllowedReleasePageUrl(release.html_url)
          ? release.html_url
          : UPDATE_RELEASES_PAGE_URL

      if (!isNewerVersion(this.state.currentVersion, latestVersion)) {
        this.pendingAsset = null
        this.pendingSha256Asset = null
        return this.setState({
          currentVersion: this.state.currentVersion,
          mode: this.state.mode,
          platform: this.state.platform,
          arch: this.state.arch,
          status: 'up-to-date',
          latestVersion,
          releaseUrl: safeReleaseUrl,
          checkedAtMs: this.now()
        })
      }

      const assets = Array.isArray(release.assets) ? release.assets : []
      const selectedAsset =
        this.state.mode === 'assisted' ? selectReleaseAsset(assets, this.deps.env) : null
      this.pendingAsset = selectedAsset
      this.pendingSha256Asset = selectedAsset ? findSha256SumsAsset(assets) : null

      return this.setState({
        currentVersion: this.state.currentVersion,
        mode: this.state.mode,
        platform: this.state.platform,
        arch: this.state.arch,
        status: 'available',
        latestVersion,
        releaseUrl: safeReleaseUrl,
        releaseNotes: truncateReleaseNotes(release.body),
        assetName: selectedAsset?.name,
        checkedAtMs: this.now()
      })
    } catch (err) {
      if (silent) {
        return this.setState({
          ...this.state,
          status: 'idle',
          errorMessage: undefined
        })
      }
      throw err
    } finally {
      clearTimeout(timeout)
    }
  }

  async downloadUpdate(): Promise<UpdateState> {
    if (this.state.mode === 'unsupported' || this.state.mode === 'manual') {
      return this.getState()
    }
    if (this.state.status === 'downloading' || this.state.status === 'downloaded') {
      return this.getState()
    }

    if (this.state.mode === 'auto') {
      if (this.state.status !== 'available' && this.state.status !== 'error') {
        return this.getState()
      }
      this.setState({
        ...this.state,
        status: 'downloading',
        progress: { percent: 0, transferredBytes: 0, totalBytes: 0 },
        errorMessage: undefined
      })
      try {
        const updater = await this.ensureAutoUpdater()
        await updater.downloadUpdate()
        return this.getState()
      } catch (err) {
        return this.setState({
          ...this.state,
          status: 'error',
          errorMessage: formatErrorMessage(err)
        })
      }
    }

    const asset = this.pendingAsset
    if (!asset || !isSafeAssetFileName(asset.name)) {
      return this.setState({
        ...this.state,
        status: 'error',
        errorMessage:
          'この環境向けのダウンロードファイルが見つかりませんでした。GitHub リリースページから取得してください。'
      })
    }

    return this.downloadAssistedAsset(asset, this.pendingSha256Asset)
  }

  private async downloadAssistedAsset(
    asset: SelectedReleaseAsset,
    sha256Asset: SelectedReleaseAsset | null
  ): Promise<UpdateState> {
    const downloadDir = resolve(this.deps.getDownloadDir())
    mkdirSync(downloadDir, { recursive: true })

    const finalPath = join(downloadDir, asset.name)
    const tempPath = join(downloadDir, `${asset.name}.part-${this.now()}`)
    if (
      !isPathInsideDirectory(downloadDir, finalPath) ||
      !isPathInsideDirectory(downloadDir, tempPath)
    ) {
      return this.setState({
        ...this.state,
        status: 'error',
        errorMessage: '不正な保存先パスを検出しました'
      })
    }

    const controller = new AbortController()
    this.downloadAbortController = controller

    this.setState({
      ...this.state,
      status: 'downloading',
      progress: {
        percent: 0,
        transferredBytes: 0,
        totalBytes: asset.size ?? 0
      },
      downloadedFilePath: undefined,
      errorMessage: undefined
    })

    let writeStream: ReturnType<typeof createWriteStream> | null = null
    try {
      const response = await this.fetchWithAllowedRedirects(asset.downloadUrl, {
        headers: { Accept: 'application/octet-stream' },
        signal: controller.signal
      })

      if (!response.ok || !response.body) {
        throw new Error(`ファイルのダウンロードに失敗しました (HTTP ${response.status})`)
      }

      const headerLen = Number(response.headers.get('content-length') ?? 0)
      const totalBytes = headerLen > 0 ? headerLen : (asset.size ?? 0)
      const hash = createHash('sha256')
      writeStream = createWriteStream(tempPath)
      let streamError: Error | null = null
      writeStream.on('error', (err) => {
        streamError = err
      })

      const reader = response.body.getReader()
      let transferredBytes = 0
      let lastEmitTime = 0
      let lastEmitPercent = -1

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (streamError) throw streamError
        if (!value || value.byteLength === 0) continue

        hash.update(value)
        transferredBytes += value.byteLength

        if (!writeStream.write(value)) {
          await once(writeStream, 'drain')
        }

        const nowMs = this.now()
        const percent =
          totalBytes > 0 ? Math.min(99, Math.floor((transferredBytes / totalBytes) * 100)) : 0
        if (nowMs - lastEmitTime >= PROGRESS_THROTTLE_MS || percent !== lastEmitPercent) {
          lastEmitTime = nowMs
          lastEmitPercent = percent
          const progress: UpdateProgress = {
            percent,
            transferredBytes,
            totalBytes
          }
          this.setState({
            ...this.state,
            status: 'downloading',
            progress
          })
        }
      }

      if (streamError) throw streamError
      writeStream.end()
      await once(writeStream, 'finish')
      writeStream = null

      if (sha256Asset) {
        const expectedHash = await this.fetchExpectedSha256(
          sha256Asset,
          asset.name,
          controller.signal
        )
        const actualHash = hash.digest('hex').toLowerCase()
        if (expectedHash && actualHash !== expectedHash) {
          throw new Error(
            'ダウンロードしたファイルの整合性検証 (SHA-256) に失敗しました。再度お試しください。'
          )
        }
      }

      renameSync(tempPath, finalPath)
      const completedBytes = transferredBytes || totalBytes
      return this.setState({
        ...this.state,
        status: 'downloaded',
        downloadedFilePath: finalPath,
        progress: {
          percent: 100,
          transferredBytes: completedBytes,
          totalBytes: completedBytes
        },
        errorMessage: undefined
      })
    } catch (err) {
      if (writeStream) {
        const closing = writeStream.closed
          ? Promise.resolve()
          : new Promise<void>((res) => {
              writeStream?.once('close', () => res())
              writeStream?.once('error', () => res())
            })
        writeStream.destroy()
        await closing
      }
      rmSync(tempPath, { force: true })

      if (controller.signal.aborted || isAbortError(err)) {
        return this.setState({
          ...this.state,
          status: 'available',
          progress: undefined,
          errorMessage: undefined
        })
      }

      return this.setState({
        ...this.state,
        status: 'error',
        progress: undefined,
        errorMessage: formatErrorMessage(err)
      })
    } finally {
      if (this.downloadAbortController === controller) {
        this.downloadAbortController = null
      }
    }
  }

  private async fetchExpectedSha256(
    sha256Asset: SelectedReleaseAsset,
    targetAssetName: string,
    signal: AbortSignal
  ): Promise<string | null> {
    const response = await this.fetchWithAllowedRedirects(sha256Asset.downloadUrl, {
      headers: { Accept: 'text/plain' },
      signal
    })
    if (!response.ok) {
      throw new Error(
        `チェックサムファイル (SHA256SUMS.txt) の取得に失敗しました (HTTP ${response.status})`
      )
    }
    const text = await response.text()
    const sums = parseSha256Sums(text)
    return sums.get(targetAssetName) ?? null
  }

  async cancelUpdateDownload(): Promise<UpdateState> {
    if (this.downloadAbortController) {
      this.downloadAbortController.abort()
      return this.setState({
        ...this.state,
        status: 'available',
        progress: undefined,
        errorMessage: undefined
      })
    }
    return this.getState()
  }

  async applyUpdate(): Promise<void> {
    if (this.state.status !== 'downloaded') {
      throw new Error('適用できるダウンロード済みアップデートがありません')
    }

    if (this.state.mode === 'auto') {
      const updater = await this.ensureAutoUpdater()
      updater.quitAndInstall(false, true)
      return
    }

    if (this.state.mode === 'assisted') {
      const downloadedPath = this.state.downloadedFilePath
      const downloadDir = resolve(this.deps.getDownloadDir())
      if (
        !downloadedPath ||
        !isPathInsideDirectory(downloadDir, downloadedPath) ||
        !existsSync(downloadedPath)
      ) {
        throw new Error('ダウンロード済みファイルが見つかりません。再度ダウンロードしてください。')
      }

      if (this.deps.env.platform === 'win32') {
        this.deps.shell.showItemInFolder(downloadedPath)
        return
      }

      const openError = await this.deps.shell.openPath(downloadedPath)
      if (openError) {
        throw new Error(`インストーラーを開けませんでした: ${openError}`)
      }
    }
  }

  async openReleasePage(): Promise<void> {
    const targetUrl =
      this.state.releaseUrl && isAllowedReleasePageUrl(this.state.releaseUrl)
        ? this.state.releaseUrl
        : UPDATE_RELEASES_PAGE_URL
    await this.deps.shell.openExternal(targetUrl)
  }

  dispose(): void {
    if (this.downloadAbortController) {
      this.downloadAbortController.abort()
      this.downloadAbortController = null
    }
    this.listeners.clear()
  }
}
