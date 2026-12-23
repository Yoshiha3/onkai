import type { Protocol } from 'electron'
import type { ThemePack } from '@core/types'
import { THEME_PROTOCOL_HOST, THEME_PROTOCOL_SCHEME } from '@packs/themeProtocol'
import {
  createPackDirectoryMap,
  type PackAssetProtocolResponse,
  type PackDirectoryMap,
  servePackAsset,
  toFetchResponse
} from './packAssetProtocol'

const THEME_ASSET_MIME_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  ttf: 'font/ttf'
}

export interface ThemeProtocolDeps {
  getPackDirectory: (packId: string) => string | undefined
}

export type ThemeProtocolResponse = PackAssetProtocolResponse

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

  return servePackAsset({
    pathname: parsed.pathname,
    getPackDirectory: deps.getPackDirectory,
    mimeTypes: THEME_ASSET_MIME_TYPES,
    buildHeaders,
    notFoundMessage: 'Theme pack not found'
  })
}

export function createThemePackDirectoryMap(): PackDirectoryMap<ThemePack> {
  return createPackDirectoryMap<ThemePack>()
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
  electronProtocol.handle(THEME_PROTOCOL_SCHEME, (request) =>
    toFetchResponse(handleThemeProtocolRequest(request.url, deps))
  )
}
