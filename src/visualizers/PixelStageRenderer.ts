import { getAudibleTrackIds } from '@core/musicMath'
import { getTrackTypeSpec } from '@core/trackTypes'
import { PPQN, TICKS_PER_BAR, type VisualizerPreset } from '@core/types'
import { computeDrumLaneCount, pitchToVisualYRatio } from './canvasUtils'
import { truncateText } from './studioMonitor/theme'
import {
  computeSpectrumBands,
  findZeroCrossingIndex,
  type PanelRect
} from './studioMonitorGeometry'
import type { VisualizerFrameState, VisualizerRenderer } from './types'

const HUD_BAR_HEIGHT = 58
const STAGE_PAD = 16
const PANEL_GAP = 12
const SPECTRUM_BANDS = 20
const TRACK_LED_SEGMENTS = 8
const SPARK_LIFETIME_MS = 460
const PEAK_HOLD_DECAY_PER_SEC = 0.72
const TRACK_LEVEL_DECAY_PER_SEC = 2.8

const CHECKER_TILE_SIZE = 16
const CHECKER_ALT_COLOR = '#525761'
const SCANLINE_COLOR = 'rgba(0, 0, 0, 0.1)'

const checkerPatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>()
const scanlinePatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>()

function getCheckerPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (checkerPatternCache.has(ctx)) {
    return checkerPatternCache.get(ctx) ?? null
  }
  if (typeof document === 'undefined' || typeof ctx.createPattern !== 'function') {
    checkerPatternCache.set(ctx, null)
    return null
  }
  const tile = document.createElement('canvas')
  tile.width = CHECKER_TILE_SIZE * 2
  tile.height = CHECKER_TILE_SIZE * 2
  const tctx = tile.getContext('2d')
  if (!tctx) {
    checkerPatternCache.set(ctx, null)
    return null
  }
  tctx.fillStyle = CHECKER_ALT_COLOR
  tctx.fillRect(0, 0, CHECKER_TILE_SIZE, CHECKER_TILE_SIZE)
  tctx.fillRect(CHECKER_TILE_SIZE, CHECKER_TILE_SIZE, CHECKER_TILE_SIZE, CHECKER_TILE_SIZE)
  const pattern = ctx.createPattern(tile, 'repeat')
  checkerPatternCache.set(ctx, pattern)
  return pattern
}

function getScanlinePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (scanlinePatternCache.has(ctx)) {
    return scanlinePatternCache.get(ctx) ?? null
  }
  if (typeof document === 'undefined' || typeof ctx.createPattern !== 'function') {
    scanlinePatternCache.set(ctx, null)
    return null
  }
  const tile = document.createElement('canvas')
  tile.width = 4
  tile.height = 4
  const tctx = tile.getContext('2d')
  if (!tctx) {
    scanlinePatternCache.set(ctx, null)
    return null
  }
  tctx.fillStyle = SCANLINE_COLOR
  tctx.fillRect(0, 0, 4, 2)
  const pattern = ctx.createPattern(tile, 'repeat')
  scanlinePatternCache.set(ctx, pattern)
  return pattern
}

const SPARK_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, -1],
  [0, 1],
  [0.75, -0.75],
  [-0.75, -0.75],
  [0.75, 0.75],
  [-0.75, 0.75]
]

function snap2(value: number): number {
  return Math.round(value / 2) * 2
}

interface PixelPalette {
  stageBg: string
  panelBg: string
  panelHi: string
  panelLo: string
  border: string
  screenBg: string
  screenHi: string
  screenLo: string
  gridLine: string
  textPrimary: string
  textMuted: string
  accent: string
  playhead: string
  fontMono: string
}

function resolvePalette(frame: VisualizerFrameState, preset: VisualizerPreset): PixelPalette {
  const t = frame.theme
  return {
    stageBg: '#4a4e57',
    panelBg: t?.surface ?? '#565b66',
    panelHi: '#828999',
    panelLo: '#373a42',
    border: '#1e2028',
    screenBg: preset.background || '#262932',
    screenHi: '#838a9c',
    screenLo: '#14161c',
    gridLine: preset.gridColor || '#3b3f4a',
    textPrimary: t?.textPrimary ?? '#f5f7fa',
    textMuted: t?.textMuted ?? '#b2b8c7',
    accent: preset.waveColor || t?.accent || '#38e8ff',
    playhead: '#ff4265',
    fontMono: t?.fontMono ?? 'ui-monospace, SFMono-Regular, Menlo, monospace'
  }
}

function drawRaisedPanel(ctx: CanvasRenderingContext2D, r: PanelRect, pal: PixelPalette): void {
  const x = snap2(r.x)
  const y = snap2(r.y)
  const w = Math.max(8, snap2(r.w))
  const h = Math.max(8, snap2(r.h))

  ctx.fillStyle = pal.border
  ctx.fillRect(x, y, w, h)

  ctx.fillStyle = pal.panelBg
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4)

  // 2px top/left highlight
  ctx.fillStyle = pal.panelHi
  ctx.fillRect(x + 2, y + 2, w - 6, 2)
  ctx.fillRect(x + 2, y + 2, 2, h - 6)

  // 2px bottom/right shadow
  ctx.fillStyle = pal.panelLo
  ctx.fillRect(x + 4, y + h - 4, w - 6, 2)
  ctx.fillRect(x + w - 4, y + 4, 2, h - 6)
}

function drawRecessedScreen(ctx: CanvasRenderingContext2D, r: PanelRect, pal: PixelPalette): void {
  const x = snap2(r.x)
  const y = snap2(r.y)
  const w = Math.max(8, snap2(r.w))
  const h = Math.max(8, snap2(r.h))

  ctx.fillStyle = pal.border
  ctx.fillRect(x, y, w, h)

  ctx.fillStyle = pal.screenBg
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4)

  // 2px inset top/left shadow
  ctx.fillStyle = pal.screenLo
  ctx.fillRect(x + 2, y + 2, w - 4, 2)
  ctx.fillRect(x + 2, y + 2, 2, h - 4)

  // 2px bottom/right subtle rim
  ctx.fillStyle = pal.screenHi
  ctx.fillRect(x + 4, y + h - 4, w - 6, 2)
  ctx.fillRect(x + w - 4, y + 4, 2, h - 6)
}

function drawPixelNoteBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  active: boolean
): void {
  const rx = snap2(x)
  const ry = snap2(y)
  const rw = Math.max(6, snap2(w))
  const rh = Math.max(6, snap2(h))

  // Dark pixel outline
  ctx.fillStyle = '#181a22'
  ctx.fillRect(rx, ry, rw, rh)

  // Core vivid fill
  ctx.fillStyle = color
  ctx.fillRect(rx + 2, ry + 2, Math.max(2, rw - 4), Math.max(2, rh - 4))

  // Top 2px specular rim
  ctx.fillStyle = active ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.34)'
  ctx.fillRect(rx + 2, ry + 2, Math.max(2, rw - 4), 2)

  // Bottom 2px shadow rim
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)'
  ctx.fillRect(rx + 2, ry + rh - 4, Math.max(2, rw - 4), 2)

  if (active) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(rx, ry, rw, 2)
    ctx.fillRect(rx, ry + rh - 2, rw, 2)
    ctx.fillRect(rx, ry, 2, rh)
    ctx.fillRect(rx + rw - 2, ry, 2, rh)
  }
}

export interface PixelStageLayout {
  noteFlow: PanelRect
  scope: PanelRect
  spectrum: PanelRect
  channels: PanelRect
}

export function computePixelStageLayout(width: number, height: number): PixelStageLayout {
  const innerX = STAGE_PAD
  const innerY = HUD_BAR_HEIGHT + 12
  const innerW = Math.max(320, width - STAGE_PAD * 2)
  const innerH = Math.max(220, height - innerY - STAGE_PAD)

  const bottomH = snap2(Math.max(132, Math.min(210, innerH * 0.34)))
  const topH = Math.max(100, snap2(innerH - bottomH - PANEL_GAP))
  const bottomY = innerY + topH + PANEL_GAP

  const scopeW = snap2(innerW * 0.32)
  const spectrumW = snap2(innerW * 0.38)
  const channelsW = Math.max(140, innerW - scopeW - spectrumW - PANEL_GAP * 2)

  return {
    noteFlow: { x: innerX, y: innerY, w: innerW, h: topH },
    scope: { x: innerX, y: bottomY, w: scopeW, h: bottomH },
    spectrum: { x: innerX + scopeW + PANEL_GAP, y: bottomY, w: spectrumW, h: bottomH },
    channels: {
      x: innerX + scopeW + spectrumW + PANEL_GAP * 2,
      y: bottomY,
      w: channelsW,
      h: bottomH
    }
  }
}

/**
 * 8-Bit retro console visualizer rendered on a crisp 2px pixel grid.
 * Features scrolling beveled pixel notes with hit sparks, a 2px-quantized
 * oscilloscope, peak-hold LED spectrum bars, and per-track activity meters.
 */
export class PixelStageRenderer implements VisualizerRenderer {
  private readonly peakHolds = new Float32Array(SPECTRUM_BANDS)
  private readonly trackLevels = new Map<string, number>()
  private lastNowMs = 0

  render(
    ctx: CanvasRenderingContext2D,
    frame: VisualizerFrameState,
    preset: VisualizerPreset
  ): void {
    const { width, height, nowMs } = frame
    const dtSec =
      this.lastNowMs > 0 ? Math.max(0, Math.min(0.1, (nowMs - this.lastNowMs) / 1000)) : 1 / 60
    this.lastNowMs = nowMs

    const pal = resolvePalette(frame, preset)
    const layout = computePixelStageLayout(width, height)
    const audibleIds = getAudibleTrackIds(frame.project.tracks)

    // 1. Retro gray backdrop + subtle 16px checkerboard (pattern-cached on real Canvas2D)
    ctx.fillStyle = pal.stageBg
    ctx.fillRect(0, 0, width, height)
    const checkerPattern = getCheckerPattern(ctx)
    if (checkerPattern) {
      ctx.save()
      ctx.translate(0, HUD_BAR_HEIGHT)
      ctx.fillStyle = checkerPattern
      ctx.fillRect(0, 0, width, Math.max(0, height - HUD_BAR_HEIGHT))
      ctx.restore()
    } else {
      ctx.fillStyle = CHECKER_ALT_COLOR
      for (let y = HUD_BAR_HEIGHT; y < height; y += CHECKER_TILE_SIZE) {
        const startX =
          (Math.floor((y - HUD_BAR_HEIGHT) / CHECKER_TILE_SIZE) % 2) * CHECKER_TILE_SIZE
        for (let x = startX; x < width; x += CHECKER_TILE_SIZE * 2) {
          ctx.fillRect(x, y, CHECKER_TILE_SIZE, CHECKER_TILE_SIZE)
        }
      }
    }

    // 2. Top retro console bar behind Stage Mode HUD
    ctx.fillStyle = pal.panelBg
    ctx.fillRect(0, 0, width, HUD_BAR_HEIGHT)
    ctx.fillStyle = pal.panelLo
    ctx.fillRect(0, HUD_BAR_HEIGHT - 4, width, 2)
    ctx.fillStyle = pal.border
    ctx.fillRect(0, HUD_BAR_HEIGHT - 2, width, 2)

    // 3. Collect active tracks & update LED decay
    const activeTrackIds = this.updateTrackLevels(frame, audibleIds, dtSec)

    // 4. Panels
    this.renderNoteFlowPanel(ctx, layout.noteFlow, frame, preset, pal, audibleIds)
    this.renderScopePanel(ctx, layout.scope, frame, preset, pal)
    this.renderSpectrumPanel(ctx, layout.spectrum, frame, pal, dtSec)
    this.renderChannelsPanel(ctx, layout.channels, frame, pal, audibleIds, activeTrackIds)
  }

  private updateTrackLevels(
    frame: VisualizerFrameState,
    audibleIds: ReadonlySet<string>,
    dtSec: number
  ): Set<string> {
    const { project, currentTick, isPlaying } = frame
    const activeTracks = new Set<string>()
    const decay = dtSec * TRACK_LEVEL_DECAY_PER_SEC

    for (const [id, level] of this.trackLevels) {
      const next = Math.max(0, level - decay)
      if (next <= 0.001) {
        this.trackLevels.delete(id)
      } else {
        this.trackLevels.set(id, next)
      }
    }

    if (!isPlaying) return activeTracks

    for (const track of project.tracks) {
      if (!audibleIds.has(track.id)) continue
      for (const note of track.notes) {
        if (currentTick >= note.startTick && currentTick < note.startTick + note.durationTick) {
          activeTracks.add(track.id)
          const level = Math.min(1, Math.max(0.45, note.velocity * track.volume))
          const prev = this.trackLevels.get(track.id) ?? 0
          if (level > prev) {
            this.trackLevels.set(track.id, level)
          }
          break
        }
      }
    }
    return activeTracks
  }

  private drawPanelHeader(
    ctx: CanvasRenderingContext2D,
    panel: PanelRect,
    label: string,
    rightText: string,
    pal: PixelPalette
  ): PanelRect {
    const headerH = 22
    ctx.fillStyle = pal.textPrimary
    ctx.font = `11px ${pal.fontMono}`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillText(label, snap2(panel.x) + 10, snap2(panel.y) + 13)

    if (rightText) {
      ctx.fillStyle = pal.textMuted
      ctx.textAlign = 'right'
      ctx.fillText(rightText, snap2(panel.x + panel.w) - 10, snap2(panel.y) + 13)
      ctx.textAlign = 'left'
    }

    return {
      x: panel.x + 8,
      y: panel.y + headerH + 2,
      w: Math.max(16, panel.w - 16),
      h: Math.max(16, panel.h - headerH - 10)
    }
  }

  private renderNoteFlowPanel(
    ctx: CanvasRenderingContext2D,
    panel: PanelRect,
    frame: VisualizerFrameState,
    preset: VisualizerPreset,
    pal: PixelPalette,
    audibleIds: ReadonlySet<string>
  ): void {
    const { currentTick, project, trackColors, ripples, nowMs, isPlaying } = frame
    const totalTicks = Math.max(TICKS_PER_BAR, project.bars * TICKS_PER_BAR)
    const barNum = Math.floor(currentTick / TICKS_PER_BAR) + 1
    const beatNum = Math.floor((currentTick % TICKS_PER_BAR) / PPQN) + 1
    const counter = `BAR ${String(barNum).padStart(2, '0')} : ${String(beatNum).padStart(2, '0')} / ${String(project.bars).padStart(2, '0')}`

    drawRaisedPanel(ctx, panel, pal)
    const screen = this.drawPanelHeader(ctx, panel, 'NOTE FLOW', counter, pal)
    drawRecessedScreen(ctx, screen, pal)

    const innerX = snap2(screen.x) + 4
    const innerY = snap2(screen.y) + 4
    const innerW = Math.max(8, snap2(screen.w) - 8)
    const innerH = Math.max(8, snap2(screen.h) - 8)

    ctx.save()
    ctx.beginPath()
    ctx.rect(innerX, innerY, innerW, innerH)
    ctx.clip()

    // Subtle 4px CRT scanline texture (pattern-cached on real Canvas2D)
    const scanlinePattern = getScanlinePattern(ctx)
    if (scanlinePattern) {
      ctx.save()
      ctx.translate(innerX, innerY)
      ctx.fillStyle = scanlinePattern
      ctx.fillRect(0, 0, innerW, innerH)
      ctx.restore()
    } else {
      ctx.fillStyle = SCANLINE_COLOR
      for (let y = innerY; y < innerY + innerH; y += 4) {
        ctx.fillRect(innerX, y, innerW, 2)
      }
    }

    const playheadX = snap2(innerX + innerW * 0.26)
    const visibleTicks = TICKS_PER_BAR * 2
    const pxPerTick = innerW / visibleTicks
    const startVisibleTick = currentTick - (playheadX - innerX) / pxPerTick
    const endVisibleTick = currentTick + (innerX + innerW - playheadX) / pxPerTick
    const firstBeat = Math.floor(startVisibleTick / PPQN) * PPQN

    // Scrolling vertical beat & bar grid lines
    for (let tick = firstBeat; tick <= endVisibleTick; tick += PPQN) {
      const gx = snap2(playheadX + (tick - currentTick) * pxPerTick)
      const isBar = ((tick % TICKS_PER_BAR) + TICKS_PER_BAR) % TICKS_PER_BAR === 0
      ctx.fillStyle = isBar ? pal.gridLine : 'rgba(108, 115, 133, 0.22)'
      ctx.fillRect(gx, innerY, isBar ? 2 : 1, innerH)
      if (isBar) {
        const wrappedBar =
          (((Math.floor(tick / TICKS_PER_BAR) % project.bars) + project.bars) % project.bars) + 1
        ctx.fillStyle = pal.textMuted
        ctx.font = `10px ${pal.fontMono}`
        ctx.textBaseline = 'top'
        ctx.textAlign = 'left'
        ctx.fillText(`${wrappedBar}`, gx + 6, innerY + 4)
      }
    }

    // Playhead vertical line + chunky pixel cap
    ctx.fillStyle = 'rgba(255, 66, 101, 0.16)'
    ctx.fillRect(playheadX - 2, innerY, 6, innerH)
    ctx.fillStyle = pal.playhead
    ctx.fillRect(playheadX, innerY, 2, innerH)
    ctx.fillRect(playheadX - 4, innerY, 10, 4)
    ctx.fillRect(playheadX - 2, innerY + 4, 6, 2)

    // Flowing 2px beveled notes
    const padTop = innerY + 20
    const padBottom = innerY + innerH - 14
    const usableH = Math.max(16, padBottom - padTop)
    const loopOffsets = project.loopEnabled ? [-totalTicks, 0, totalTicks] : [0]

    for (const track of project.tracks) {
      if (!audibleIds.has(track.id)) continue
      const color = trackColors[track.colorIndex % trackColors.length] ?? pal.accent
      const isDrum = getTrackTypeSpec(track.type).usesDrumLanes
      const drumLaneCount = isDrum ? computeDrumLaneCount(track.notes) : undefined

      for (const offset of loopOffsets) {
        for (const note of track.notes) {
          const nStart = note.startTick + offset
          const nEnd = nStart + note.durationTick
          if (nEnd < startVisibleTick || nStart > endVisibleTick) continue

          const nx = playheadX + (nStart - currentTick) * pxPerTick
          const nw = Math.max(8, note.durationTick * pxPerTick)
          const yRatio = pitchToVisualYRatio(note.pitch, isDrum, drumLaneCount)
          const ny = padTop + yRatio * usableH
          const nh = isDrum ? 10 : 14
          const isActive = isPlaying && nStart <= currentTick && nEnd >= currentTick

          ctx.globalAlpha = isActive ? 1.0 : Math.max(0.35, preset.noteOpacity * 0.85)
          drawPixelNoteBlock(ctx, nx, ny - nh / 2, nw, nh, color, isActive)
        }
      }
    }
    ctx.globalAlpha = 1

    // 8-direction pixel spark bursts on note hits
    for (const ripple of ripples) {
      const age = (nowMs - ripple.createdAtMs) / SPARK_LIFETIME_MS
      if (age < 0 || age >= 1) continue
      const eased = 1 - (1 - age) ** 2
      const dist = (6 + eased * 32 * preset.rippleScale) * ripple.strength
      const cy = padTop + ripple.yRatio * usableH
      const size = age < 0.45 ? 4 : 2

      ctx.globalAlpha = Math.max(0, 1 - age)
      ctx.fillStyle = age < 0.2 ? '#ffffff' : ripple.color
      for (const [dx, dy] of SPARK_DIRECTIONS) {
        ctx.fillRect(
          snap2(playheadX + dx * dist - size / 2),
          snap2(cy + dy * dist - size / 2),
          size,
          size
        )
      }
    }
    ctx.globalAlpha = 1
    ctx.restore()
  }

  private renderScopePanel(
    ctx: CanvasRenderingContext2D,
    panel: PanelRect,
    frame: VisualizerFrameState,
    preset: VisualizerPreset,
    pal: PixelPalette
  ): void {
    drawRaisedPanel(ctx, panel, pal)
    const screen = this.drawPanelHeader(ctx, panel, 'OSCILLOSCOPE', '2PX CRT', pal)
    drawRecessedScreen(ctx, screen, pal)

    const innerX = snap2(screen.x) + 4
    const innerY = snap2(screen.y) + 4
    const innerW = Math.max(8, snap2(screen.w) - 8)
    const innerH = Math.max(8, snap2(screen.h) - 8)
    const midY = snap2(innerY + innerH / 2)

    // Center crosshair grid
    ctx.fillStyle = pal.gridLine
    ctx.fillRect(innerX, midY, innerW, 2)
    for (let x = innerX + 24; x < innerX + innerW; x += 24) {
      ctx.fillRect(x, innerY, 1, innerH)
    }

    if (!preset.showWaveform || frame.waveform.length === 0) return

    const wf = frame.waveform
    const startIdx = findZeroCrossingIndex(wf)
    const sampleSpan = Math.max(16, Math.min(256, wf.length - startIdx))
    const cols = Math.max(12, Math.floor(innerW / 4))
    const amp = Math.max(4, innerH * 0.42)

    let prevY = midY
    for (let c = 0; c < cols; c++) {
      const idx = Math.min(wf.length - 1, startIdx + Math.floor((c / cols) * sampleSpan))
      const normalized = Math.max(-1, Math.min(1, ((wf[idx] - 128) / 128) * 1.45))
      const py = snap2(midY - normalized * amp)
      const px = innerX + c * 4

      // Subtle dark-cyan phosphor trail 2px below
      ctx.fillStyle = 'rgba(56, 232, 255, 0.25)'
      ctx.fillRect(px, py + 2, 4, 2)

      // Stepped vertical connector so steep edges stay solid
      ctx.fillStyle = pal.accent
      if (c > 0 && Math.abs(py - prevY) > 2) {
        const minY = Math.min(py, prevY)
        const spanH = Math.abs(py - prevY) + 2
        ctx.fillRect(px, minY, 2, spanH)
      }
      ctx.fillRect(px, py, 4, 2)
      prevY = py
    }
  }

  private renderSpectrumPanel(
    ctx: CanvasRenderingContext2D,
    panel: PanelRect,
    frame: VisualizerFrameState,
    pal: PixelPalette,
    dtSec: number
  ): void {
    drawRaisedPanel(ctx, panel, pal)
    const screen = this.drawPanelHeader(ctx, panel, 'SPECTRUM LED', `${SPECTRUM_BANDS}CH`, pal)
    drawRecessedScreen(ctx, screen, pal)

    const innerX = snap2(screen.x) + 6
    const innerY = snap2(screen.y) + 6
    const innerW = Math.max(16, snap2(screen.w) - 12)
    const innerH = Math.max(16, snap2(screen.h) - 12)

    const bands = computeSpectrumBands(frame.frequency, SPECTRUM_BANDS)
    const stepX = Math.floor(innerW / SPECTRUM_BANDS)
    const barW = Math.max(4, snap2(stepX - 2))
    const offsetX = innerX + Math.floor((innerW - stepX * SPECTRUM_BANDS) / 2)

    const segPitch = 8
    const segH = 6
    const segCount = Math.max(4, Math.floor(innerH / segPitch))
    const baseY = innerY + innerH

    for (let i = 0; i < SPECTRUM_BANDS; i++) {
      const value = frame.isPlaying ? bands[i] : 0
      const decayedPeak = Math.max(0, this.peakHolds[i] - dtSec * PEAK_HOLD_DECAY_PER_SEC)
      this.peakHolds[i] = Math.max(value, decayedPeak)

      const litCount = Math.round(value * segCount)
      const peakIdx = Math.min(segCount - 1, Math.floor(this.peakHolds[i] * segCount))
      const bx = offsetX + i * stepX

      for (let s = 0; s < segCount; s++) {
        const sy = baseY - (s + 1) * segPitch
        const ratio = (s + 1) / segCount
        if (s < litCount) {
          ctx.fillStyle =
            ratio > 0.82
              ? '#ff4265'
              : ratio > 0.62
                ? '#ffc73d'
                : ratio > 0.35
                  ? '#4dff87'
                  : pal.accent
        } else {
          ctx.fillStyle = '#1b1e26'
        }
        ctx.fillRect(bx, sy, barW, segH)
      }

      if (this.peakHolds[i] > 0.04) {
        const py = baseY - (peakIdx + 1) * segPitch
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(bx, py, barW, 2)
      }
    }
  }

  private renderChannelsPanel(
    ctx: CanvasRenderingContext2D,
    panel: PanelRect,
    frame: VisualizerFrameState,
    pal: PixelPalette,
    audibleIds: ReadonlySet<string>,
    activeTrackIds: ReadonlySet<string>
  ): void {
    const { project, trackColors, isPlaying } = frame

    drawRaisedPanel(ctx, panel, pal)
    const statusLabel = isPlaying ? 'RUN' : 'STOP'
    const screen = this.drawPanelHeader(ctx, panel, 'CHANNELS', statusLabel, pal)
    const statusTextWidth = ctx.measureText(statusLabel).width
    const ledX = snap2(panel.x + panel.w - 10 - statusTextWidth - 12)
    const ledY = snap2(panel.y + 10)
    ctx.fillStyle = '#1e2028'
    ctx.fillRect(ledX - 1, ledY - 1, 8, 8)
    ctx.fillStyle = isPlaying ? '#4dff87' : pal.textMuted
    ctx.fillRect(ledX, ledY, 6, 6)
    drawRecessedScreen(ctx, screen, pal)

    const innerX = snap2(screen.x) + 8
    const innerY = snap2(screen.y) + 8
    const innerW = Math.max(24, snap2(screen.w) - 16)
    const innerH = Math.max(16, snap2(screen.h) - 16)

    if (project.tracks.length === 0) {
      ctx.font = `10px ${pal.fontMono}`
      ctx.fillStyle = pal.textMuted
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText('NO TRACKS', innerX + innerW / 2, innerY + innerH / 2)
      return
    }

    const maxVisible = Math.min(project.tracks.length, Math.max(1, Math.floor(innerH / 18)))
    const rowH = Math.floor(innerH / maxVisible)
    const ledW = 6
    const ledGap = 2
    const meterW = TRACK_LED_SEGMENTS * (ledW + ledGap) - ledGap
    const labelMaxW = Math.max(36, innerW - meterW - 20)

    ctx.font = `10px ${pal.fontMono}`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'

    for (let i = 0; i < maxVisible; i++) {
      const track = project.tracks[i]
      const ry = innerY + i * rowH
      const midY = snap2(ry + rowH / 2)
      const audible = audibleIds.has(track.id)
      const color = trackColors[track.colorIndex % trackColors.length] ?? pal.accent
      const level = this.trackLevels.get(track.id) ?? 0
      const isActive = activeTrackIds.has(track.id)

      // Track LED square
      ctx.fillStyle = audible ? color : '#3a3e4a'
      ctx.fillRect(innerX, midY - 4, 8, 8)
      if (isActive) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(innerX + 2, midY - 2, 4, 4)
      }

      // Truncated track name (cached per context/font/width)
      ctx.fillStyle = audible ? pal.textPrimary : pal.textMuted
      ctx.fillText(truncateText(ctx, track.name, labelMaxW), innerX + 14, midY)

      // 8-segment horizontal LED level meter
      const meterX = innerX + innerW - meterW
      const litSegs = Math.round(level * TRACK_LED_SEGMENTS)
      for (let s = 0; s < TRACK_LED_SEGMENTS; s++) {
        const sx = meterX + s * (ledW + ledGap)
        if (s < litSegs && audible) {
          ctx.fillStyle = s >= TRACK_LED_SEGMENTS - 2 ? pal.playhead : color
        } else {
          ctx.fillStyle = '#1b1e26'
        }
        ctx.fillRect(sx, midY - 4, ledW, 8)
      }
    }
  }
}
