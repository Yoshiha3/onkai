import { getGridTickStep, isBlackKey, midiToNoteName } from '@core/musicMath'
import {
  DRUM_LANES,
  PPQN,
  TICKS_PER_BAR,
  TRACK_PALETTE_SIZE,
  type GridDivision,
  type Note,
  type Project,
  type Track
} from '@core/types'
import { drawRoundedRect } from '@visualizers/canvasUtils'
import type { ThemeTokens } from '../../themeTokens'
import {
  computeVisibleBounds,
  KEY_COL_WIDTH,
  pitchToContentY,
  RULER_HEIGHT,
  tickToContentX,
  type PianoRollMetrics,
  type VisibleBounds
} from './pianoRollGeometry'

export interface MarqueeRect {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface PianoRollRenderParams {
  ctx: CanvasRenderingContext2D
  viewW: number
  viewH: number
  scrollLeft: number
  scrollTop: number
  metrics: PianoRollMetrics
  project: Project
  track: Track
  notesToDraw: readonly Note[]
  selectedNoteIds: readonly string[]
  gridDivision: GridDivision
  playheadTick: number
  isPlaying: boolean
  marquee: MarqueeRect | null
  theme: ThemeTokens
  drumLanes?: readonly { readonly pitch: number; readonly label: string }[]
}

const ditherPatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>()

function getCheckerDitherPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (ditherPatternCache.has(ctx)) {
    return ditherPatternCache.get(ctx) ?? null
  }
  if (typeof document === 'undefined') {
    ditherPatternCache.set(ctx, null)
    return null
  }
  const tile = document.createElement('canvas')
  tile.width = 4
  tile.height = 4
  const tileCtx = tile.getContext('2d')
  if (!tileCtx) {
    ditherPatternCache.set(ctx, null)
    return null
  }
  tileCtx.fillStyle = 'rgba(0, 0, 0, 0.24)'
  tileCtx.fillRect(0, 0, 2, 2)
  tileCtx.fillRect(2, 2, 2, 2)
  const pattern = ctx.createPattern(tile, 'repeat')
  ditherPatternCache.set(ctx, pattern)
  return pattern
}

function drawPixelBevelRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  highlight: string,
  shadow: string,
  border?: string
): void {
  const rx = Math.round(x)
  const ry = Math.round(y)
  const rw = Math.max(1, Math.round(w))
  const rh = Math.max(1, Math.round(h))

  ctx.fillStyle = highlight
  ctx.fillRect(rx, ry, rw, 1)
  ctx.fillRect(rx, ry, 1, rh)

  ctx.fillStyle = shadow
  ctx.fillRect(rx, ry + rh - 1, rw, 1)
  ctx.fillRect(rx + rw - 1, ry, 1, rh)

  if (border) {
    ctx.strokeStyle = border
    ctx.lineWidth = 1
    ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(0, rw - 1), Math.max(0, rh - 1))
  }
}

function collectActivePitches(params: PianoRollRenderParams): Set<number> {
  const active = new Set<number>()
  if (!params.isPlaying) return active
  const { notesToDraw, playheadTick } = params
  for (const n of notesToDraw) {
    if (playheadTick >= n.startTick && playheadTick < n.startTick + n.durationTick) {
      active.add(n.pitch)
    }
  }
  return active
}

function isNoteVisible(note: Note, visible: VisibleBounds): boolean {
  return (
    note.pitch >= visible.minPitch &&
    note.pitch <= visible.maxPitch &&
    note.startTick + note.durationTick >= visible.startTick &&
    note.startTick <= visible.endTick
  )
}

function drawGridLines(params: PianoRollRenderParams, visible: VisibleBounds): void {
  const { ctx, viewW, viewH, scrollLeft, scrollTop, metrics, gridDivision, project, theme } = params
  const ditherPattern = theme.gridDither === 'checker' ? getCheckerDitherPattern(ctx) : null

  for (let pitch = visible.maxPitch; pitch >= visible.minPitch; pitch--) {
    const viewY = pitchToContentY(pitch, metrics) - scrollTop
    const alt = metrics.isDrum ? pitch % 2 === 1 : isBlackKey(pitch)
    if (alt) {
      ctx.fillStyle = theme.rowAlt
      ctx.fillRect(KEY_COL_WIDTH, viewY, viewW - KEY_COL_WIDTH, metrics.rowHeight)
      if (ditherPattern) {
        ctx.fillStyle = ditherPattern
        ctx.fillRect(KEY_COL_WIDTH, viewY, viewW - KEY_COL_WIDTH, metrics.rowHeight)
      }
    }
    ctx.strokeStyle = theme.lineSub
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(KEY_COL_WIDTH, viewY + metrics.rowHeight)
    ctx.lineTo(viewW, viewY + metrics.rowHeight)
    ctx.stroke()
  }

  if (theme.barShade !== 'transparent') {
    const firstBar = Math.max(0, Math.floor(visible.startTick / TICKS_PER_BAR))
    const lastBar = Math.min(project.bars - 1, Math.ceil(visible.endTick / TICKS_PER_BAR))
    const barW = TICKS_PER_BAR * metrics.pxPerTick
    ctx.fillStyle = theme.barShade
    for (let bar = firstBar; bar <= lastBar; bar++) {
      if (bar % 2 === 1) {
        const barX = tickToContentX(bar * TICKS_PER_BAR, metrics) - scrollLeft
        ctx.fillRect(barX, RULER_HEIGHT, barW, viewH - RULER_HEIGHT)
      }
    }
  }

  const step = getGridTickStep(gridDivision)
  const firstTick = Math.max(0, Math.floor(visible.startTick / step) * step)
  const lastTick = Math.min(metrics.totalTicks, Math.ceil(visible.endTick / step) * step)
  for (let tick = firstTick; tick <= lastTick; tick += step) {
    const viewX = Math.round(tickToContentX(tick, metrics) - scrollLeft) + 0.5
    const isBar = tick % TICKS_PER_BAR === 0
    const isBeat = tick % PPQN === 0
    ctx.strokeStyle = isBar ? theme.lineBar : isBeat ? theme.lineBeat : theme.lineSub
    ctx.lineWidth = isBar ? 1.25 : 1
    ctx.beginPath()
    ctx.moveTo(viewX, RULER_HEIGHT)
    ctx.lineTo(viewX, viewH)
    ctx.stroke()
  }
}

function drawGhostNotes(params: PianoRollRenderParams, visible: VisibleBounds): void {
  const { ctx, scrollLeft, scrollTop, metrics, project, track, theme } = params
  if (metrics.isDrum) return
  const ghostRadius = Math.min(3, theme.noteRadius)

  for (const other of project.tracks) {
    if (other.id === track.id || other.type !== 'synth') continue
    const ghostColor = theme.trackPalette[other.colorIndex % TRACK_PALETTE_SIZE] ?? '#888'
    ctx.save()
    ctx.fillStyle = ghostColor
    ctx.globalAlpha = 0.14
    for (const n of other.notes) {
      if (!isNoteVisible(n, visible)) continue
      const nx = tickToContentX(n.startTick, metrics) - scrollLeft + 1
      const ny = pitchToContentY(n.pitch, metrics) - scrollTop + 3
      const nw = Math.max(6, n.durationTick * metrics.pxPerTick - 2)
      const nh = metrics.rowHeight - 6
      if (ghostRadius <= 0) {
        ctx.fillRect(Math.round(nx), Math.round(ny), Math.round(nw), Math.round(nh))
      } else {
        drawRoundedRect(ctx, nx, ny, nw, nh, ghostRadius)
        ctx.fill()
      }
    }
    ctx.restore()
  }
}

function drawActiveNotes(params: PianoRollRenderParams, visible: VisibleBounds): void {
  const {
    ctx,
    scrollLeft,
    scrollTop,
    metrics,
    track,
    notesToDraw,
    selectedNoteIds,
    playheadTick,
    isPlaying,
    theme
  } = params
  const trackColor = theme.trackPalette[track.colorIndex % TRACK_PALETTE_SIZE] ?? '#3b6ea5'
  const selectedSet = new Set(selectedNoteIds)
  const usePixelBevel = theme.noteBevel === 'pixel'

  for (const n of notesToDraw) {
    if (!isNoteVisible(n, visible)) continue
    const nx = tickToContentX(n.startTick, metrics) - scrollLeft + 1
    const ny = pitchToContentY(n.pitch, metrics) - scrollTop + 2
    const nw = Math.max(10, n.durationTick * metrics.pxPerTick - 2)
    const nh = metrics.rowHeight - 4
    const isSelected = selectedSet.has(n.id)
    const isHit =
      isPlaying && playheadTick >= n.startTick && playheadTick < n.startTick + n.durationTick

    ctx.save()
    ctx.fillStyle = trackColor
    ctx.globalAlpha = isHit ? 1.0 : isSelected ? 0.96 : usePixelBevel ? 0.92 : 0.82
    if (theme.noteRadius <= 0) {
      const rx = Math.round(nx)
      const ry = Math.round(ny)
      const rw = Math.round(nw)
      const rh = Math.round(nh)
      ctx.fillRect(rx, ry, rw, rh)
      if (usePixelBevel) {
        ctx.globalAlpha = 1.0
        if (isHit) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.28)'
          ctx.fillRect(rx, ry, rw, rh)
        }
        drawPixelBevelRect(
          ctx,
          rx,
          ry,
          rw,
          rh,
          'rgba(255, 255, 255, 0.48)',
          'rgba(0, 0, 0, 0.45)',
          isSelected ? theme.textPrimary : isHit ? '#ffffff' : 'rgba(0, 0, 0, 0.65)'
        )
      } else if (isSelected) {
        ctx.strokeStyle = theme.textPrimary
        ctx.lineWidth = 1.6
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1)
      } else if (isHit) {
        ctx.strokeStyle = '#ffffff'
        ctx.globalAlpha = 0.7
        ctx.lineWidth = 1.4
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1)
      }
    } else {
      drawRoundedRect(ctx, nx, ny, nw, nh, theme.noteRadius)
      ctx.fill()

      if (isSelected) {
        ctx.strokeStyle = theme.textPrimary
        ctx.lineWidth = 1.6
        ctx.stroke()
      } else if (isHit) {
        ctx.strokeStyle = '#ffffff'
        ctx.globalAlpha = 0.7
        ctx.lineWidth = 1.4
        ctx.stroke()
      }
    }
    ctx.restore()
  }
}

function drawKeyColumn(params: PianoRollRenderParams, visible: VisibleBounds): void {
  const { ctx, viewH, scrollTop, metrics, track, theme, drumLanes } = params
  const isPixelKeys = theme.keyStyle === 'pixel'
  const activePitches = isPixelKeys ? collectActivePitches(params) : null
  const trackColor = theme.trackPalette[track.colorIndex % TRACK_PALETTE_SIZE] ?? '#3b6ea5'

  ctx.save()
  ctx.beginPath()
  ctx.rect(0, RULER_HEIGHT, KEY_COL_WIDTH, viewH - RULER_HEIGHT)
  ctx.clip()

  ctx.fillStyle = theme.surface
  ctx.fillRect(0, RULER_HEIGHT, KEY_COL_WIDTH, viewH - RULER_HEIGHT)
  ctx.textBaseline = 'middle'

  for (let pitch = visible.maxPitch; pitch >= visible.minPitch; pitch--) {
    const viewY = pitchToContentY(pitch, metrics) - scrollTop
    const isActive = activePitches?.has(pitch) ?? false

    if (metrics.isDrum) {
      const lanes = drumLanes ?? DRUM_LANES
      const lane = lanes.find((l) => l.pitch === pitch)
      if (isPixelKeys) {
        ctx.fillStyle = isActive
          ? trackColor
          : pitch % 2 === 1
            ? 'rgba(255, 255, 255, 0.05)'
            : theme.surface
        ctx.fillRect(0, viewY, KEY_COL_WIDTH - 1, metrics.rowHeight)
        drawPixelBevelRect(
          ctx,
          0,
          viewY,
          KEY_COL_WIDTH - 1,
          metrics.rowHeight,
          'rgba(255, 255, 255, 0.16)',
          'rgba(0, 0, 0, 0.45)'
        )
        ctx.fillStyle = isActive ? '#0f121c' : theme.textPrimary
        ctx.font = `700 10px ${theme.fontMono}`
      } else {
        ctx.fillStyle = theme.textPrimary
        ctx.font = `11px ${theme.fontUi}`
      }
      ctx.fillText(lane?.label ?? `Drum ${pitch}`, 10, viewY + metrics.rowHeight / 2)
    } else {
      const black = isBlackKey(pitch)
      const isC = pitch % 12 === 0
      if (isPixelKeys) {
        const keyW = KEY_COL_WIDTH - 1
        if (isActive) {
          ctx.fillStyle = trackColor
          ctx.fillRect(0, viewY, keyW, metrics.rowHeight)
          drawPixelBevelRect(
            ctx,
            0,
            viewY,
            keyW,
            metrics.rowHeight,
            'rgba(255, 255, 255, 0.55)',
            'rgba(0, 0, 0, 0.4)'
          )
          ctx.fillStyle = '#0f121c'
        } else if (black) {
          ctx.fillStyle = '#212638'
          ctx.fillRect(0, viewY, keyW, metrics.rowHeight)
          drawPixelBevelRect(ctx, 0, viewY, keyW, metrics.rowHeight, '#4d597a', '#0a0d14')
          ctx.fillStyle = '#d9e6ff'
        } else {
          ctx.fillStyle = '#d6e0f2'
          ctx.fillRect(0, viewY, keyW, metrics.rowHeight)
          drawPixelBevelRect(ctx, 0, viewY, keyW, metrics.rowHeight, '#f5faff', '#8a99b8')
          ctx.fillStyle = '#242b42'
        }
        ctx.font = isC ? `700 10px ${theme.fontMono}` : `600 9px ${theme.fontMono}`
        if (isC || !black || isActive) {
          ctx.fillText(midiToNoteName(pitch), 8, viewY + metrics.rowHeight / 2)
        }
      } else {
        if (black) {
          ctx.fillStyle = theme.rowAlt
          ctx.fillRect(0, viewY, KEY_COL_WIDTH - 1, metrics.rowHeight)
        }
        ctx.fillStyle = isC ? theme.textPrimary : theme.textMuted
        ctx.font = isC ? `600 11px ${theme.fontUi}` : `10px ${theme.fontUi}`
        if (isC || !black) {
          ctx.fillText(midiToNoteName(pitch), 10, viewY + metrics.rowHeight / 2)
        }
      }
    }

    if (!isPixelKeys) {
      ctx.strokeStyle = theme.borderSubtle
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, viewY + metrics.rowHeight)
      ctx.lineTo(KEY_COL_WIDTH, viewY + metrics.rowHeight)
      ctx.stroke()
    }
  }
  ctx.restore()

  ctx.strokeStyle = theme.borderSubtle
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(KEY_COL_WIDTH - 0.5, 0)
  ctx.lineTo(KEY_COL_WIDTH - 0.5, viewH)
  ctx.stroke()
}

function drawRuler(params: PianoRollRenderParams, visible: VisibleBounds, phViewX: number): void {
  const { ctx, viewW, scrollLeft, metrics, project, theme } = params

  ctx.fillStyle = theme.surface
  ctx.fillRect(0, 0, viewW, RULER_HEIGHT)
  ctx.strokeStyle = theme.borderSubtle
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, RULER_HEIGHT - 0.5)
  ctx.lineTo(viewW, RULER_HEIGHT - 0.5)
  ctx.stroke()

  ctx.save()
  ctx.beginPath()
  ctx.rect(KEY_COL_WIDTH, 0, viewW - KEY_COL_WIDTH, RULER_HEIGHT)
  ctx.clip()

  ctx.fillStyle = theme.textSecondary
  ctx.font = theme.keyStyle === 'pixel' ? `700 10px ${theme.fontMono}` : `11px ${theme.fontUi}`
  ctx.textBaseline = 'middle'
  const firstBar = Math.max(0, Math.floor(visible.startTick / TICKS_PER_BAR))
  const lastBar = Math.min(project.bars - 1, Math.ceil(visible.endTick / TICKS_PER_BAR))
  for (let bar = firstBar; bar <= lastBar; bar++) {
    const viewX = tickToContentX(bar * TICKS_PER_BAR, metrics) - scrollLeft
    ctx.fillText(`${bar + 1}`, viewX + 6, RULER_HEIGHT / 2)
  }

  if (phViewX >= KEY_COL_WIDTH && phViewX <= viewW) {
    ctx.fillStyle = theme.playheadColor
    if (theme.playheadCap === 'pixel') {
      const px = Math.round(phViewX)
      ctx.fillRect(px - 4, RULER_HEIGHT - 9, 8, 5)
      ctx.fillRect(px - 2, RULER_HEIGHT - 4, 4, 2)
      ctx.fillRect(px - 1, RULER_HEIGHT - 2, 2, 2)
    } else {
      ctx.beginPath()
      ctx.arc(phViewX, RULER_HEIGHT - 5, 3.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()

  // Top-left corner cap
  ctx.fillStyle = theme.surface
  ctx.fillRect(0, 0, KEY_COL_WIDTH - 1, RULER_HEIGHT - 1)
  ctx.strokeStyle = theme.borderSubtle
  ctx.beginPath()
  ctx.moveTo(KEY_COL_WIDTH - 0.5, 0)
  ctx.lineTo(KEY_COL_WIDTH - 0.5, RULER_HEIGHT)
  ctx.stroke()
}

/**
 * Virtualized 2D Canvas renderer for the Piano Roll.
 * Draws only the visible viewport slice (grid, ghost notes, active notes,
 * marquee selection, playhead, sticky keyboard/drum column, and sticky ruler).
 */
export function renderPianoRollFrame(params: PianoRollRenderParams): void {
  const { ctx, viewW, viewH, scrollLeft, scrollTop, metrics, playheadTick, marquee, theme } = params
  const visible = computeVisibleBounds(metrics, scrollLeft, scrollTop, viewW, viewH)
  const phViewX = tickToContentX(playheadTick, metrics) - scrollLeft

  ctx.fillStyle = theme.bgGrid
  ctx.fillRect(0, 0, viewW, viewH)

  ctx.save()
  ctx.beginPath()
  ctx.rect(KEY_COL_WIDTH, RULER_HEIGHT, viewW - KEY_COL_WIDTH, viewH - RULER_HEIGHT)
  ctx.clip()

  drawGridLines(params, visible)
  drawGhostNotes(params, visible)
  drawActiveNotes(params, visible)

  if (marquee) {
    const rx = Math.min(marquee.x1, marquee.x2) - scrollLeft
    const ry = Math.min(marquee.y1, marquee.y2) - scrollTop
    const rw = Math.abs(marquee.x2 - marquee.x1)
    const rh = Math.abs(marquee.y2 - marquee.y1)
    ctx.fillStyle = theme.selectionFill
    ctx.fillRect(rx, ry, rw, rh)
    ctx.strokeStyle = theme.selectionBorder
    ctx.lineWidth = 1
    ctx.strokeRect(rx + 0.5, ry + 0.5, rw, rh)
  }

  if (phViewX >= KEY_COL_WIDTH && phViewX <= viewW) {
    ctx.strokeStyle = theme.playheadColor
    if (theme.playheadCap === 'pixel') {
      const px = Math.round(phViewX)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(px, RULER_HEIGHT)
      ctx.lineTo(px, viewH)
      ctx.stroke()
    } else {
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(phViewX, RULER_HEIGHT)
      ctx.lineTo(phViewX, viewH)
      ctx.stroke()
    }
  }

  ctx.restore()

  drawKeyColumn(params, visible)
  drawRuler(params, visible, phViewX)
}
