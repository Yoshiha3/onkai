import type { Protocol } from 'electron'
import { readFileSync } from 'fs'
import { extname } from 'path'
import type { ThemePack } from '@core/types'
import { THEME_PROTOCOL_HOST, THEME_PROTOCOL_SCHEME } from '@packs/themeProtocol'
import { resolveSafePackAssetPath } from './pathSecurity'

const THEME_ASSET_MIME_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  ttf: 'font/ttf'
}

const ALLOWED_THEME_ASSET_EXTENSIONS = Object.keys(THEME_ASSET_MIME_TYPES)

export interface ThemeProtocolDeps {
  getPackDirectory: (packId: string) => string | undefined
}

export interface ThemeProtocolResponse {
  status: number
  headers: Record<string, string>
  body: string | Uint8Array
}

function buildHeaders(contentType: string): Record<string, string> {
  return {
    'Content-Type': contentType,
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  }
}

function errorResponse(status: number, message: string): ThemeProtocolResponse {
  return {
    status,
    headers: buildHeaders('text/plain; charset=utf-8'),
    body: message
  }
}

/**
 * Pure request handler for the `onkai-theme://` custom protocol.
 * Serves only validated image/font assets inside currently loaded theme pack directories.
 */
export function handleThemeProtocolRequest(
  requestUrl: string,
  deps: ThemeProtocolDeps
): ThemeProtocolResponse {
  let parsed: URL
  try {
    parsed = new URL(requestUrl)
  } catch {
    return errorResponse(400, 'Invalid URL')
  }

  if (parsed.protocol !== `${THEME_PROTOCOL_SCHEME}:` || parsed.hostname !== THEME_PROTOCOL_HOST) {
    return errorResponse(403, 'Forbidden origin')
  }

  if (!parsed.pathname.startsWith('/packs/')) {
    return errorResponse(404, 'Not found')
  }

  const rawSegments = parsed.pathname.slice('/packs/'.length).split('/')
  if (rawSegments.length < 2) {
    return errorResponse(404, 'Not found')
  }

  let decodedSegments: string[]
  try {
    decodedSegments = rawSegments.map((seg) => decodeURIComponent(seg))
  } catch {
    return errorResponse(400, 'Malformed path encoding')
  }

  const [packId, ...assetSegments] = decodedSegments
  if (!packId || assetSegments.some((s) => s.length === 0 || s === '..' || s.includes('\\'))) {
    return errorResponse(403, 'Forbidden path')
  }

  const packDir = deps.getPackDirectory(packId)
  if (!packDir) {
    return errorResponse(404, 'Theme pack not found')
  }

  const safeFilePath = resolveSafePackAssetPath(
    packDir,
    assetSegments.join('/'),
    ALLOWED_THEME_ASSET_EXTENSIONS
  )
  if (!safeFilePath) {
    return errorResponse(403, 'Forbidden asset path')
  }

  const ext = extname(safeFilePath).replace(/^\./, '').toLowerCase()
  const mime = THEME_ASSET_MIME_TYPES[ext] ?? 'application/octet-stream'
  return {
    status: 200,
    headers: buildHeaders(mime),
    body: readFileSync(safeFilePath)
  }
}

export function createThemePackDirectoryMap(): {
  update: (packs: readonly ThemePack[]) => void
  get: (packId: string) => string | undefined
} {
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

export function registerThemeProtocolScheme(
  electronProtocol: Pick<Protocol, 'registerSchemesAsPrivileged'>
): void {
  electronProtocol.registerSchemesAsPrivileged([
    {
      scheme: THEME_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        corsEnabled: true,
        supportFetchAPI: true
      }
    }
  ])
}

export function registerThemeProtocolHandler(
  electronProtocol: Pick<Protocol, 'handle'>,
  deps: ThemeProtocolDeps
): void {
  electronProtocol.handle(THEME_PROTOCOL_SCHEME, (request) => {
    const res = handleThemeProtocolRequest(request.url, deps)
    const body = typeof res.body === 'string' ? res.body : new Uint8Array(res.body)
    return new Response(body, {
      status: res.status,
      headers: res.headers
    })
  })
}
