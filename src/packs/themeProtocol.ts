export const THEME_PROTOCOL_SCHEME = 'onkai-theme'
export const THEME_PROTOCOL_HOST = 'assets'
export const THEME_PROTOCOL_ORIGIN = `${THEME_PROTOCOL_SCHEME}://${THEME_PROTOCOL_HOST}`

export function buildThemeAssetUrl(packId: string, relativePath: string): string {
  const normalized = relativePath
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `${THEME_PROTOCOL_ORIGIN}/packs/${encodeURIComponent(packId)}/${normalized}`
}
