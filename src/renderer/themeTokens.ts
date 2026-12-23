import type { VisualizerThemeColors } from '@visualizers/types'

const DEFAULT_TRACK_PALETTE = [
  '#3b6ea5',
  '#3c8d7a',
  '#c07a45',
  '#7b63a8',
  '#b85c6f',
  '#547c99'
] as const

export type PianoRollNoteBevel = 'none' | 'pixel'
export type PianoRollKeyStyle = 'flat' | 'pixel'
export type PianoRollGridDither = 'none' | 'checker'
export type PianoRollPlayheadCap = 'circle' | 'pixel'

export interface ThemeTokens {
  bgGrid: string
  rowAlt: string
  surface: string
  borderSubtle: string
  lineBar: string
  lineBeat: string
  lineSub: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  playheadColor: string
  selectionFill: string
  selectionBorder: string
  trackPalette: string[]
  fontUi: string
  fontMono: string
  noteRadius: number
  noteBevel: PianoRollNoteBevel
  keyStyle: PianoRollKeyStyle
  gridDither: PianoRollGridDither
  barShade: string
  playheadCap: PianoRollPlayheadCap
}

function parseClampedNumber(raw: string, fallback: number, min: number, max: number): number {
  if (!raw) return fallback
  const parsed = Number.parseFloat(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, parsed))
}

function parseEnumToken<T extends string>(raw: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback
}

function readTrackPaletteFromStyle(style: CSSStyleDeclaration): string[] {
  return DEFAULT_TRACK_PALETTE.map(
    (fallback, idx) => style.getPropertyValue(`--track-color-${idx}`).trim() || fallback
  )
}

export function readTrackPalette(doc: Document = document): string[] {
  return readTrackPaletteFromStyle(getComputedStyle(doc.documentElement))
}

export function readThemeTokens(doc: Document = document): ThemeTokens {
  const style = getComputedStyle(doc.documentElement)
  const v = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback

  return {
    bgGrid: v('--grid-bg', '#fbfcfe'),
    rowAlt: v('--grid-row-alt', '#f3f5f8'),
    surface: v('--bg-surface', '#ffffff'),
    borderSubtle: v('--border-subtle', '#e2e6ed'),
    lineBar: v('--grid-line-bar', '#c5cddb'),
    lineBeat: v('--grid-line-beat', '#dce1ea'),
    lineSub: v('--grid-line-sub', '#eceff4'),
    textPrimary: v('--text-primary', '#1e2430'),
    textSecondary: v('--text-secondary', '#5c6678'),
    textMuted: v('--text-muted', '#8c96a8'),
    playheadColor: v('--playhead', '#3b6ea5'),
    selectionFill: v('--selection-fill', 'rgba(59,110,165,0.14)'),
    selectionBorder: v('--selection-border', '#3b6ea5'),
    trackPalette: readTrackPaletteFromStyle(style),
    fontUi: v('--font-ui', '-apple-system, BlinkMacSystemFont, sans-serif'),
    fontMono: v('--font-mono', 'ui-monospace, SFMono-Regular, Menlo, monospace'),
    noteRadius: parseClampedNumber(v('--pr-note-radius', ''), 4, 0, 12),
    noteBevel: parseEnumToken(v('--pr-note-bevel', ''), ['none', 'pixel'] as const, 'none'),
    keyStyle: parseEnumToken(v('--pr-key-style', ''), ['flat', 'pixel'] as const, 'flat'),
    gridDither: parseEnumToken(v('--pr-grid-dither', ''), ['none', 'checker'] as const, 'none'),
    barShade: v('--pr-bar-shade', 'transparent'),
    playheadCap: parseEnumToken(v('--pr-playhead-cap', ''), ['circle', 'pixel'] as const, 'circle')
  }
}

export function readVisualizerThemeColors(doc: Document = document): VisualizerThemeColors {
  const style = getComputedStyle(doc.documentElement)
  const v = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback

  return {
    surface: v('--bg-surface', '#ffffff'),
    surfaceAlt: v('--bg-surface-alt', '#f1f3f7'),
    border: v('--border-subtle', '#e2e6ed'),
    textPrimary: v('--text-primary', '#1e2430'),
    textSecondary: v('--text-secondary', '#5c6678'),
    textMuted: v('--text-muted', '#8c96a8'),
    accent: v('--accent-primary', '#3b6ea5'),
    fontUi: v('--font-ui', 'system-ui, -apple-system, sans-serif'),
    fontMono: v('--font-mono', 'ui-monospace, SFMono-Regular, Menlo, monospace')
  }
}
