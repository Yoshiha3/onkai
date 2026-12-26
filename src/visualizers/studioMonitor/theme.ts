import type { VisualizerPreset } from '@core/types'
import { drawRoundedRect } from '../canvasUtils'
import { PANEL_RADIUS, type PanelRect } from '../studioMonitorGeometry'
import type { VisualizerThemeColors } from '../types'

const FALLBACK_THEME_LIGHT: VisualizerThemeColors = {
  surface: '#ffffff',
  surfaceAlt: '#f1f3f7',
  border: '#e2e6ed',
  textPrimary: '#1e2430',
  textSecondary: '#5c6678',
  textMuted: '#8c96a8',
  accent: '#3b6ea5',
  fontUi: 'system-ui, -apple-system, sans-serif',
  fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace'
}

const FALLBACK_THEME_DARK: VisualizerThemeColors = {
  surface: '#1d2129',
  surfaceAlt: '#242934',
  border: '#2e3440',
  textPrimary: '#e6ebf5',
  textSecondary: '#9aa4b5',
  textMuted: '#687387',
  accent: '#6b9ed4',
  fontUi: 'system-ui, -apple-system, sans-serif',
  fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace'
}

export interface ResolvedMonitorTheme extends VisualizerThemeColors {
  isDark: boolean
  chromaAccent: string
  waveAccent: string
  panelRadius: number
}

function isDarkHexColor(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return false
  const n = Number.parseInt(m[1], 16)
  const r = (n >> 16) & 0xff
  const g = (n >> 8) & 0xff
  const b = n & 0xff
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luminance < 128
}

function parseRadiusToken(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number.parseFloat(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.min(24, parsed))
}

export function resolveMonitorTheme(
  theme: VisualizerThemeColors | undefined,
  preset: VisualizerPreset
): ResolvedMonitorTheme {
  const isDark = isDarkHexColor(theme?.surface ?? preset.background)
  const base = theme
    ? theme
    : {
        ...(isDark ? FALLBACK_THEME_DARK : FALLBACK_THEME_LIGHT),
        accent:
          preset.waveColor || (isDark ? FALLBACK_THEME_DARK.accent : FALLBACK_THEME_LIGHT.accent)
      }
  const tokens = base.tokens
  const tokenAccent = tokens?.['--viz-monitor-accent']?.trim()
  const accent = tokenAccent || base.accent
  const chromaAccent = tokens?.['--viz-monitor-chroma']?.trim() || accent
  const waveAccent = tokenAccent || preset.waveColor || accent
  const panelRadius = parseRadiusToken(tokens?.['--viz-monitor-panel-radius'], PANEL_RADIUS)
  return { ...base, isDark, accent, chromaAccent, waveAccent, panelRadius }
}

const MAX_TRUNCATE_CACHE_ENTRIES = 128
const truncateCacheByCtx = new WeakMap<CanvasRenderingContext2D, Map<string, string>>()

export function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 0) return ''
  const quantizedWidth = Math.floor(maxWidth)
  let cache = truncateCacheByCtx.get(ctx)
  if (!cache) {
    cache = new Map<string, string>()
    truncateCacheByCtx.set(ctx, cache)
  }
  const key = `${ctx.font}|${quantizedWidth}|${text}`
  const cached = cache.get(key)
  if (cached !== undefined) return cached

  let result = text
  if (ctx.measureText(text).width > maxWidth) {
    const ellipsis = '…'
    let end = text.length
    while (end > 1 && ctx.measureText(text.slice(0, end) + ellipsis).width > maxWidth) {
      end--
    }
    result = text.slice(0, Math.max(1, end)) + ellipsis
  }

  if (cache.size >= MAX_TRUNCATE_CACHE_ENTRIES) {
    cache.clear()
  }
  cache.set(key, result)
  return result
}

export function beginMonitorPanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  theme: ResolvedMonitorTheme,
  title: string,
  badge?: { text: string; highlight?: boolean }
): PanelRect {
  ctx.save()
  drawRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, theme.panelRadius)
  ctx.fillStyle = theme.surface
  ctx.fill()
  ctx.strokeStyle = theme.border
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.clip()

  const headerH = 26
  ctx.font = `600 10px ${theme.fontMono}`
  ctx.fillStyle = theme.textMuted
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText(title, rect.x + 14, rect.y + headerH / 2 + 2)

  if (badge) {
    ctx.font = `600 10px ${theme.fontMono}`
    ctx.textAlign = 'right'
    ctx.fillStyle = badge.highlight ? theme.accent : theme.textMuted
    ctx.fillText(badge.text, rect.x + rect.w - 14, rect.y + headerH / 2 + 2)
  }

  ctx.strokeStyle = theme.border
  ctx.globalAlpha = 0.55
  ctx.beginPath()
  ctx.moveTo(rect.x + 12, rect.y + headerH + 1)
  ctx.lineTo(rect.x + rect.w - 12, rect.y + headerH + 1)
  ctx.stroke()
  ctx.globalAlpha = 1

  return {
    x: rect.x + 12,
    y: rect.y + headerH + 6,
    w: Math.max(10, rect.w - 24),
    h: Math.max(10, rect.h - headerH - 16)
  }
}
