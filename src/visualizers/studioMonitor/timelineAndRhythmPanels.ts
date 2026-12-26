import { ticksToSeconds } from '@core/musicMath'
import { BEATS_PER_BAR, DRUM_LANES, PPQN, TICKS_PER_BAR, type Track } from '@core/types'
import { drawRoundedRect } from '../canvasUtils'
import {
  buildChromaPolygonIndices,
  CIRCLE_OF_FIFTHS_LABELS,
  CIRCLE_OF_FIFTHS_PCS,
  formatTimeDisplay,
  type PanelRect
} from '../studioMonitorGeometry'
import type { VisualizerFrameState } from '../types'
import { beginMonitorPanel, truncateText, type ResolvedMonitorTheme } from './theme'

function drawChromaPolygon(
  ctx: CanvasRenderingContext2D,
  indices: readonly number[],
  vertexPos: (fifthIdx: number) => { x: number; y: number },
  color: string,
  fillAlpha: number,
  strokeAlpha: number,
  lineWidth: number
): void {
  if (indices.length < 2) return
  ctx.beginPath()
  for (let i = 0; i < indices.length; i++) {
    const pt = vertexPos(indices[i])
    if (i === 0) ctx.moveTo(pt.x, pt.y)
    else ctx.lineTo(pt.x, pt.y)
  }
  if (indices.length >= 3) {
    ctx.closePath()
    ctx.fillStyle = color
    ctx.globalAlpha = fillAlpha
    ctx.fill()
  }
  ctx.strokeStyle = color
  ctx.globalAlpha = strokeAlpha
  ctx.lineWidth = lineWidth
  ctx.stroke()
  ctx.globalAlpha = 1
}

export function renderTimelinePanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  frame: VisualizerFrameState,
  theme: ResolvedMonitorTheme
): void {
  const { project, currentTick } = frame
  const totalTicks = Math.max(TICKS_PER_BAR, project.bars * TICKS_PER_BAR)
  const clampedTick = Math.max(0, Math.min(totalTicks, currentTick))
  const currentBar = Math.min(project.bars, Math.floor(clampedTick / TICKS_PER_BAR) + 1)
  const currentBeat = Math.floor((clampedTick % TICKS_PER_BAR) / PPQN) + 1
  const elapsedSec = ticksToSeconds(clampedTick, project.bpm)
  const totalSec = ticksToSeconds(totalTicks, project.bpm)
  const progress = totalTicks > 0 ? clampedTick / totalTicks : 0

  const inner = beginMonitorPanel(ctx, rect, theme, 'TIMELINE', {
    text: project.loopEnabled ? 'LOOP ON' : 'ONE-SHOT',
    highlight: project.loopEnabled
  })

  const barStr = String(currentBar).padStart(2, '0')
  const beatStr = String(currentBeat)
  const counterSize = Math.max(20, Math.min(34, Math.floor(inner.h * 0.44)))

  ctx.font = `700 ${counterSize}px ${theme.fontMono}`
  ctx.fillStyle = theme.textPrimary
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const mainText = `${barStr}:${beatStr}`
  ctx.fillText(mainText, inner.x, inner.y)

  const mainWidth = ctx.measureText(mainText).width
  ctx.font = `500 12px ${theme.fontMono}`
  ctx.fillStyle = theme.textMuted
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(
    ` / ${String(project.bars).padStart(2, '0')} BARS`,
    inner.x + mainWidth + 4,
    inner.y + counterSize * 0.85
  )

  // 4-beat LED dots on the right
  const dotR = 4.5
  const dotGap = 15
  const dotsWidth = (BEATS_PER_BAR - 1) * dotGap
  const dotsStartX = inner.x + inner.w - dotsWidth - dotR
  const dotsY = inner.y + counterSize * 0.42
  if (dotsStartX > inner.x + mainWidth + 72) {
    for (let b = 1; b <= BEATS_PER_BAR; b++) {
      const cx = dotsStartX + (b - 1) * dotGap
      const active = b === currentBeat && frame.isPlaying
      const passed = b === currentBeat && !frame.isPlaying
      ctx.beginPath()
      ctx.arc(cx, dotsY, active ? dotR + 0.8 : dotR, 0, Math.PI * 2)
      ctx.fillStyle = active ? theme.accent : passed ? theme.textSecondary : theme.surfaceAlt
      ctx.fill()
      if (!active) {
        ctx.strokeStyle = theme.border
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }
  }

  const barY = inner.y + inner.h - 8
  const timeY = barY - 14
  ctx.font = `500 11px ${theme.fontMono}`
  ctx.fillStyle = theme.textSecondary
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(`${formatTimeDisplay(elapsedSec)} / ${formatTimeDisplay(totalSec)}`, inner.x, timeY)

  ctx.textAlign = 'right'
  ctx.fillStyle = theme.textMuted
  ctx.fillText(`${Math.round(progress * 100)}%`, inner.x + inner.w, timeY)

  drawRoundedRect(ctx, inner.x, barY, inner.w, 6, 3)
  ctx.fillStyle = theme.surfaceAlt
  ctx.fill()

  const fillW = Math.max(0, inner.w * progress)
  if (fillW > 0) {
    drawRoundedRect(ctx, inner.x, barY, Math.max(6, fillW), 6, 3)
    ctx.fillStyle = theme.accent
    ctx.fill()
  }

  ctx.restore()
}

/**
 * Displays the active bar's drum pattern per lane with a live scanline and hit glow.
 */
export function renderRhythmPanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  frame: VisualizerFrameState,
  theme: ResolvedMonitorTheme,
  drumTracks: readonly Track[],
  drumLaneGlow: ReadonlyMap<number, number>
): void {
  const currentBarIndex = Math.max(
    0,
    Math.min(frame.project.bars - 1, Math.floor(frame.currentTick / TICKS_PER_BAR))
  )
  const barStart = currentBarIndex * TICKS_PER_BAR
  const barEnd = barStart + TICKS_PER_BAR
  const barProgress = Math.max(0, Math.min(1, (frame.currentTick - barStart) / TICKS_PER_BAR))

  const laneColorMap = new Map<number, string>()
  const notesByLane = new Map<
    number,
    Array<{ startTick: number; velocity: number; color: string }>
  >()
  for (const track of drumTracks) {
    const color = frame.trackColors[track.colorIndex % frame.trackColors.length] ?? theme.accent
    for (const note of track.notes) {
      if (!laneColorMap.has(note.pitch)) {
        laneColorMap.set(note.pitch, color)
      }
      if (note.startTick >= barStart && note.startTick < barEnd) {
        let bucket = notesByLane.get(note.pitch)
        if (!bucket) {
          bucket = []
          notesByLane.set(note.pitch, bucket)
        }
        bucket.push({ startTick: note.startTick, velocity: note.velocity, color })
      }
    }
  }
  const lanes = Array.from(laneColorMap.keys())
    .sort((a, b) => a - b)
    .slice(0, 6)

  const anyHit = lanes.some((p) => (drumLaneGlow.get(p) ?? 0) > 0.25)
  const inner = beginMonitorPanel(ctx, rect, theme, 'RHYTHM', {
    text: `BAR ${currentBarIndex + 1}`,
    highlight: anyHit && frame.isPlaying
  })

  if (lanes.length === 0) {
    ctx.restore()
    return
  }

  const labelW = 28
  const trackX = inner.x + labelW + 6
  const trackW = Math.max(24, inner.w - labelW - 6)
  const rowH = Math.min(26, inner.h / lanes.length)
  const totalRowsH = rowH * lanes.length
  const startY = inner.y + (inner.h - totalRowsH) / 2

  for (let beat = 0; beat <= BEATS_PER_BAR; beat++) {
    const gx = trackX + (beat / BEATS_PER_BAR) * trackW
    ctx.strokeStyle = theme.border
    ctx.globalAlpha = beat === 0 || beat === BEATS_PER_BAR ? 0.65 : 0.4
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.moveTo(gx, startY + 2)
    ctx.lineTo(gx, startY + totalRowsH - 2)
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  for (let i = 0; i < lanes.length; i++) {
    const lanePitch = lanes[i]
    const laneColor = laneColorMap.get(lanePitch) ?? theme.accent
    const glow = drumLaneGlow.get(lanePitch) ?? 0
    const cy = startY + i * rowH + rowH / 2
    const shortLabel = DRUM_LANES[lanePitch]?.shortLabel ?? `D${lanePitch + 1}`

    const pillH = Math.min(18, rowH - 4)
    drawRoundedRect(ctx, inner.x, cy - pillH / 2, labelW, pillH, 4)
    ctx.fillStyle = glow > 0.15 ? laneColor : theme.surfaceAlt
    ctx.globalAlpha = glow > 0.15 ? 0.35 + glow * 0.65 : 1
    ctx.fill()
    ctx.globalAlpha = 1

    ctx.font = `600 9px ${theme.fontMono}`
    ctx.fillStyle = glow > 0.45 ? theme.surface : theme.textSecondary
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(shortLabel, inner.x + labelW / 2, cy + 0.5)

    ctx.strokeStyle = theme.border
    ctx.globalAlpha = 0.45
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(trackX, cy)
    ctx.lineTo(trackX + trackW, cy)
    ctx.stroke()
    ctx.globalAlpha = 1

    const laneNotes = notesByLane.get(lanePitch)
    if (laneNotes) {
      for (const item of laneNotes) {
        const ratio = (item.startTick - barStart) / TICKS_PER_BAR
        const nx = trackX + ratio * trackW
        const delta = frame.currentTick - item.startTick
        const isHitting = frame.isPlaying && delta >= 0 && delta <= PPQN * 0.3
        const passed = frame.currentTick >= item.startTick
        const dotR = isHitting ? 4.8 : 2.8 + item.velocity * 1.1

        if (isHitting) {
          ctx.beginPath()
          ctx.arc(nx, cy, dotR + 3.5, 0, Math.PI * 2)
          ctx.fillStyle = item.color
          ctx.globalAlpha = 0.28
          ctx.fill()
        }

        ctx.beginPath()
        ctx.arc(nx, cy, dotR, 0, Math.PI * 2)
        ctx.fillStyle = item.color
        ctx.globalAlpha = isHitting ? 1 : passed ? 0.85 : 0.42
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
  }

  const scanX = trackX + barProgress * trackW
  ctx.strokeStyle = theme.accent
  ctx.globalAlpha = 0.7
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(scanX, startY)
  ctx.lineTo(scanX, startY + totalRowsH)
  ctx.stroke()
  ctx.globalAlpha = 1

  ctx.restore()
}

/**
 * Circle-of-Fifths 12-tone harmonic polygon visualizer.
 * Connects 2+ sounding (and softly trailing) synth pitch classes into geometric shapes.
 */
export function renderChromaPolygonPanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  frame: VisualizerFrameState,
  theme: ResolvedMonitorTheme,
  chromaEnergy: readonly number[],
  chromaColors: readonly (string | null)[],
  liveChromaPcs: ReadonlySet<number>,
  isWide: boolean
): void {
  const chromaColor = theme.chromaAccent
  const inner = beginMonitorPanel(ctx, rect, theme, 'CHROMA', {
    text: 'FIFTHS',
    highlight: frame.isPlaying && liveChromaPcs.size > 0
  })

  const cx = inner.x + inner.w / 2
  const cy = inner.y + inner.h / 2
  const minDim = Math.min(inner.w, inner.h)
  const labelMargin = Math.max(12, Math.min(16, minDim * 0.1))
  const ringR = Math.max(18, minDim * 0.5 - labelMargin - 4)
  const labelR = ringR + Math.max(9, labelMargin * 0.72)

  const vertexPos = (fifthIdx: number): { x: number; y: number } => {
    const angle = (fifthIdx / 12) * Math.PI * 2 - Math.PI / 2
    return {
      x: cx + Math.cos(angle) * ringR,
      y: cy + Math.sin(angle) * ringR
    }
  }

  // 1. Reference ring
  ctx.strokeStyle = theme.border
  ctx.globalAlpha = 0.55
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(cx, cy, ringR, 0, Math.PI * 2)
  ctx.stroke()
  ctx.globalAlpha = 1

  // 2. Trailing harmonic polygon (decaying notes > 0.16) & live polygon (2+ active tones)
  const trailingPcs: number[] = []
  for (let pc = 0; pc < 12; pc++) {
    if (chromaEnergy[pc] > 0.16) trailingPcs.push(pc)
  }
  drawChromaPolygon(
    ctx,
    buildChromaPolygonIndices(trailingPcs),
    vertexPos,
    chromaColor,
    0.11,
    0.34,
    1.2
  )

  const liveIndices = buildChromaPolygonIndices(Array.from(liveChromaPcs))
  drawChromaPolygon(ctx, liveIndices, vertexPos, chromaColor, 0.22, 0.92, 1.8)

  // 3. Twelve pitch-class nodes & labels around the Circle of Fifths
  const fontSize = Math.max(7.5, Math.min(10, minDim * 0.068))
  for (let i = 0; i < 12; i++) {
    const pc = CIRCLE_OF_FIFTHS_PCS[i]
    const energy = chromaEnergy[pc]
    const isLive = liveChromaPcs.has(pc)
    const pt = vertexPos(i)
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2
    const lx = cx + Math.cos(angle) * labelR
    const ly = cy + Math.sin(angle) * labelR
    const nodeColor = chromaColors[pc] ?? theme.accent

    if (energy > 0.08) {
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, (isLive ? 6.5 : 4.8) * Math.min(1, 0.55 + energy * 0.5), 0, Math.PI * 2)
      ctx.fillStyle = nodeColor
      ctx.globalAlpha = energy * 0.28
      ctx.fill()
    }

    ctx.beginPath()
    ctx.arc(pt.x, pt.y, isLive ? 3.8 : energy > 0.08 ? 2.9 : 2.1, 0, Math.PI * 2)
    ctx.fillStyle = energy > 0.08 ? nodeColor : theme.surfaceAlt
    ctx.globalAlpha = energy > 0.08 ? 0.45 + energy * 0.55 : 1
    ctx.fill()
    if (energy <= 0.08) {
      ctx.strokeStyle = theme.border
      ctx.lineWidth = 0.9
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    ctx.font = `${isLive ? 700 : 500} ${fontSize}px ${theme.fontMono}`
    ctx.fillStyle = isLive
      ? theme.textPrimary
      : energy > 0.16
        ? theme.textSecondary
        : theme.textMuted
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(CIRCLE_OF_FIFTHS_LABELS[i], lx, ly)
  }

  // 4. Wide-mode side readouts (active tone list on left, 12-tone activity bars on right)
  if (isWide && inner.w > inner.h * 1.55) {
    const sideW = Math.max(44, (inner.w - (labelR * 2 + 28)) / 2)
    if (sideW >= 48) {
      const leftX = inner.x + 4
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.font = `600 9px ${theme.fontMono}`
      ctx.fillStyle = theme.textMuted
      ctx.fillText('TONES', leftX, cy - 16)

      const toneNames =
        liveIndices.length > 0
          ? liveIndices.map((idx) => CIRCLE_OF_FIFTHS_LABELS[idx]).join(' · ')
          : '—'
      ctx.font = `600 11px ${theme.fontMono}`
      ctx.fillStyle = liveIndices.length > 0 ? theme.textPrimary : theme.textMuted
      ctx.fillText(truncateText(ctx, toneNames, sideW - 4), leftX, cy + 2)

      ctx.font = `500 9px ${theme.fontMono}`
      ctx.fillStyle = frame.isPlaying && liveIndices.length > 0 ? theme.accent : theme.textMuted
      ctx.fillText(`${liveIndices.length} ACTIVE`, leftX, cy + 18)

      const rightX = inner.x + inner.w - sideW + 4
      const barAreaW = Math.max(36, sideW - 8)
      const barHMax = Math.min(48, inner.h * 0.45)
      const barBaseY = cy + barHMax / 2
      const barGap = 2
      const barW = Math.max(1.5, (barAreaW - barGap * 11) / 12)
      for (let i = 0; i < 12; i++) {
        const pc = CIRCLE_OF_FIFTHS_PCS[i]
        const e = chromaEnergy[pc]
        const bh = Math.max(2, e * barHMax)
        const bx = rightX + i * (barW + barGap)
        ctx.fillStyle = e > 0.08 ? (chromaColors[pc] ?? theme.accent) : theme.border
        ctx.globalAlpha = e > 0.08 ? 0.5 + e * 0.5 : 0.45
        drawRoundedRect(ctx, bx, barBaseY - bh, barW, bh, 1)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }
  }

  ctx.restore()
}
