import type { Protocol } from 'electron'
import { existsSync, readFileSync } from 'fs'
import { extname } from 'path'
import type { VisualizerPack } from '@core/types'
import {
  VISUALIZER_PROTOCOL_SCHEME,
  VISUALIZER_SANDBOX_HOST,
  VISUALIZER_SANDBOX_ORIGIN
} from '@visualizers/sandboxProtocol'
import { resolveSafePackAssetPath } from './pathSecurity'

export const VISUALIZER_SANDBOX_CSP = [
  "default-src 'none'",
  `script-src ${VISUALIZER_SANDBOX_ORIGIN}`,
  "style-src 'unsafe-inline'",
  `img-src ${VISUALIZER_SANDBOX_ORIGIN} data: blob:`,
  `font-src ${VISUALIZER_SANDBOX_ORIGIN} data:`,
  `connect-src ${VISUALIZER_SANDBOX_ORIGIN}`,
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

const PACK_ASSET_MIME_TYPES: Readonly<Record<string, string>> = {
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  glsl: 'text/plain; charset=utf-8',
  vert: 'text/plain; charset=utf-8',
  frag: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  ttf: 'font/ttf'
}

const ALLOWED_PACK_ASSET_EXTENSIONS = Object.keys(PACK_ASSET_MIME_TYPES)

const SANDBOX_HOST_HTML = `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="UTF-8" />
    <meta name="color-scheme" content="light dark" />
    <style>
      :root {
        color-scheme: light dark;
      }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: transparent;
      }
      #stage-canvas {
        display: block;
        width: 100%;
        height: 100%;
        background: transparent;
      }
    </style>
  </head>
  <body>
    <canvas id="stage-canvas"></canvas>
    <script type="module" src="/host.js"></script>
  </body>
</html>
`

export interface VisualizerProtocolDeps {
  hostScriptPath: string
  getPackDirectory: (packId: string) => string | undefined
}

export interface VisualizerProtocolResponse {
  status: number
  headers: Record<string, string>
  body: string | Uint8Array
}

function buildHeaders(contentType: string): Record<string, string> {
  return {
    'Content-Type': contentType,
    'Content-Security-Policy': VISUALIZER_SANDBOX_CSP,
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  }
}

function errorResponse(status: number, message: string): VisualizerProtocolResponse {
  return {
    status,
    headers: buildHeaders('text/plain; charset=utf-8'),
    body: message
  }
}

/**
 * Pure request handler for the isolated `onkai-vis://` custom protocol.
 * Serves only the fixed sandbox host HTML/JS and validated assets inside loaded pack directories.
 */
export function handleVisualizerProtocolRequest(
  requestUrl: string,
  deps: VisualizerProtocolDeps
): VisualizerProtocolResponse {
  let parsed: URL
  try {
    parsed = new URL(requestUrl)
  } catch {
    return errorResponse(400, 'Invalid URL')
  }

  if (
    parsed.protocol !== `${VISUALIZER_PROTOCOL_SCHEME}:` ||
    parsed.hostname !== VISUALIZER_SANDBOX_HOST
  ) {
    return errorResponse(403, 'Forbidden origin')
  }

  if (parsed.pathname === '/host.html') {
    return {
      status: 200,
      headers: buildHeaders('text/html; charset=utf-8'),
      body: SANDBOX_HOST_HTML
    }
  }

  if (parsed.pathname === '/host.js') {
    if (!existsSync(deps.hostScriptPath)) {
      return errorResponse(404, 'Sandbox host script not found')
    }
    return {
      status: 200,
      headers: buildHeaders('text/javascript; charset=utf-8'),
      body: readFileSync(deps.hostScriptPath)
    }
  }

  if (parsed.pathname.startsWith('/packs/')) {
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
      return errorResponse(404, 'Visualizer pack not found')
    }

    const safeFilePath = resolveSafePackAssetPath(
      packDir,
      assetSegments.join('/'),
      ALLOWED_PACK_ASSET_EXTENSIONS
    )
    if (!safeFilePath) {
      return errorResponse(403, 'Forbidden asset path')
    }

    const ext = extname(safeFilePath).replace(/^\./, '').toLowerCase()
    const mime = PACK_ASSET_MIME_TYPES[ext] ?? 'application/octet-stream'
    return {
      status: 200,
      headers: buildHeaders(mime),
      body: readFileSync(safeFilePath)
    }
  }

  return errorResponse(404, 'Not found')
}

export function createVisualizerPackDirectoryMap(): {
  update: (packs: readonly VisualizerPack[]) => void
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

export function registerVisualizerProtocolScheme(
  electronProtocol: Pick<Protocol, 'registerSchemesAsPrivileged'>
): void {
  electronProtocol.registerSchemesAsPrivileged([
    {
      scheme: VISUALIZER_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        corsEnabled: true
      }
    }
  ])
}

export function registerVisualizerProtocolHandler(
  electronProtocol: Pick<Protocol, 'handle'>,
  deps: VisualizerProtocolDeps
): void {
  electronProtocol.handle(VISUALIZER_PROTOCOL_SCHEME, (request) => {
    const res = handleVisualizerProtocolRequest(request.url, deps)
    const body = typeof res.body === 'string' ? res.body : new Uint8Array(res.body)
    return new Response(body, {
      status: res.status,
      headers: res.headers
    })
  })
}
