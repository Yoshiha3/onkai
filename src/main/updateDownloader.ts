import { createHash } from 'crypto'
import { once } from 'events'
import { createWriteStream, mkdirSync, renameSync, rmSync } from 'fs'
import { join, resolve } from 'path'
import {
  isAllowedUpdateUrl,
  parseSha256Sums,
  type SelectedReleaseAsset,
  type UpdateProgress
} from '@platform/updater'
import { isPathInsideDirectory } from './pathSecurity'

const MAX_REDIRECTS = 5
const PROGRESS_THROTTLE_MS = 100

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  )
}

export async function fetchWithAllowedRedirects(
  fetchImpl: typeof fetch,
  userAgent: string,
  initialUrl: string,
  init: { headers?: Record<string, string>; signal?: AbortSignal }
): Promise<Response> {
  let currentUrl = initialUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedUpdateUrl(currentUrl)) {
      throw new Error('許可されていないアップデート URL へのアクセスをブロックしました')
    }
    const response = await fetchImpl(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': userAgent,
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

async function fetchExpectedSha256(
  fetchImpl: typeof fetch,
  userAgent: string,
  sha256Asset: SelectedReleaseAsset,
  targetAssetName: string,
  signal: AbortSignal
): Promise<string | null> {
  const response = await fetchWithAllowedRedirects(fetchImpl, userAgent, sha256Asset.downloadUrl, {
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

export interface DownloadAssetParams {
  fetchImpl: typeof fetch
  userAgent: string
  asset: SelectedReleaseAsset
  sha256Asset: SelectedReleaseAsset | null
  downloadDir: string
  signal: AbortSignal
  now: () => number
  onProgress: (progress: UpdateProgress) => void
}

export async function downloadAndVerifyAsset(
  params: DownloadAssetParams
): Promise<{ filePath: string; completedBytes: number }> {
  const { fetchImpl, userAgent, asset, sha256Asset, signal, now, onProgress } = params
  const downloadDir = resolve(params.downloadDir)
  mkdirSync(downloadDir, { recursive: true })

  const finalPath = join(downloadDir, asset.name)
  const tempPath = join(downloadDir, `${asset.name}.part-${now()}`)
  if (
    !isPathInsideDirectory(downloadDir, finalPath) ||
    !isPathInsideDirectory(downloadDir, tempPath)
  ) {
    throw new Error('不正な保存先パスを検出しました')
  }

  let writeStream: ReturnType<typeof createWriteStream> | null = null
  try {
    const response = await fetchWithAllowedRedirects(fetchImpl, userAgent, asset.downloadUrl, {
      headers: { Accept: 'application/octet-stream' },
      signal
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

      const nowMs = now()
      const percent =
        totalBytes > 0 ? Math.min(99, Math.floor((transferredBytes / totalBytes) * 100)) : 0
      if (nowMs - lastEmitTime >= PROGRESS_THROTTLE_MS || percent !== lastEmitPercent) {
        lastEmitTime = nowMs
        lastEmitPercent = percent
        onProgress({ percent, transferredBytes, totalBytes })
      }
    }

    if (streamError) throw streamError
    writeStream.end()
    await once(writeStream, 'finish')
    writeStream = null

    if (sha256Asset) {
      const expectedHash = await fetchExpectedSha256(
        fetchImpl,
        userAgent,
        sha256Asset,
        asset.name,
        signal
      )
      if (!expectedHash) {
        throw new Error(
          'SHA-256 チェックサム一覧に対象ファイルのハッシュが見つからないため、整合性検証に失敗しました。'
        )
      }
      const actualHash = hash.digest('hex').toLowerCase()
      if (actualHash !== expectedHash) {
        throw new Error(
          'ダウンロードしたファイルの整合性検証 (SHA-256) に失敗しました。再度お試しください。'
        )
      }
    }

    renameSync(tempPath, finalPath)
    return { filePath: finalPath, completedBytes: transferredBytes || totalBytes }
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
    throw err
  }
}
