import { getAudibleTrackIds } from '@core/musicMath'
import { getTrackTypeSpec } from '@core/trackTypes'
import { PPQN, type Project, type Track, type VisualizerPreset } from '@core/types'
import {
  renderOscilloscopePanel,
  renderSpectrumPanel,
  renderTracksPanel
} from './studioMonitor/audioTelemetryPanels'
import { renderFallingNoteFlowPanel } from './studioMonitor/noteFlowPanel'
import { resolveMonitorTheme } from './studioMonitor/theme'
import {
  renderChromaPolygonPanel,
  renderRhythmPanel,
  renderTimelinePanel
} from './studioMonitor/timelineAndRhythmPanels'
import {
  computeSpectrumBands,
  computeStudioMonitorLayout,
  isNoteActiveAtTick,
  SPECTRUM_BANDS
} from './studioMonitorGeometry'
import type { VisualizerFrameState, VisualizerRenderer } from './types'

function getAudibleDrumTracks(project: Project, audibleIds: ReadonlySet<string>): Track[] {
  return project.tracks.filter(
    (track) =>
      audibleIds.has(track.id) &&
      getTrackTypeSpec(track.type).usesDrumLanes &&
      track.notes.length > 0
  )
}

/**
 * Structured multi-panel telemetry dashboard for Stage Mode.
 * Features falling notes onto a live-lit piano keyboard, bar/beat/time transport,
 * adaptive Rhythm + Circle-of-Fifths Chroma Polygon panel (expanding full-width when
 * no drums exist), cava-style spectrum, triggered oscilloscope waveform, and track meters.
 */
export class StudioMonitorRenderer implements VisualizerRenderer {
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
    const theme = resolveMonitorTheme(frame.theme, preset)
    const audibleIds = getAudibleTrackIds(project.tracks)
    const drumTracks = getAudibleDrumTracks(project, audibleIds)
    const layout = computeStudioMonitorLayout(width, height, drumTracks.length > 0)
    const { rms, liveChromaPcs } = this.updateDynamicState(frame, audibleIds, drumTracks)

    ctx.fillStyle = preset.background
    ctx.fillRect(0, 0, width, height)

    renderFallingNoteFlowPanel(ctx, layout.noteFlow, frame, preset, theme, audibleIds)
    renderTimelinePanel(ctx, layout.timeline, frame, theme)
    if (layout.rhythm) {
      renderRhythmPanel(ctx, layout.rhythm, frame, theme, drumTracks, this.drumLaneGlow)
    }
    renderChromaPolygonPanel(
      ctx,
      layout.chroma,
      frame,
      theme,
      this.chromaEnergy,
      this.chromaColors,
      liveChromaPcs,
      layout.chromaIsWide
    )
    renderSpectrumPanel(ctx, layout.spectrum, theme, this.smoothedBands, this.peakBands)
    renderOscilloscopePanel(ctx, layout.oscilloscope, frame, theme, rms)
    renderTracksPanel(ctx, layout.tracks, frame, theme, audibleIds, this.trackLevels)
  }
}
