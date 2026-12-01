import { existsSync } from 'fs'
import { resolve } from 'path'
import {
  createInitialUpdateState,
  findSha256SumsAsset,
  isAllowedReleasePageUrl,
  isNewerVersion,
  isSafeAssetFileName,
  normalizeVersion,
  selectReleaseAsset,
  UPDATE_LATEST_RELEASE_API_URL,
  UPDATE_RELEASES_PAGE_URL,
  type CheckForUpdatesOptions,
  type GitHubReleaseDto,
  type SelectedReleaseAsset,
  type UpdateEnvironment,
  type UpdateState
} from '@platform/updater'
import { isPathInsideDirectory } from './pathSecurity'
import { downloadAndVerifyAsset, fetchWithAllowedRedirects, isAbortError } from './updateDownloader'

const API_TIMEOUT_MS = 15_000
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

type UpdateStateResetPatch = Omit<UpdateState, 'currentVersion' | 'mode' | 'platform' | 'arch'>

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

  private get userAgent(): string {
    return `Onkai/${this.state.currentVersion}`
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

  private resetState(patch: UpdateStateResetPatch): UpdateState {
    return this.setState({
      currentVersion: this.state.currentVersion,
      mode: this.state.mode,
      platform: this.state.platform,
      arch: this.state.arch,
      ...patch
    })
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
        this.resetState({
          status: 'available',
          latestVersion: version,
          releaseUrl: isAllowedReleasePageUrl(tagUrl) ? tagUrl : UPDATE_RELEASES_PAGE_URL,
          releaseNotes: truncateReleaseNotes(info.releaseNotes),
          checkedAtMs: this.now()
        })
      })

      updater.on('update-not-available', () => {
        this.resetState({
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

      return await this.checkGitHubRelease()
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

  private async checkGitHubRelease(): Promise<UpdateState> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS)

    try {
      const response = await fetchWithAllowedRedirects(
        this.fetchImpl,
        this.userAgent,
        UPDATE_LATEST_RELEASE_API_URL,
        {
          headers: { Accept: 'application/vnd.github+json' },
          signal: controller.signal
        }
      )

      if (response.status === 404) {
        return this.resetState({ status: 'up-to-date', checkedAtMs: this.now() })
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
        return this.resetState({ status: 'up-to-date', checkedAtMs: this.now() })
      }

      const latestVersion = normalizeVersion(release.tag_name)
      const safeReleaseUrl =
        typeof release.html_url === 'string' && isAllowedReleasePageUrl(release.html_url)
          ? release.html_url
          : UPDATE_RELEASES_PAGE_URL

      if (!isNewerVersion(this.state.currentVersion, latestVersion)) {
        this.pendingAsset = null
        this.pendingSha256Asset = null
        return this.resetState({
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

      return this.resetState({
        status: 'available',
        latestVersion,
        releaseUrl: safeReleaseUrl,
        releaseNotes: truncateReleaseNotes(release.body),
        assetName: selectedAsset?.name,
        checkedAtMs: this.now()
      })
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

    try {
      const { filePath, completedBytes } = await downloadAndVerifyAsset({
        fetchImpl: this.fetchImpl,
        userAgent: this.userAgent,
        asset,
        sha256Asset,
        downloadDir: this.deps.getDownloadDir(),
        signal: controller.signal,
        now: this.now,
        onProgress: (progress) => {
          this.setState({
            ...this.state,
            status: 'downloading',
            progress
          })
        }
      })

      return this.setState({
        ...this.state,
        status: 'downloaded',
        downloadedFilePath: filePath,
        progress: {
          percent: 100,
          transferredBytes: completedBytes,
          totalBytes: completedBytes
        },
        errorMessage: undefined
      })
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        if (this.state.status === 'available' && this.state.progress === undefined) {
          return this.getState()
        }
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
