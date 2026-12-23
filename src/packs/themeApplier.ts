import type { MergedThemeConfig, MergedThemeTextures, ResolvedThemeTextureSlot } from '@core/types'
import { formatCssSlice } from './themeTextures'

export const DEFAULT_WINDOW_BG_COLOR = '#f6f7f9'

export interface WindowThemeAppearance {
  backgroundColor: string
  colorScheme: 'dark' | 'light'
}

const TEXTURES_STYLE_ID = 'onkai-pack-textures-css'
const OVERRIDE_STYLE_ID = 'onkai-pack-override-css'
const appliedTokenKeysByDoc = new WeakMap<Document, Set<string>>()

function buildNineSliceDeclarations(slot: ResolvedThemeTextureSlot, pixelated: boolean): string {
  const { sliceValue, widthValue } = formatCssSlice(slot.slice)
  const safeUrl = JSON.stringify(slot.url)
  return [
    'background-color: transparent;',
    'background-image: none;',
    'border-style: solid;',
    'border-color: transparent;',
    `border-width: ${widthValue};`,
    `border-image-source: url(${safeUrl});`,
    `border-image-slice: ${sliceValue} fill;`,
    `border-image-width: ${widthValue};`,
    'border-image-repeat: stretch;',
    ...(pixelated ? ['image-rendering: pixelated;'] : [])
  ].join('\n  ')
}

/**
 * Generates CSS rules for DOM UI texture slots (9-slice panels, cards, buttons,
 * inputs, sliders, and tiled backgrounds) from the merged theme texture config.
 */
export function buildThemeTexturesCss(textures: MergedThemeTextures | undefined): string {
  if (!textures) return ''
  const { pixelated, slots } = textures
  const rules: string[] = []

  if (pixelated) {
    rules.push(`body {\n  -webkit-font-smoothing: none;\n  image-rendering: pixelated;\n}`)
  }

  if (slots['ui-bg-tile']) {
    const url = JSON.stringify(slots['ui-bg-tile'].url)
    rules.push(
      `[data-ui-part="bg"] {\n  background-image: url(${url});\n  background-repeat: repeat;\n${pixelated ? '  image-rendering: pixelated;\n' : ''}}`
    )
  }

  if (slots['ui-panel']) {
    rules.push(
      `[data-ui-part="panel"] {\n  ${buildNineSliceDeclarations(slots['ui-panel'], pixelated)}\n}`
    )
  }

  if (slots['ui-card']) {
    rules.push(
      `[data-ui-part="card"] {\n  ${buildNineSliceDeclarations(slots['ui-card'], pixelated)}\n}`
    )
  }

  if (slots['ui-card-selected']) {
    rules.push(
      `[data-ui-part="card"][data-ui-selected="true"] {\n  ${buildNineSliceDeclarations(slots['ui-card-selected'], pixelated)}\n}`
    )
  }

  if (slots['ui-button']) {
    rules.push(
      `button:not([data-ui-unstyled="true"]) {\n  ${buildNineSliceDeclarations(slots['ui-button'], pixelated)}\n${pixelated ? '  transition: none;\n' : ''}}`
    )
  }

  if (slots['ui-button-hover']) {
    rules.push(
      `button:not([data-ui-unstyled="true"]):hover:not(:disabled) {\n  ${buildNineSliceDeclarations(slots['ui-button-hover'], pixelated)}\n}`
    )
  }

  if (slots['ui-button-active']) {
    rules.push(
      `button:not([data-ui-unstyled="true"]):active:not(:disabled),\nbutton:not([data-ui-unstyled="true"])[data-ui-active="true"]:not(:disabled) {\n  ${buildNineSliceDeclarations(slots['ui-button-active'], pixelated)}\n}`
    )
  }

  if (slots['ui-input']) {
    rules.push(
      `input[type="text"],\ninput[type="number"],\nselect {\n  ${buildNineSliceDeclarations(slots['ui-input'], pixelated)}\n}`
    )
  }

  if (slots['ui-slider-track']) {
    rules.push(
      `input[type="range"] {\n  -webkit-appearance: none;\n  appearance: none;\n  height: 8px;\n  ${buildNineSliceDeclarations(slots['ui-slider-track'], pixelated)}\n}`
    )
  }

  if (slots['ui-slider-thumb']) {
    const url = JSON.stringify(slots['ui-slider-thumb'].url)
    rules.push(
      `input[type="range"]::-webkit-slider-thumb {\n  -webkit-appearance: none;\n  appearance: none;\n  width: 12px;\n  height: 16px;\n  border: none;\n  border-radius: 0;\n  background: transparent url(${url}) center / 100% 100% no-repeat;\n${pixelated ? '  image-rendering: pixelated;\n' : ''}}`
    )
  }

  return rules.join('\n\n')
}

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
  if (config.textures?.pixelated) {
    root.dataset.pixelated = 'true'
  } else {
    delete root.dataset.pixelated
  }

  let texturesStyleEl = doc.getElementById(TEXTURES_STYLE_ID) as HTMLStyleElement | null
  if (!texturesStyleEl) {
    texturesStyleEl = doc.createElement('style')
    texturesStyleEl.id = TEXTURES_STYLE_ID
    doc.head.appendChild(texturesStyleEl)
  }
  texturesStyleEl.textContent = buildThemeTexturesCss(config.textures)

  let styleEl = doc.getElementById(OVERRIDE_STYLE_ID) as HTMLStyleElement | null
  if (!styleEl) {
    styleEl = doc.createElement('style')
    styleEl.id = OVERRIDE_STYLE_ID
    doc.head.appendChild(styleEl)
  }
  styleEl.textContent = config.overrideCss
}
