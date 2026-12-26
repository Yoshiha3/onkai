import { getTrackTypeSpec } from '@core/trackTypes'
import { PPQN, TICKS_PER_BAR, type VisualizerPreset } from '@core/types'
import { drawRoundedRect } from '../canvasUtils'
import {
  buildKeyboardLayout,
  computeKeyboardRange,
  isNoteActiveAtTick,
  type KeyboardLayout,
  type PanelRect
} from '../studioMonitorGeometry'
import type { VisualizerFrameState } from '../types'
import { beginMonitorPanel, type ResolvedMonitorTheme } from './theme'

export interface NoteFlowPrecomputedState {
  readonly activeKeyColors: ReadonlyMap<number, string>
  readonly activeSynthCount: number
  readonly getKeyboardLayout?: (innerX: number, innerW: number) => KeyboardLayout
}

interface PendingFallingNote {
  barX: number
  clippedTop: number
  barW: number
  h: number
  color: string
  isActive: boolean
}

function drawFallingNoteBar(
  ctx: CanvasRenderingContext2D,
  barX: number,
  clippedTop: number,
  barW: number,
  h: number,
  color: string,
  isActive: boolean,
  noteOpacity: number,
  surfaceColor: string
): void {
  ctx.fillStyle = color
  ctx.globalAlpha = isActive ? 1.0 : noteOpacity * 0.78
  drawRoundedRect(ctx, barX, clippedTop, barW, h, Math.min(4, barW / 2))
  ctx.fill()

  ctx.strokeStyle = surfaceColor
  ctx.globalAlpha = isActive ? 0.55 : 0.25
  ctx.lineWidth = 1
  ctx.stroke()
}

/**
 * Top-down falling notes aligned with a live-highlighted piano keyboard at the bottom.
 */
export function renderFallingNoteFlowPanel(
  ctx: CanvasRenderingContext2D,
  rect: PanelRect,
  frame: VisualizerFrameState,
  preset: VisualizerPreset,
  theme: ResolvedMonitorTheme,
  audibleIds: ReadonlySet<string>,
  precomputed?: NoteFlowPrecomputedState
): void {
  const { project, currentTick, trackColors } = frame
  const totalTicks = Math.max(TICKS_PER_BAR, project.bars * TICKS_PER_BAR)

  // Use precomputed active synth key map when supplied by StudioMonitorRenderer
  let activeKeyColors: ReadonlyMap<number, string>
  let activeSynthCount: number
  if (precomputed) {
    activeKeyColors = precomputed.activeKeyColors
    activeSynthCount = precomputed.activeSynthCount
  } else {
    const collected = new Map<number, string>()
    let count = 0
    for (const track of project.tracks) {
      if (!audibleIds.has(track.id)) continue
      if (getTrackTypeSpec(track.type).usesDrumLanes) continue
      const color = trackColors[track.colorIndex % trackColors.length] ?? theme.accent
      for (const note of track.notes) {
        if (isNoteActiveAtTick(note, currentTick)) {
          collected.set(note.pitch, color)
          count++
        }
      }
    }
    activeKeyColors = collected
    activeSynthCount = count
  }

  const inner = beginMonitorPanel(ctx, rect, theme, 'NOTE FLOW', {
    text: `${activeSynthCount} ACTIVE`,
    highlight: activeSynthCount > 0 && frame.isPlaying
  })

  const layout = precomputed?.getKeyboardLayout
    ? precomputed.getKeyboardLayout(inner.x, inner.w)
    : (() => {
        const { minPitch, maxPitch } = computeKeyboardRange(project, audibleIds)
        return buildKeyboardLayout(minPitch, maxPitch, inner.x, inner.w)
      })()

  const keyboardH = Math.max(36, Math.min(54, Math.floor(inner.h * 0.23)))
  const fallTop = inner.y
  const hitLineY = inner.y + inner.h - keyboardH
  const fallH = Math.max(24, hitLineY - fallTop)

  // 1. Subtle vertical lane guides (black-key shading + octave C dividers)
  ctx.save()
  ctx.beginPath()
  ctx.rect(inner.x, fallTop, inner.w, fallH)
  ctx.clip()

  for (const slot of layout.orderedBlack) {
    ctx.fillStyle = theme.isDark ? preset.background : theme.surfaceAlt
    ctx.globalAlpha = theme.isDark ? 0.6 : 0.45
    ctx.fillRect(slot.x, fallTop, slot.w, fallH)
  }

  for (const slot of layout.orderedWhite) {
    if (((slot.pitch % 12) + 12) % 12 === 0) {
      ctx.strokeStyle = theme.border
      ctx.globalAlpha = 0.55
      ctx.lineWidth = 0.8
      ctx.beginPath()
      ctx.moveTo(slot.x, fallTop)
      ctx.lineTo(slot.x, hitLineY)
      ctx.stroke()
    }
  }

  // 2. Scrolling horizontal beat & bar grid lines falling downward
  const visibleTicks = TICKS_PER_BAR * 2
  const pxPerTick = fallH / visibleTicks
  const startVisibleTick = currentTick
  const endVisibleTick = currentTick + visibleTicks
  const firstBeat = Math.ceil(startVisibleTick / PPQN) * PPQN

  for (let tick = firstBeat; tick <= endVisibleTick; tick += PPQN) {
    const y = hitLineY - (tick - currentTick) * pxPerTick
    const isBar = ((tick % TICKS_PER_BAR) + TICKS_PER_BAR) % TICKS_PER_BAR === 0
    ctx.strokeStyle = preset.gridColor
    ctx.globalAlpha = isBar ? 0.85 : 0.32
    ctx.lineWidth = isBar ? 1.1 : 0.75
    ctx.beginPath()
    ctx.moveTo(inner.x, y)
    ctx.lineTo(inner.x + inner.w, y)
    ctx.stroke()

    if (isBar) {
      const rawBar = Math.floor(tick / TICKS_PER_BAR)
      const wrappedBar = project.loopEnabled
        ? (((rawBar % project.bars) + project.bars) % project.bars) + 1
        : rawBar + 1
      if (project.loopEnabled || (rawBar >= 0 && rawBar < project.bars)) {
        ctx.globalAlpha = 0.75
        ctx.font = `500 9px ${theme.fontMono}`
        ctx.fillStyle = theme.textMuted
        ctx.textAlign = 'left'
        ctx.textBaseline = 'bottom'
        ctx.fillText(`B${wrappedBar}`, inner.x + 4, y - 2)
      }
    }
  }
  ctx.globalAlpha = 1

  // 3. Falling synth notes (single pass: draw white-key notes immediately, defer visible black-key notes on top)
  const loopOffsets = project.loopEnabled ? [0, totalTicks] : [0]
  const deferredBlackNotes: PendingFallingNote[] = []
  for (const track of project.tracks) {
    if (!audibleIds.has(track.id)) continue
    if (getTrackTypeSpec(track.type).usesDrumLanes) continue
    const color = trackColors[track.colorIndex % trackColors.length] ?? theme.accent

    for (const offset of loopOffsets) {
      for (const note of track.notes) {
        const nStart = note.startTick + offset
        const nEnd = nStart + note.durationTick
        if (nEnd < startVisibleTick || nStart > endVisibleTick) continue

        const slot = layout.slots.get(note.pitch)
        if (!slot) continue

        const yBottom = hitLineY - (nStart - currentTick) * pxPerTick
        const yTop = hitLineY - (nEnd - currentTick) * pxPerTick
        const clippedBottom = Math.min(hitLineY, yBottom)
        const clippedTop = Math.max(fallTop - 4, yTop)
        const h = Math.max(4, clippedBottom - clippedTop)
        const isActive = nStart <= currentTick && nEnd > currentTick

        const inset = slot.isBlack ? 0.5 : 1.2
        const barX = slot.x + inset
        const barW = Math.max(3, slot.w - inset * 2)

        if (slot.isBlack) {
          deferredBlackNotes.push({ barX, clippedTop, barW, h, color, isActive })
        } else {
          drawFallingNoteBar(
            ctx,
            barX,
            clippedTop,
            barW,
            h,
            color,
            isActive,
            preset.noteOpacity,
            theme.surface
          )
        }
      }
    }
  }
  for (const item of deferredBlackNotes) {
    drawFallingNoteBar(
      ctx,
      item.barX,
      item.clippedTop,
      item.barW,
      item.h,
      item.color,
      item.isActive,
      preset.noteOpacity,
      theme.surface
    )
  }
  ctx.globalAlpha = 1
  ctx.restore()

  // 4. Hit line right above the keyboard
  ctx.strokeStyle = theme.accent
  ctx.globalAlpha = 0.45
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(inner.x, hitLineY)
  ctx.lineTo(inner.x + inner.w, hitLineY)
  ctx.stroke()
  ctx.globalAlpha = 1

  // 5. Piano keyboard at the bottom with live key highlights
  const kbY = hitLineY + 1
  const kbH = Math.max(12, keyboardH - 1)
  const whiteKeyFill = theme.isDark
    ? theme.tokens?.['--border-strong']?.trim() || theme.surfaceAlt
    : theme.surfaceAlt
  const whiteKeyStroke = theme.isDark ? preset.background : theme.border

  for (const slot of layout.orderedWhite) {
    const hitColor = activeKeyColors.get(slot.pitch)
    const isOctaveC = ((slot.pitch % 12) + 12) % 12 === 0

    drawRoundedRect(ctx, slot.x + 0.5, kbY, Math.max(2, slot.w - 1), kbH, 3)
    ctx.fillStyle = hitColor ?? whiteKeyFill
    ctx.fill()
    ctx.strokeStyle = whiteKeyStroke
    ctx.lineWidth = 0.9
    ctx.stroke()

    if (isOctaveC && layout.whiteKeyWidth >= 14) {
      const octave = Math.floor(slot.pitch / 12) - 1
      ctx.font = `500 8px ${theme.fontMono}`
      ctx.fillStyle = hitColor
        ? theme.surface
        : theme.isDark
          ? theme.textSecondary
          : theme.textMuted
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      ctx.fillText(`C${octave}`, slot.x + slot.w / 2, kbY + kbH - 3)
    }
  }

  const blackH = kbH * 0.62
  for (const slot of layout.orderedBlack) {
    const hitColor = activeKeyColors.get(slot.pitch)
    drawRoundedRect(ctx, slot.x, kbY, Math.max(2, slot.w), blackH, 2.5)
    if (hitColor) {
      ctx.fillStyle = hitColor
      ctx.fill()
    } else if (theme.isDark) {
      ctx.fillStyle = preset.background
      ctx.fill()
      ctx.strokeStyle = theme.border
      ctx.lineWidth = 0.8
      ctx.stroke()
    } else {
      // Fill opaque surface base first so adjacent active white-key colors never bleed through
      ctx.fillStyle = theme.surface
      ctx.fill()
      ctx.fillStyle = theme.textPrimary
      ctx.globalAlpha = 0.82
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }

  ctx.restore()
}
