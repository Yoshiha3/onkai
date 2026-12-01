import { getAudibleTrackIds, ticksToSeconds } from '@core/musicMath'
import { getTrackTypeSpec } from '@core/trackTypes'
import {
  BEATS_PER_BAR,
  DRUM_LANES,
  PPQN,
  TICKS_PER_BAR,
  type Project,
  type Track,
  type VisualizerPreset
} from '@core/types'
import { drawRoundedRect } from './canvasUtils'
import {
  buildChromaPolygonIndices,
  buildKeyboardLayout,
  CIRCLE_OF_FIFTHS_LABELS,
  CIRCLE_OF_FIFTHS_PCS,
  computeKeyboardRange,
  computeSpectrumBands,
  computeStudioMonitorLayout,
  findZeroCrossingIndex,
  formatTimeDisplay,
  isNoteActiveAtTick,
  PANEL_RADIUS,
  SPECTRUM_BANDS,
  type PanelRect
} from './studioMonitorGeometry'
import type { VisualizerFrameState, VisualizerRenderer, VisualizerThemeColors } from './types'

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

export const STUDIO_MONITOR_THEME_PACK_ID = 'studio-monitor-theme'

interface ResolvedMonitorTheme extends VisualizerThemeColors {
  isDark: boolean
  chromaAccent: string
  panelRadius: number
}

function parseRadiusToken(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number.parseFloat(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.min(24, parsed))
}

function resolveTheme(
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
  const accent = tokens?.['--viz-monitor-accent']?.trim() || base.accent
  const chromaAccent = tokens?.['--viz-monitor-chroma']?.trim() || accent
  const panelRadius = parseRadiusToken(tokens?.['--viz-monitor-panel-radius'], PANEL_RADIUS)
  return { ...base, isDark, accent, chromaAccent, panelRadius }
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return ''
  if (ctx.measureText(text).width <= maxWidth) return text
  const ellipsis = '…'
  let end = text.length
  while (end > 1 && ctx.measureText(text.slice(0, end) + ellipsis).width > maxWidth) {
    end--
  }
  return text.slice(0, Math.max(1, end)) + ellipsis
}

function getAudibleDrumTracks(project: Project, audibleIds: ReadonlySet<string>): Track[] {
  return project.tracks.filter(
    (track) =>
      audibleIds.has(track.id) &&
      getTrackTypeSpec(track.type).usesDrumLanes &&
      track.notes.length > 0
  )
}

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

/**
 * Structured multi-panel telemetry dashboard for Stage Mode.
 * Features falling notes onto a live-lit piano keyboard, bar/beat/time transport,
 * adaptive Rhythm + Circle-of-Fifths Chroma Polygon panel (expanding full-width when
 * no drums exist), cava-style spectrum, triggered oscilloscope waveform, and track meters.
 */
export class StudioMonitorRenderer implements VisualizerRenderer {
  readonly id = 'studio-monitor'
  readonly name = 'Studio Monitor'
  readonly description =
    '縦落ちノーツと鍵盤、リズム・五度圏ポリゴン・スペクトラム・波形を整然と表示するモニター画面です。'
  readonly requiredThemePackIds = [STUDIO_MONITOR_THEME_PACK_ID] as const

  private lastNowMs = 0
  private smoothedBands: number[] = Array(SPECTRUM_BANDS).fill(0)
  private peakBands: number[] = Array(SPECTRUM_BANDS).fill(0)
  private trackLevels = new Map<string, number>()
  private drumLaneGlow = new Map<number, number>()
  private chromaEnergy: number[] = Array(12).fill(0)
  private chromaColors: (string | null)[] = Array(12).fill(null)

  private updateDynamicState(
    frame: VisualizerFrameState,
    audibleIds: ReadonlySet<string>,
    drumTracks: readonly Track[]
  ): { rms: number; liveChromaPcs: Set<number> } {
    const dtSec =
      this.lastNowMs > 0
        ? Math.max(0.001, Math.min(0.1, (frame.nowMs - this.lastNowMs) / 1000))
        : 1 / 60
    this.lastNowMs = frame.nowMs

    // Update spectrum smoothing and falling peak holds
    const rawBands = computeSpectrumBands(frame.frequency, SPECTRUM_BANDS)
    const attackRate = 1 - Math.exp(-dtSec * 28)
    const decayRate = 1 - Math.exp(-dtSec * 10)
    const peakFall = dtSec * 0.55

    for (let i = 0; i < SPECTRUM_BANDS; i++) {
      const target = frame.isPlaying ? rawBands[i] : rawBands[i] * 0.4
      const cur = this.smoothedBands[i]
      this.smoothedBands[i] =
        target > cur ? cur + (target - cur) * attackRate : cur + (target - cur) * decayRate
      if (this.smoothedBands[i] >= this.peakBands[i]) {
        this.peakBands[i] = this.smoothedBands[i]
      } else {
        this.peakBands[i] = Math.max(this.smoothedBands[i], this.peakBands[i] - peakFall)
      }
    }

    // Update per-track activity meters and per-pitch-class chroma energy in a single pass
    const trackDecay = Math.exp(-dtSec * 7.5)
    const chromaDecay = Math.exp(-dtSec * 4.2)
    const activeTrackIds = new Set<string>()
    const liveChromaPcs = new Set<number>()

    for (const track of frame.project.tracks) {
      activeTrackIds.add(track.id)
      const isAudible = audibleIds.has(track.id)
      const isDrum = getTrackTypeSpec(track.type).usesDrumLanes
      const color = frame.trackColors[track.colorIndex % frame.trackColors.length] ?? null
      let targetLevel = 0

      if (isAudible) {
        for (const note of track.notes) {
          if (!isNoteActiveAtTick(note, frame.currentTick)) continue
          if (frame.isPlaying) {
            const ageTicks = frame.currentTick - note.startTick
            const env = Math.max(0.35, Math.exp(-ageTicks / (PPQN * 2.2)))
            targetLevel = Math.max(targetLevel, note.velocity * track.volume * env)
          }
          if (!isDrum) {
            const pc = ((note.pitch % 12) + 12) % 12
            liveChromaPcs.add(pc)
            this.chromaEnergy[pc] = Math.max(this.chromaEnergy[pc], 0.55 + note.velocity * 0.45)
            if (color) this.chromaColors[pc] = color
          }
        }
      }

      const prev = this.trackLevels.get(track.id) ?? 0
      const next = targetLevel > prev ? targetLevel : prev * trackDecay
      this.trackLevels.set(track.id, next < 0.005 ? 0 : next)
    }

    for (const id of this.trackLevels.keys()) {
      if (!activeTrackIds.has(id)) this.trackLevels.delete(id)
    }
    for (let pc = 0; pc < 12; pc++) {
      if (!liveChromaPcs.has(pc)) {
        const next = this.chromaEnergy[pc] * chromaDecay
        this.chromaEnergy[pc] = next < 0.01 ? 0 : next
      }
    }

    // Update per-drum-lane hit glow for the Rhythm panel
    const laneDecay = Math.exp(-dtSec * 10)
    const hitWindowTicks = PPQN * 0.28
    const seenLanes = new Set<number>()
    for (const track of drumTracks) {
      for (const note of track.notes) {
        seenLanes.add(note.pitch)
        if (!frame.isPlaying) continue
        const delta = frame.currentTick - note.startTick
        if (delta >= 0 && delta <= hitWindowTicks) {
          const hitStrength = Math.max(0.45, note.velocity)
          const cur = this.drumLaneGlow.get(note.pitch) ?? 0
          if (hitStrength > cur) {
            this.drumLaneGlow.set(note.pitch, hitStrength)
          }
        }
      }
    }
    for (const [lane, val] of Array.from(this.drumLaneGlow.entries())) {
      if (!seenLanes.has(lane)) {
        this.drumLaneGlow.delete(lane)
        continue
      }
      const next = val * laneDecay
      this.drumLaneGlow.set(lane, next < 0.01 ? 0 : next)
    }

    // Compute waveform RMS for oscilloscope readout
    let sumSq = 0
    const wf = frame.waveform
    for (let i = 0; i < wf.length; i++) {
      const v = (wf[i] - 128) / 128
      sumSq += v * v
    }
    const rms = wf.length > 0 ? Math.min(1, Math.sqrt(sumSq / wf.length) * 2.2) : 0
    return { rms, liveChromaPcs }
  }

  render(
    ctx: CanvasRenderingContext2D,
    frame: VisualizerFrameState,
    preset: VisualizerPreset
  ): void {
    const { width, height, project } = frame
    const theme = resolveTheme(frame.theme, preset)
    const audibleIds = getAudibleTrackIds(project.tracks)
    const drumTracks = getAudibleDrumTracks(project, audibleIds)
    const layout = computeStudioMonitorLayout(width, height, drumTracks.length > 0)
    const { rms, liveChromaPcs } = this.updateDynamicState(frame, audibleIds, drumTracks)

    ctx.fillStyle = preset.background
    ctx.fillRect(0, 0, width, height)

    this.renderFallingNoteFlowPanel(ctx, layout.noteFlow, frame, preset, theme, audibleIds)
    this.renderTimelinePanel(ctx, layout.timeline, frame, theme)
    if (layout.rhythm) {
      this.renderRhythmPanel(ctx, layout.rhythm, frame, theme, drumTracks)
    }
    this.renderChromaPolygonPanel(
      ctx,
      layout.chroma,
      frame,
      theme,
      liveChromaPcs,
      layout.chromaIsWide
    )
    this.renderSpectrumPanel(ctx, layout.spectrum, theme)
    this.renderOscilloscopePanel(ctx, layout.oscilloscope, frame, preset, theme, rms)
    this.renderTracksPanel(ctx, layout.tracks, frame, theme, audibleIds)
  }

  private beginPanel(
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

  /**
   * Top-down falling notes aligned with a live-highlighted piano keyboard at the bottom.
   */
  private renderFallingNoteFlowPanel(
    ctx: CanvasRenderingContext2D,
    rect: PanelRect,
    frame: VisualizerFrameState,
    preset: VisualizerPreset,
    theme: ResolvedMonitorTheme,
    audibleIds: ReadonlySet<string>
  ): void {
    const { project, currentTick, trackColors } = frame
    const totalTicks = Math.max(TICKS_PER_BAR, project.bars * TICKS_PER_BAR)

    // Collect currently sounding synth notes by pitch so the bottom keyboard lights up per-key
    const activeKeyColors = new Map<number, string>()
    let activeSynthCount = 0
    for (const track of project.tracks) {
      if (!audibleIds.has(track.id)) continue
      if (getTrackTypeSpec(track.type).usesDrumLanes) continue
      const color = trackColors[track.colorIndex % trackColors.length] ?? theme.accent
      for (const note of track.notes) {
        if (isNoteActiveAtTick(note, currentTick)) {
          activeKeyColors.set(note.pitch, color)
          activeSynthCount++
        }
      }
    }

    const inner = this.beginPanel(ctx, rect, theme, 'NOTE FLOW', {
      text: `${activeSynthCount} ACTIVE`,
      highlight: activeSynthCount > 0 && frame.isPlaying
    })

    const { minPitch, maxPitch } = computeKeyboardRange(project, audibleIds)
    const layout = buildKeyboardLayout(minPitch, maxPitch, inner.x, inner.w)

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

    // 3. Falling synth notes (render white-key notes first, black-key notes on top)
    const loopOffsets = project.loopEnabled ? [0, totalTicks] : [0]
    for (const passBlack of [false, true]) {
      for (const track of project.tracks) {
        if (!audibleIds.has(track.id)) continue
        if (getTrackTypeSpec(track.type).usesDrumLanes) continue
        const color = trackColors[track.colorIndex % trackColors.length] ?? theme.accent

        for (const offset of loopOffsets) {
          for (const note of track.notes) {
            const slot = layout.slots.get(note.pitch)
            if (!slot || slot.isBlack !== passBlack) continue

            const nStart = note.startTick + offset
            const nEnd = nStart + note.durationTick
            if (nEnd < startVisibleTick || nStart > endVisibleTick) continue

            const yBottom = hitLineY - (nStart - currentTick) * pxPerTick
            const yTop = hitLineY - (nEnd - currentTick) * pxPerTick
            const clippedBottom = Math.min(hitLineY, yBottom)
            const clippedTop = Math.max(fallTop - 4, yTop)
            const h = Math.max(4, clippedBottom - clippedTop)
            const isActive = nStart <= currentTick && nEnd > currentTick

            const inset = slot.isBlack ? 0.5 : 1.2
            const barX = slot.x + inset
            const barW = Math.max(3, slot.w - inset * 2)

            ctx.fillStyle = color
            ctx.globalAlpha = isActive ? 1.0 : preset.noteOpacity * 0.78
            drawRoundedRect(ctx, barX, clippedTop, barW, h, Math.min(4, barW / 2))
            ctx.fill()

            ctx.strokeStyle = theme.surface
            ctx.globalAlpha = isActive ? 0.55 : 0.25
            ctx.lineWidth = 1
            ctx.stroke()
          }
        }
      }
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

  private renderTimelinePanel(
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

    const inner = this.beginPanel(ctx, rect, theme, 'TIMELINE', {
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
    ctx.fillText(
      `${formatTimeDisplay(elapsedSec)} / ${formatTimeDisplay(totalSec)}`,
      inner.x,
      timeY
    )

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
  private renderRhythmPanel(
    ctx: CanvasRenderingContext2D,
    rect: PanelRect,
    frame: VisualizerFrameState,
    theme: ResolvedMonitorTheme,
    drumTracks: readonly Track[]
  ): void {
    const currentBarIndex = Math.max(
      0,
      Math.min(frame.project.bars - 1, Math.floor(frame.currentTick / TICKS_PER_BAR))
    )
    const barStart = currentBarIndex * TICKS_PER_BAR
    const barEnd = barStart + TICKS_PER_BAR
    const barProgress = Math.max(0, Math.min(1, (frame.currentTick - barStart) / TICKS_PER_BAR))

    const laneColorMap = new Map<number, string>()
    for (const track of drumTracks) {
      const color = frame.trackColors[track.colorIndex % frame.trackColors.length] ?? theme.accent
      for (const note of track.notes) {
        if (!laneColorMap.has(note.pitch)) {
          laneColorMap.set(note.pitch, color)
        }
      }
    }
    const lanes = Array.from(laneColorMap.keys())
      .sort((a, b) => a - b)
      .slice(0, 6)

    const anyHit = lanes.some((p) => (this.drumLaneGlow.get(p) ?? 0) > 0.25)
    const inner = this.beginPanel(ctx, rect, theme, 'RHYTHM', {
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
      const glow = this.drumLaneGlow.get(lanePitch) ?? 0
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

      for (const track of drumTracks) {
        const tColor = frame.trackColors[track.colorIndex % frame.trackColors.length] ?? laneColor
        for (const note of track.notes) {
          if (note.pitch !== lanePitch) continue
          if (note.startTick < barStart || note.startTick >= barEnd) continue

          const ratio = (note.startTick - barStart) / TICKS_PER_BAR
          const nx = trackX + ratio * trackW
          const delta = frame.currentTick - note.startTick
          const isHitting = frame.isPlaying && delta >= 0 && delta <= PPQN * 0.3
          const passed = frame.currentTick >= note.startTick
          const dotR = isHitting ? 4.8 : 2.8 + note.velocity * 1.1

          if (isHitting) {
            ctx.beginPath()
            ctx.arc(nx, cy, dotR + 3.5, 0, Math.PI * 2)
            ctx.fillStyle = tColor
            ctx.globalAlpha = 0.28
            ctx.fill()
          }

          ctx.beginPath()
          ctx.arc(nx, cy, dotR, 0, Math.PI * 2)
          ctx.fillStyle = tColor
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
  private renderChromaPolygonPanel(
    ctx: CanvasRenderingContext2D,
    rect: PanelRect,
    frame: VisualizerFrameState,
    theme: ResolvedMonitorTheme,
    liveChromaPcs: ReadonlySet<number>,
    isWide: boolean
  ): void {
    const chromaColor = theme.chromaAccent
    const inner = this.beginPanel(ctx, rect, theme, 'CHROMA', {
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
      if (this.chromaEnergy[pc] > 0.16) trailingPcs.push(pc)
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
      const energy = this.chromaEnergy[pc]
      const isLive = liveChromaPcs.has(pc)
      const pt = vertexPos(i)
      const angle = (i / 12) * Math.PI * 2 - Math.PI / 2
      const lx = cx + Math.cos(angle) * labelR
      const ly = cy + Math.sin(angle) * labelR
      const nodeColor = this.chromaColors[pc] ?? theme.accent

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
          const e = this.chromaEnergy[pc]
          const bh = Math.max(2, e * barHMax)
          const bx = rightX + i * (barW + barGap)
          ctx.fillStyle = e > 0.08 ? (this.chromaColors[pc] ?? theme.accent) : theme.border
          ctx.globalAlpha = e > 0.08 ? 0.5 + e * 0.5 : 0.45
          drawRoundedRect(ctx, bx, barBaseY - bh, barW, bh, 1)
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }
    }

    ctx.restore()
  }

  private renderSpectrumPanel(
    ctx: CanvasRenderingContext2D,
    rect: PanelRect,
    theme: ResolvedMonitorTheme
  ): void {
    const inner = this.beginPanel(ctx, rect, theme, 'SPECTRUM', { text: `${SPECTRUM_BANDS} BAND` })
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
      const val = this.smoothedBands[i]
      const peak = this.peakBands[i]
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

  private renderOscilloscopePanel(
    ctx: CanvasRenderingContext2D,
    rect: PanelRect,
    frame: VisualizerFrameState,
    preset: VisualizerPreset,
    theme: ResolvedMonitorTheme,
    rms: number
  ): void {
    const inner = this.beginPanel(ctx, rect, theme, 'OSCILLOSCOPE', {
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
      const waveColor =
        theme.tokens?.['--viz-monitor-accent']?.trim() || preset.waveColor || theme.accent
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

  private renderTracksPanel(
    ctx: CanvasRenderingContext2D,
    rect: PanelRect,
    frame: VisualizerFrameState,
    theme: ResolvedMonitorTheme,
    audibleIds: ReadonlySet<string>
  ): void {
    const { tracks } = frame.project
    const inner = this.beginPanel(ctx, rect, theme, 'TRACKS', {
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
      const level = this.trackLevels.get(track.id) ?? 0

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
}
