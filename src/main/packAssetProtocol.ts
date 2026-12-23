import { readFileSync } from 'fs'
import { extname } from 'path'
import type { BasePack } from '@core/types'
import { resolveSafePackAssetPath } from './pathSecurity'

export interface PackAssetProtocolResponse {
  status: number
  headers: Record<string, string>
  body: string | Uint8Array
}

export interface PackDirectoryMap<T extends BasePack> {
  update: (packs: readonly T[]) => void
  get: (packId: string) => string | undefined
}

export function createPackDirectoryMap<T extends BasePack>(): PackDirectoryMap<T> {
  const dirs = new Map<string, string>()
  return {
    update(packs) {
      dirs.clear()
      for (const pack of packs) {
        dirs.set(pack.meta.id, pack.path)
      }
    },
    get(packId) {
      return dirs.get(packId)
    }
  }
}

export interface ServePackAssetOptions {
  pathname: string
  getPackDirectory: (packId: string) => string | undefined
  mimeTypes: Readonly<Record<string, string>>
  buildHeaders: (contentType: string) => Record<string, string>
  notFoundMessage: string
}

/**
 * Shared request handler for `/packs/<packId>/<relativeAssetPath>` URLs.
 * Enforces URI decoding, traversal checks, pack directory lookup, symlink-safe
 * containment (`resolveSafePackAssetPath`), and MIME extension allowlisting.
 */
export function servePackAsset(options: ServePackAssetOptions): PackAssetProtocolResponse {
  const { pathname, getPackDirectory, mimeTypes, buildHeaders, notFoundMessage } = options
  const error = (status: number, message: string): PackAssetProtocolResponse => ({
    status,
    headers: buildHeaders('text/plain; charset=utf-8'),
    body: message
  })

  if (!pathname.startsWith('/packs/')) {
    return error(404, 'Not found')
  }

  const rawSegments = pathname.slice('/packs/'.length).split('/')
  if (rawSegments.length < 2) {
    return error(404, 'Not found')
  }

  let decodedSegments: string[]
  try {
    decodedSegments = rawSegments.map((seg) => decodeURIComponent(seg))
  } catch {
    return error(400, 'Malformed path encoding')
  }

  const [packId, ...assetSegments] = decodedSegments
  if (!packId || assetSegments.some((s) => s.length === 0 || s === '..' || s.includes('\\'))) {
    return error(403, 'Forbidden path')
  }

  const packDir = getPackDirectory(packId)
  if (!packDir) {
    return error(404, notFoundMessage)
  }

  const allowedExtensions = Object.keys(mimeTypes)
  const safeFilePath = resolveSafePackAssetPath(packDir, assetSegments.join('/'), allowedExtensions)
  if (!safeFilePath) {
    return error(403, 'Forbidden asset path')
  }

  const ext = extname(safeFilePath).replace(/^\./, '').toLowerCase()
  const mime = mimeTypes[ext] ?? 'application/octet-stream'
  return {
    status: 200,
    headers: buildHeaders(mime),
    body: readFileSync(safeFilePath)
  }
}

export function toFetchResponse(res: PackAssetProtocolResponse): Response {
  const body = typeof res.body === 'string' ? res.body : new Uint8Array(res.body)
  return new Response(body, {
    status: res.status,
    headers: res.headers
  })
}
