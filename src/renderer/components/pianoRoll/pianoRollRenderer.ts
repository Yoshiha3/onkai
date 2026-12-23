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
import {
  drawNineSlice,
  EMPTY_PIANO_ROLL_TEXTURES,
  getBakedNineSliceSprite,
  getTilePattern,
  getTintedTextureSource,
  type PianoRollLoadedTexture,
  type PianoRollTextureSet
} from './pianoRollTextures'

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
  textures?: PianoRollTextureSet
  onSpritePromoted?: () => void
  drumLanes?: readonly { readonly pitch: number; readonly label: string }[]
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

function drawBakedTexture(
  ctx: CanvasRenderingContext2D,
  tex: PianoRollLoadedTexture,
  x: number,
  y: number,
  w: number,
  h: number,
  tintColor: string | null,
  pixelated: boolean,
  onPromote?: () => void
): void {
  const rx = Math.round(x)
  const ry = Math.round(y)
  const rw = Math.max(1, Math.round(w))
  const rh = Math.max(1, Math.round(h))
  const sprite = getBakedNineSliceSprite(tex, rw, rh, tintColor, pixelated, onPromote)
  if (sprite) {
    ctx.drawImage(sprite, rx, ry)
    return
  }
  const source =
    tex.tint && tintColor
      ? getTintedTextureSource(tex.image, tintColor, pixelated)
      : (tex.bitmap ?? tex.image)
  drawNineSlice(ctx, source, rx, ry, rw, rh, tex.slice, pixelated)
}

function drawGridLines(
  params: PianoRollRenderParams,
  visible: VisibleBounds,
  textures: PianoRollTextureSet
): void {
  const { ctx, viewW, viewH, scrollLeft, scrollTop, metrics, gridDivision, project, theme } = params
  const normalTile = textures.slots['pr-grid-tile']
    ? getTilePattern(ctx, textures.slots['pr-grid-tile'].image, textures.pixelated)
    : null
  const altTile = textures.slots['pr-grid-alt-tile']
    ? getTilePattern(ctx, textures.slots['pr-grid-alt-tile'].image, textures.pixelated)
    : null

  const gridW = viewW - KEY_COL_WIDTH

  if (normalTile) {
    ctx.fillStyle = normalTile
    ctx.fillRect(KEY_COL_WIDTH, RULER_HEIGHT, gridW, viewH - RULER_HEIGHT)
  }

  // Row backgrounds (alt rows)
  ctx.fillStyle = theme.rowAlt
  for (let pitch = visible.maxPitch; pitch >= visible.minPitch; pitch--) {
    const alt = metrics.isDrum ? pitch % 2 === 1 : isBlackKey(pitch)
    if (!alt) continue
    const viewY = pitchToContentY(pitch, metrics) - scrollTop
    ctx.fillRect(KEY_COL_WIDTH, viewY, gridW, metrics.rowHeight)
  }

  if (altTile) {
    ctx.fillStyle = altTile
    for (let pitch = visible.maxPitch; pitch >= visible.minPitch; pitch--) {
      const alt = metrics.isDrum ? pitch % 2 === 1 : isBlackKey(pitch)
      if (!alt) continue
      const viewY = pitchToContentY(pitch, metrics) - scrollTop
      ctx.fillRect(KEY_COL_WIDTH, viewY, gridW, metrics.rowHeight)
    }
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

  // Batched horizontal row lines + vertical sub-division lines (single stroke)
  const step = getGridTickStep(gridDivision)
  const firstTick = Math.max(0, Math.floor(visible.startTick / step) * step)
  const lastTick = Math.min(metrics.totalTicks, Math.ceil(visible.endTick / step) * step)

  ctx.strokeStyle = theme.lineSub
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let pitch = visible.maxPitch; pitch >= visible.minPitch; pitch--) {
    const lineY = Math.round(pitchToContentY(pitch, metrics) - scrollTop + metrics.rowHeight) + 0.5
    ctx.moveTo(KEY_COL_WIDTH, lineY)
    ctx.lineTo(viewW, lineY)
  }
  for (let tick = firstTick; tick <= lastTick; tick += step) {
    if (tick % TICKS_PER_BAR === 0 || tick % PPQN === 0) continue
    const viewX = Math.round(tickToContentX(tick, metrics) - scrollLeft) + 0.5
    ctx.moveTo(viewX, RULER_HEIGHT)
    ctx.lineTo(viewX, viewH)
  }
  ctx.stroke()

  // Batched beat lines
  ctx.strokeStyle = theme.lineBeat
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let tick = firstTick; tick <= lastTick; tick += step) {
    if (tick % TICKS_PER_BAR === 0 || tick % PPQN !== 0) continue
    const viewX = Math.round(tickToContentX(tick, metrics) - scrollLeft) + 0.5
    ctx.moveTo(viewX, RULER_HEIGHT)
    ctx.lineTo(viewX, viewH)
  }
  ctx.stroke()

  // Batched bar lines
  ctx.strokeStyle = theme.lineBar
  ctx.lineWidth = 1.25
  ctx.beginPath()
  for (let tick = firstTick; tick <= lastTick; tick += step) {
    if (tick % TICKS_PER_BAR !== 0) continue
    const viewX = Math.round(tickToContentX(tick, metrics) - scrollLeft) + 0.5
    ctx.moveTo(viewX, RULER_HEIGHT)
    ctx.lineTo(viewX, viewH)
  }
  ctx.stroke()
}

function drawGhostNotes(params: PianoRollRenderParams, visible: VisibleBounds): void {
  const { ctx, scrollLeft, scrollTop, metrics, project, track, theme } = params
  if (metrics.isDrum) return
  const ghostRadius = Math.min(3, theme.noteRadius)

  ctx.globalAlpha = 0.14
  for (const other of project.tracks) {
    if (other.id === track.id || other.type !== 'synth') continue
    ctx.fillStyle = theme.trackPalette[other.colorIndex % TRACK_PALETTE_SIZE] ?? '#888'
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
  }
  ctx.globalAlpha = 1
}

function drawActiveNotes(
  params: PianoRollRenderParams,
  visible: VisibleBounds,
  textures: PianoRollTextureSet
): void {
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
    theme,
    onSpritePromoted
  } = params
  const trackColor = theme.trackPalette[track.colorIndex % TRACK_PALETTE_SIZE] ?? '#3b6ea5'
  const selectedSet = selectedNoteIds.length > 0 ? new Set(selectedNoteIds) : null
  const baseTex = textures.slots['pr-note']
  const selectedTex = textures.slots['pr-note-selected']
  const hitTex = textures.slots['pr-note-hit']
  const nh = metrics.rowHeight - 4

  const prevSmoothing = ctx.imageSmoothingEnabled
  ctx.imageSmoothingEnabled = !textures.pixelated

  for (const n of notesToDraw) {
    if (!isNoteVisible(n, visible)) continue
    const nx = tickToContentX(n.startTick, metrics) - scrollLeft + 1
    const ny = pitchToContentY(n.pitch, metrics) - scrollTop + 2
    const nw = Math.max(10, n.durationTick * metrics.pxPerTick - 2)
    const isSelected = selectedSet?.has(n.id) ?? false
    const isHit =
      isPlaying && playheadTick >= n.startTick && playheadTick < n.startTick + n.durationTick

    const noteTex =
      (isHit ? hitTex : undefined) ?? (isSelected ? selectedTex : undefined) ?? baseTex
    if (noteTex) {
      ctx.globalAlpha = isHit || isSelected ? 1.0 : 0.94
      drawBakedTexture(
        ctx,
        noteTex,
        nx,
        ny,
        nw,
        nh,
        trackColor,
        textures.pixelated,
        onSpritePromoted
      )
      if (isSelected && !selectedTex) {
        ctx.globalAlpha = 1.0
        ctx.strokeStyle = theme.textPrimary
        ctx.lineWidth = 1.6
        ctx.strokeRect(
          Math.round(nx) + 0.5,
          Math.round(ny) + 0.5,
          Math.round(nw) - 1,
          Math.round(nh) - 1
        )
      } else if (isHit && !hitTex) {
        ctx.globalAlpha = 1.0
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
        ctx.fillRect(Math.round(nx), Math.round(ny), Math.round(nw), Math.round(nh))
      }
    } else if (theme.noteRadius <= 0) {
      const rx = Math.round(nx)
      const ry = Math.round(ny)
      const rw = Math.round(nw)
      const rh = Math.round(nh)
      ctx.fillStyle = trackColor
      ctx.globalAlpha = isHit ? 1.0 : isSelected ? 0.96 : 0.82
      ctx.fillRect(rx, ry, rw, rh)
      if (isSelected) {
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
      ctx.fillStyle = trackColor
      ctx.globalAlpha = isHit ? 1.0 : isSelected ? 0.96 : 0.82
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
  }

  ctx.globalAlpha = 1
  ctx.imageSmoothingEnabled = prevSmoothing
}

function drawKeyColumn(
  params: PianoRollRenderParams,
  visible: VisibleBounds,
  textures: PianoRollTextureSet
): void {
  const { ctx, viewH, scrollTop, metrics, track, theme, drumLanes, onSpritePromoted } = params
  const whiteTex = textures.slots['pr-key-white']
  const blackTex = textures.slots['pr-key-black']
  const activeTex = textures.slots['pr-key-active']
  const drumTex = textures.slots['pr-key-drum']
  const activePitches = activeTex ? collectActivePitches(params) : null
  const trackColor = theme.trackPalette[track.colorIndex % TRACK_PALETTE_SIZE] ?? '#3b6ea5'
  const keyW = KEY_COL_WIDTH - 1
  const labelFont = textures.pixelated ? theme.fontMono : theme.fontUi

  ctx.save()
  ctx.beginPath()
  ctx.rect(0, RULER_HEIGHT, KEY_COL_WIDTH, viewH - RULER_HEIGHT)
  ctx.clip()

  ctx.fillStyle = theme.surface
  ctx.fillRect(0, RULER_HEIGHT, KEY_COL_WIDTH, viewH - RULER_HEIGHT)
  ctx.textBaseline = 'middle'
  ctx.imageSmoothingEnabled = !textures.pixelated

  let lastFont = ''
  const setFont = (font: string): void => {
    if (font !== lastFont) {
      ctx.font = font
      lastFont = font
    }
  }

  let hasUntexturedRow = false

  for (let pitch = visible.maxPitch; pitch >= visible.minPitch; pitch--) {
    const viewY = pitchToContentY(pitch, metrics) - scrollTop
    const isActive = activePitches?.has(pitch) ?? false

    if (metrics.isDrum) {
      const lanes = drumLanes ?? DRUM_LANES
      const lane = lanes.find((l) => l.pitch === pitch)
      const laneTex = isActive && activeTex ? activeTex : drumTex
      if (laneTex) {
        drawBakedTexture(
          ctx,
          laneTex,
          0,
          viewY,
          keyW,
          metrics.rowHeight,
          isActive ? trackColor : null,
          textures.pixelated,
          onSpritePromoted
        )
        ctx.fillStyle = isActive ? theme.keyLabelActive : theme.textPrimary
        setFont(`700 10px ${labelFont}`)
      } else {
        hasUntexturedRow = true
        ctx.fillStyle = theme.textPrimary
        setFont(`11px ${labelFont}`)
      }
      ctx.fillText(lane?.label ?? `Drum ${pitch}`, 10, viewY + metrics.rowHeight / 2)
    } else {
      const black = isBlackKey(pitch)
      const isC = pitch % 12 === 0
      const keyTex = isActive && activeTex ? activeTex : black ? blackTex : whiteTex

      if (keyTex) {
        drawBakedTexture(
          ctx,
          keyTex,
          0,
          viewY,
          keyW,
          metrics.rowHeight,
          isActive ? trackColor : null,
          textures.pixelated,
          onSpritePromoted
        )
        ctx.fillStyle = isActive
          ? theme.keyLabelActive
          : black
            ? theme.keyLabelLight
            : theme.keyLabelDark
        setFont(isC ? `700 10px ${labelFont}` : `600 9px ${labelFont}`)
        if (isC || !black || isActive) {
          ctx.fillText(midiToNoteName(pitch), 8, viewY + metrics.rowHeight / 2)
        }
      } else {
        hasUntexturedRow = true
        if (black) {
          ctx.fillStyle = theme.rowAlt
          ctx.fillRect(0, viewY, keyW, metrics.rowHeight)
        }
        ctx.fillStyle = isC ? theme.textPrimary : theme.textMuted
        setFont(isC ? `600 11px ${labelFont}` : `10px ${labelFont}`)
        if (isC || !black) {
          ctx.fillText(midiToNoteName(pitch), 10, viewY + metrics.rowHeight / 2)
        }
      }
    }
  }

  if (hasUntexturedRow) {
    ctx.strokeStyle = theme.borderSubtle
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let pitch = visible.maxPitch; pitch >= visible.minPitch; pitch--) {
      const lineY =
        Math.round(pitchToContentY(pitch, metrics) - scrollTop + metrics.rowHeight) + 0.5
      ctx.moveTo(0, lineY)
      ctx.lineTo(KEY_COL_WIDTH, lineY)
    }
    ctx.stroke()
  }

  ctx.restore()

  ctx.strokeStyle = theme.borderSubtle
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(KEY_COL_WIDTH - 0.5, 0)
  ctx.lineTo(KEY_COL_WIDTH - 0.5, viewH)
  ctx.stroke()
}

function drawRuler(
  params: PianoRollRenderParams,
  visible: VisibleBounds,
  phViewX: number,
  textures: PianoRollTextureSet
): void {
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
  ctx.font = textures.pixelated ? `700 10px ${theme.fontMono}` : `11px ${theme.fontUi}`
  ctx.textBaseline = 'middle'
  const firstBar = Math.max(0, Math.floor(visible.startTick / TICKS_PER_BAR))
  const lastBar = Math.min(project.bars - 1, Math.ceil(visible.endTick / TICKS_PER_BAR))
  for (let bar = firstBar; bar <= lastBar; bar++) {
    const viewX = tickToContentX(bar * TICKS_PER_BAR, metrics) - scrollLeft
    ctx.fillText(`${bar + 1}`, viewX + 6, RULER_HEIGHT / 2)
  }

  if (phViewX >= KEY_COL_WIDTH && phViewX <= viewW) {
    const capTex = textures.slots['pr-playhead-cap']
    if (capTex) {
      const capW = capTex.width
      const capH = capTex.height
      ctx.imageSmoothingEnabled = !textures.pixelated
      ctx.drawImage(
        capTex.bitmap ?? capTex.image,
        Math.round(phViewX - capW / 2),
        Math.round(RULER_HEIGHT - capH),
        capW,
        capH
      )
    } else {
      ctx.fillStyle = theme.playheadColor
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
  const textures = params.textures ?? EMPTY_PIANO_ROLL_TEXTURES
  const visible = computeVisibleBounds(metrics, scrollLeft, scrollTop, viewW, viewH)
  const phViewX = tickToContentX(playheadTick, metrics) - scrollLeft

  ctx.fillStyle = theme.bgGrid
  ctx.fillRect(0, 0, viewW, viewH)

  ctx.save()
  ctx.beginPath()
  ctx.rect(KEY_COL_WIDTH, RULER_HEIGHT, viewW - KEY_COL_WIDTH, viewH - RULER_HEIGHT)
  ctx.clip()

  drawGridLines(params, visible, textures)
  drawGhostNotes(params, visible)
  drawActiveNotes(params, visible, textures)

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
    if (textures.pixelated) {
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

  drawKeyColumn(params, visible, textures)
  drawRuler(params, visible, phViewX, textures)
}
