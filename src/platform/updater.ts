export const UPDATE_GITHUB_OWNER = 'Yoshiha3'
export const UPDATE_GITHUB_REPO = 'onkai'
export const UPDATE_RELEASES_PAGE_URL = `https://github.com/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/releases`
export const UPDATE_LATEST_RELEASE_API_URL = `https://api.github.com/repos/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/releases/latest`
export const SHA256_SUMS_ASSET_NAME = 'SHA256SUMS.txt'

export type UpdateMode = 'auto' | 'assisted' | 'manual' | 'unsupported'

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdateProgress {
  percent: number
  transferredBytes: number
  totalBytes: number
}

export interface CheckForUpdatesOptions {
  silent?: boolean
}

export interface UpdateState {
  currentVersion: string
  mode: UpdateMode
  platform: string
  arch: string
  status: UpdateStatus
  latestVersion?: string
  releaseUrl?: string
  releaseNotes?: string
  assetName?: string
  progress?: UpdateProgress
  downloadedFilePath?: string
  errorMessage?: string
  checkedAtMs?: number
}

export interface UpdateEnvironment {
  isPackaged: boolean
  platform: NodeJS.Platform
  arch: string
  isPortableWindows?: boolean
  isAppImage?: boolean
  isMacAutoUpdateEnabled?: boolean
}

export interface GitHubReleaseAssetDto {
  name: string
  browser_download_url: string
  size?: number
}

export interface GitHubReleaseDto {
  tag_name: string
  html_url: string
  body?: string | null
  draft?: boolean
  prerelease?: boolean
  assets: readonly GitHubReleaseAssetDto[]
}

export interface SelectedReleaseAsset {
  name: string
  downloadUrl: string
  size?: number
}

interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease: readonly string[]
}

const SEMVER_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/i

const SAFE_ASSET_NAME_RE = /^Onkai-[0-9A-Za-z._-]+\.(dmg|exe|AppImage)$/
const SHA256_LINE_RE = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/

const ALLOWED_DOWNLOAD_CDN_HOSTS = new Set([
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

export function parseSemver(raw: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(raw.trim())
  if (!match) return null
  const [, majorStr, minorStr, patchStr, prereleaseStr] = match
  return {
    major: Number(majorStr),
    minor: Number(minorStr),
    patch: Number(patchStr),
    prerelease: prereleaseStr ? prereleaseStr.split('.') : []
  }
}

export function normalizeVersion(raw: string): string {
  const trimmed = raw.trim()
  return trimmed.startsWith('v') || trimmed.startsWith('V') ? trimmed.slice(1) : trimmed
}

function comparePrereleaseIdentifier(a: string, b: string): number {
  const aIsNum = /^\d+$/.test(a)
  const bIsNum = /^\d+$/.test(b)
  if (aIsNum && bIsNum) {
    const diff = Number(a) - Number(b)
    return diff === 0 ? 0 : diff > 0 ? 1 : -1
  }
  if (aIsNum !== bIsNum) {
    return aIsNum ? -1 : 1
  }
  return a === b ? 0 : a > b ? 1 : -1
}

function compareParsedSemver(pa: ParsedSemver, pb: ParsedSemver): number {
  for (const [va, vb] of [
    [pa.major, pb.major],
    [pa.minor, pb.minor],
    [pa.patch, pb.patch]
  ] as const) {
    if (va !== vb) return va > vb ? 1 : -1
  }

  const aPre = pa.prerelease
  const bPre = pb.prerelease
  if (aPre.length === 0 && bPre.length === 0) return 0
  if (aPre.length === 0) return 1
  if (bPre.length === 0) return -1

  const len = Math.min(aPre.length, bPre.length)
  for (let i = 0; i < len; i++) {
    const cmp = comparePrereleaseIdentifier(aPre[i], bPre[i])
    if (cmp !== 0) return cmp
  }
  if (aPre.length === bPre.length) return 0
  return aPre.length > bPre.length ? 1 : -1
}

/**
 * Compares two SemVer strings according to SemVer 2.0.0 precedence.
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return 0
  return compareParsedSemver(pa, pb)
}

export function isNewerVersion(currentVersion: string, candidateVersion: string): boolean {
  const current = parseSemver(currentVersion)
  const candidate = parseSemver(candidateVersion)
  if (!current || !candidate) {
    return false
  }
  return compareParsedSemver(candidate, current) > 0
}

/**
 * Determines how updates are applied on the current runtime environment.
 * Flipping `isMacAutoUpdateEnabled` to true once Apple Developer signing & zip
 * targets are added switches macOS to full automatic updates with no UI changes.
 */
export function resolveUpdateMode(env: UpdateEnvironment): UpdateMode {
  if (!env.isPackaged) return 'unsupported'
  if (env.platform === 'win32') {
    return env.isPortableWindows ? 'assisted' : 'auto'
  }
  if (env.platform === 'linux') {
    return env.isAppImage ? 'auto' : 'manual'
  }
  if (env.platform === 'darwin') {
    return env.isMacAutoUpdateEnabled ? 'auto' : 'assisted'
  }
  return 'manual'
}

export function createInitialUpdateState(
  currentVersion: string,
  env: UpdateEnvironment
): UpdateState {
  return {
    currentVersion: normalizeVersion(currentVersion),
    mode: resolveUpdateMode(env),
    platform: env.platform,
    arch: env.arch,
    status: 'idle'
  }
}

export function isSafeAssetFileName(name: string): boolean {
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
    return false
  }
  return SAFE_ASSET_NAME_RE.test(name)
}

function parseSecureHttpsUrl(rawUrl: string): URL | null {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port !== '') {
    return null
  }
  return parsed
}

export function isAllowedUpdateUrl(rawUrl: string): boolean {
  const parsed = parseSecureHttpsUrl(rawUrl)
  if (!parsed) return false
  const host = parsed.hostname.toLowerCase()
  const repoPrefix = `/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/`.toLowerCase()
  const pathLower = parsed.pathname.toLowerCase()

  if (host === 'api.github.com') {
    return pathLower.startsWith(`/repos${repoPrefix}`)
  }
  if (host === 'github.com') {
    return pathLower.startsWith(repoPrefix)
  }
  return ALLOWED_DOWNLOAD_CDN_HOSTS.has(host)
}

export function isAllowedReleasePageUrl(rawUrl: string): boolean {
  const parsed = parseSecureHttpsUrl(rawUrl)
  if (!parsed) return false
  if (parsed.hostname.toLowerCase() !== 'github.com') {
    return false
  }
  const releasesRoot = `/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/releases`.toLowerCase()
  const pathLower = parsed.pathname.toLowerCase()
  return pathLower === releasesRoot || pathLower.startsWith(`${releasesRoot}/`)
}

export function hasActiveUpdate(state: Pick<UpdateState, 'status'>): boolean {
  return (
    state.status === 'available' || state.status === 'downloading' || state.status === 'downloaded'
  )
}

export function canDownloadUpdate(state: Pick<UpdateState, 'mode' | 'assetName'>): boolean {
  return state.mode === 'auto' || (state.mode === 'assisted' && Boolean(state.assetName))
}

export function getApplyUpdateLabel(
  state: Pick<UpdateState, 'mode' | 'platform'>,
  options?: { compact?: boolean }
): string {
  if (state.mode === 'auto') {
    return '再起動してアップデート'
  }
  if (state.platform === 'win32') {
    return options?.compact ? 'フォルダを開く' : 'ダウンロード先フォルダを開く'
  }
  return options?.compact ? 'インストーラーを開く' : 'インストーラー (.dmg) を開く'
}

export function getAssistedApplyStatusMessage(platform: string): string {
  return platform === 'win32'
    ? 'ダウンロード先フォルダを開きました'
    : 'インストーラー (.dmg) を開きました'
}

export function selectReleaseAsset(
  assets: readonly GitHubReleaseAssetDto[],
  target: Pick<UpdateEnvironment, 'platform' | 'arch' | 'isPortableWindows'>
): SelectedReleaseAsset | null {
  let expectedSuffix: string | null = null
  if (target.platform === 'darwin') {
    expectedSuffix = `-mac-${target.arch}.dmg`
  } else if (target.platform === 'win32') {
    expectedSuffix = target.isPortableWindows
      ? `-win-${target.arch}-portable.exe`
      : `-win-${target.arch}-setup.exe`
  } else if (target.platform === 'linux') {
    expectedSuffix = `-linux-${target.arch}.AppImage`
  }

  if (!expectedSuffix) return null

  const found = assets.find(
    (asset) =>
      asset.name.endsWith(expectedSuffix) &&
      isSafeAssetFileName(asset.name) &&
      isAllowedUpdateUrl(asset.browser_download_url)
  )
  if (!found) return null

  return {
    name: found.name,
    downloadUrl: found.browser_download_url,
    size: found.size
  }
}

export function findSha256SumsAsset(
  assets: readonly GitHubReleaseAssetDto[]
): SelectedReleaseAsset | null {
  const found = assets.find(
    (asset) =>
      asset.name === SHA256_SUMS_ASSET_NAME && isAllowedUpdateUrl(asset.browser_download_url)
  )
  if (!found) return null
  return {
    name: found.name,
    downloadUrl: found.browser_download_url,
    size: found.size
  }
}

export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const match = SHA256_LINE_RE.exec(trimmed)
    if (!match) continue
    const hash = match[1].toLowerCase()
    const rawFile = match[2].replace(/^\.\//, '')
    const baseName = rawFile.split(/[\\/]/).pop() ?? ''
    if (baseName) {
      map.set(baseName, hash)
    }
  }
  return map
}
