import { drawRoundedRect } from '../canvasUtils'
import { findZeroCrossingIndex, SPECTRUM_BANDS, type PanelRect } from '../studioMonitorGeometry'
import type { VisualizerFrameState } from '../types'
import { beginMonitorPanel, truncateText, type ResolvedMonitorTheme } from './theme'

export function renderSpectrumPanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  theme: ResolvedMonitorTheme,
  smoothedBands: readonly number[],
  peakBands: readonly number[]
): void {
  const inner = beginMonitorPanel(ctx, rect, theme, 'SPECTRUM', { text: `${SPECTRUM_BANDS} BAND` })
  const labelH = 14
  const plotH = Math.max(16, inner.h - labelH)
  const baseY = inner.y + plotH

  ctx.strokeStyle = theme.border
  ctx.globalAlpha = 0.4
  ctx.lineWidth = 0.75
  for (let i = 1; i <= 3; i++) {
    const y = inner.y + (plotH * i) / 4
    ctx.beginPath()
    ctx.moveTo(inner.x, y)
    ctx.lineTo(inner.x + inner.w, y)
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  const gap = Math.max(2, Math.min(4, inner.w / (SPECTRUM_BANDS * 4.5)))
  const barW = Math.max(2, (inner.w - gap * (SPECTRUM_BANDS - 1)) / SPECTRUM_BANDS)

  for (let i = 0; i < SPECTRUM_BANDS; i++) {
    const x = inner.x + i * (barW + gap)
    const val = smoothedBands[i]
    const peak = peakBands[i]
    const barH = Math.max(2, val * plotH)

    ctx.fillStyle = theme.accent
    ctx.globalAlpha = 0.45 + val * 0.55
    drawRoundedRect(ctx, x, baseY - barH, barW, barH, Math.min(3, barW / 2))
    ctx.fill()

    if (peak > 0.02) {
      const peakY = baseY - peak * plotH
      ctx.globalAlpha = 0.9
      ctx.fillStyle = theme.textPrimary
      ctx.fillRect(x, Math.max(inner.y, peakY - 2), barW, 2)
    }
  }
  ctx.globalAlpha = 1

  const freqLabels = ['60', '250', '1k', '4k', '12k']
  ctx.font = `500 9px ${theme.fontMono}`
  ctx.fillStyle = theme.textMuted
  ctx.textBaseline = 'bottom'
  for (let i = 0; i < freqLabels.length; i++) {
    const t = i / (freqLabels.length - 1)
    const x = inner.x + t * inner.w
    ctx.textAlign = i === 0 ? 'left' : i === freqLabels.length - 1 ? 'right' : 'center'
    ctx.fillText(freqLabels[i], x, inner.y + inner.h)
  }

  ctx.restore()
}

export function renderOscilloscopePanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  frame: VisualizerFrameState,
  theme: ResolvedMonitorTheme,
  rms: number
): void {
  const inner = beginMonitorPanel(ctx, rect, theme, 'OSCILLOSCOPE', {
    text: `LVL ${String(Math.round(rms * 100)).padStart(2, '0')}%`,
    highlight: rms > 0.08
  })

  const midY = inner.y + inner.h / 2
  const amp = inner.h * 0.44

  ctx.strokeStyle = theme.border
  ctx.globalAlpha = 0.45
  ctx.lineWidth = 0.75
  ctx.beginPath()
  ctx.moveTo(inner.x, midY)
  ctx.lineTo(inner.x + inner.w, midY)
  ctx.moveTo(inner.x + inner.w * 0.5, inner.y)
  ctx.lineTo(inner.x + inner.w * 0.5, inner.y + inner.h)
  ctx.stroke()
  ctx.globalAlpha = 1

  const wf = frame.waveform
  if (wf.length > 1) {
    const waveColor = theme.waveAccent
    const startIdx = findZeroCrossingIndex(wf)
    const sampleCount = Math.max(2, Math.floor(wf.length * 0.5))
    const stepX = inner.w / (sampleCount - 1)

    ctx.beginPath()
    ctx.moveTo(inner.x, midY)
    for (let i = 0; i < sampleCount; i++) {
      const idx = Math.min(wf.length - 1, startIdx + i)
      const v = (wf[idx] - 128) / 128
      ctx.lineTo(inner.x + i * stepX, midY + v * amp)
    }
    ctx.lineTo(inner.x + inner.w, midY)
    ctx.closePath()
    ctx.fillStyle = waveColor
    ctx.globalAlpha = 0.14
    ctx.fill()

    ctx.beginPath()
    for (let i = 0; i < sampleCount; i++) {
      const idx = Math.min(wf.length - 1, startIdx + i)
      const v = (wf[idx] - 128) / 128
      const x = inner.x + i * stepX
      const y = midY + v * amp
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = waveColor
    ctx.globalAlpha = 0.95
    ctx.lineWidth = 1.8
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  ctx.restore()
}

export function renderTracksPanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  frame: VisualizerFrameState,
  theme: ResolvedMonitorTheme,
  audibleIds: ReadonlySet<string>,
  trackLevels: ReadonlyMap<string, number>
): void {
  const { tracks } = frame.project
  const inner = beginMonitorPanel(ctx, rect, theme, 'TRACKS', {
    text: `${audibleIds.size}/${tracks.length}`
  })

  if (tracks.length === 0) {
    ctx.font = `500 11px ${theme.fontUi}`
    ctx.fillStyle = theme.textMuted
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('No tracks', inner.x + inner.w / 2, inner.y + inner.h / 2)
    ctx.restore()
    return
  }

  const rowHeight = 24
  const maxVisible = Math.max(1, Math.floor(inner.h / rowHeight))
  const visibleTracks = tracks.slice(0, maxVisible)
  const meterW = Math.max(44, Math.min(84, inner.w * 0.36))
  const nameMaxW = Math.max(36, inner.w - meterW - 34)

  for (let i = 0; i < visibleTracks.length; i++) {
    const track = visibleTracks[i]
    const y = inner.y + i * rowHeight + rowHeight / 2
    const audible = audibleIds.has(track.id)
    const color = frame.trackColors[track.colorIndex % frame.trackColors.length] ?? theme.accent
    const level = trackLevels.get(track.id) ?? 0

    ctx.beginPath()
    ctx.arc(inner.x + 5, y, 4, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.globalAlpha = audible ? 1 : 0.3
    ctx.fill()

    ctx.font = `500 11px ${theme.fontUi}`
    ctx.fillStyle = audible ? theme.textPrimary : theme.textMuted
    ctx.globalAlpha = 1
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(truncateText(ctx, track.name, nameMaxW), inner.x + 15, y)

    const meterX = inner.x + inner.w - meterW
    if (track.muted) {
      ctx.font = `600 9px ${theme.fontMono}`
      ctx.fillStyle = theme.textMuted
      ctx.textAlign = 'right'
      ctx.fillText('MUTE', inner.x + inner.w, y)
    } else {
      drawRoundedRect(ctx, meterX, y - 3.5, meterW, 7, 3.5)
      ctx.fillStyle = theme.surfaceAlt
      ctx.fill()

      if (level > 0.01) {
        drawRoundedRect(ctx, meterX, y - 3.5, Math.max(6, meterW * Math.min(1, level)), 7, 3.5)
        ctx.fillStyle = color
        ctx.fill()
      }
    }
  }

  if (tracks.length > maxVisible) {
    ctx.font = `500 9px ${theme.fontMono}`
    ctx.fillStyle = theme.textMuted
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    ctx.fillText(`+${tracks.length - maxVisible} more`, inner.x + inner.w, inner.y + inner.h)
  }

  ctx.restore()
}
