import type { MergedThemeConfig } from '@core/types'

export const DEFAULT_WINDOW_BG_COLOR = '#f6f7f9'

export interface WindowThemeAppearance {
  backgroundColor: string
  colorScheme: 'dark' | 'light'
}

const OVERRIDE_STYLE_ID = 'onkai-pack-override-css'
const appliedTokenKeysByDoc = new WeakMap<Document, Set<string>>()

const HEX3_RE = /^#([0-9a-fA-F]{3})$/
const HEX6_OR_8_RE = /^#([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/
const RGB_RE = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i

function clampByteToHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0')
}

/**
 * Normalizes a CSS hex or rgb() color string into a 6-digit `#rrggbb` string
 * suitable for Electron's `BrowserWindow.backgroundColor` / `setBackgroundColor`.
 */
export function normalizeHexColor(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()

  const hex6 = HEX6_OR_8_RE.exec(trimmed)
  if (hex6) {
    return `#${hex6[1].toLowerCase()}`
  }

  const hex3 = HEX3_RE.exec(trimmed)
  if (hex3) {
    const [r, g, b] = hex3[1].toLowerCase()
    return `#${r}${r}${g}${g}${b}${b}`
  }

  const rgb = RGB_RE.exec(trimmed)
  if (rgb) {
    return `#${clampByteToHex(Number(rgb[1]))}${clampByteToHex(Number(rgb[2]))}${clampByteToHex(Number(rgb[3]))}`
  }

  return null
}

/**
 * Estimates whether a `#rrggbb` background color is dark using Rec. 709 luminance.
 */
export function isDarkHexColor(hex: string): boolean {
  const normalized = normalizeHexColor(hex)
  if (!normalized) return false
  const r = Number.parseInt(normalized.slice(1, 3), 16)
  const g = Number.parseInt(normalized.slice(3, 5), 16)
  const b = Number.parseInt(normalized.slice(5, 7), 16)
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luminance < 128
}

export function resolveWindowAppearance(
  tokens: Readonly<Record<string, string>>
): WindowThemeAppearance {
  const backgroundColor = normalizeHexColor(tokens['--bg-app']) ?? DEFAULT_WINDOW_BG_COLOR
  return {
    backgroundColor,
    colorScheme: isDarkHexColor(backgroundColor) ? 'dark' : 'light'
  }
}

/**
 * Applies merged theme pack tokens (CSS custom properties) and optional
 * override CSS to the given Document at runtime without rebuilding.
 * Previously applied tokens absent from the new config are removed so
 * CSS `:root` fallbacks take effect cleanly.
 */
export function applyPackTheme(config: MergedThemeConfig, doc: Document = document): void {
  const root = doc.documentElement
  const prevKeys = appliedTokenKeysByDoc.get(doc) ?? new Set<string>()
  const nextKeys = new Set<string>()

  for (const [key, value] of Object.entries(config.tokens)) {
    if (key.startsWith('--') && typeof value === 'string') {
      root.style.setProperty(key, value)
      nextKeys.add(key)
    }
  }

  for (const key of prevKeys) {
    if (!nextKeys.has(key)) {
      root.style.removeProperty(key)
    }
  }
  appliedTokenKeysByDoc.set(doc, nextKeys)

  const appearance = resolveWindowAppearance(config.tokens)
  root.style.colorScheme = appearance.colorScheme
  root.dataset.themeReady = 'true'

  let styleEl = doc.getElementById(OVERRIDE_STYLE_ID) as HTMLStyleElement | null
  if (!styleEl) {
    styleEl = doc.createElement('style')
    styleEl.id = OVERRIDE_STYLE_ID
    doc.head.appendChild(styleEl)
  }
  styleEl.textContent = config.overrideCss
}
