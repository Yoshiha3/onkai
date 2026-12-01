import { isBlackKey } from '@core/musicMath'
import { getTrackTypeSpec, TRACK_TYPE_SPECS } from '@core/trackTypes'
import type { Note, Project } from '@core/types'

export const SPECTRUM_BANDS = 32
export const PANEL_RADIUS = 10
export const PANEL_GAP = 12
export const STAGE_PADDING = 20
export const HUD_TOP_OFFSET = 60

export interface PanelRect {
  x: number
  y: number
  w: number
  h: number
}

export interface StudioMonitorLayout {
  noteFlow: PanelRect
  timeline: PanelRect
  rhythm: PanelRect | null
  chroma: PanelRect
  chromaIsWide: boolean
  spectrum: PanelRect
  oscilloscope: PanelRect
  tracks: PanelRect
}

export interface KeySlot {
  pitch: number
  x: number
  w: number
  isBlack: boolean
}

export interface KeyboardLayout {
  minPitch: number
  maxPitch: number
  whiteKeyWidth: number
  slots: ReadonlyMap<number, KeySlot>
  orderedWhite: readonly KeySlot[]
  orderedBlack: readonly KeySlot[]
}

/** Pitch classes ordered clockwise around the Circle of Fifths starting at C (12 o'clock) */
export const CIRCLE_OF_FIFTHS_PCS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5] as const
export const CIRCLE_OF_FIFTHS_LABELS = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
  'G#',
  'D#',
  'A#',
  'F'
] as const

const PC_TO_FIFTHS_INDEX = new Map<number, number>(CIRCLE_OF_FIFTHS_PCS.map((pc, idx) => [pc, idx]))

export function isNoteActiveAtTick(
  note: Pick<Note, 'startTick' | 'durationTick'>,
  tick: number
): boolean {
  return note.startTick <= tick && note.startTick + note.durationTick > tick
}

/**
 * Computes the bounding rectangles for every Studio Monitor dashboard panel.
 * When audible drum notes exist, the right-middle slot splits into Rhythm + Chroma;
 * otherwise Chroma expands across the full right-column width.
 */
export function computeStudioMonitorLayout(
  width: number,
  height: number,
  hasRhythm: boolean
): StudioMonitorLayout {
  const areaX = STAGE_PADDING
  const areaY = HUD_TOP_OFFSET
  const areaW = Math.max(200, width - STAGE_PADDING * 2)
  const areaH = Math.max(180, height - HUD_TOP_OFFSET - STAGE_PADDING)

  const topRowH = Math.floor((areaH - PANEL_GAP) * 0.57)
  const bottomRowH = areaH - PANEL_GAP - topRowH
  const bottomRowY = areaY + topRowH + PANEL_GAP

  const noteFlowW = Math.floor((areaW - PANEL_GAP) * 0.6)
  const rightColX = areaX + noteFlowW + PANEL_GAP
  const rightColW = areaW - PANEL_GAP - noteFlowW

  const timelineH = Math.floor((topRowH - PANEL_GAP) * 0.39)
  const rightBottomH = topRowH - PANEL_GAP - timelineH
  const rightBottomY = areaY + timelineH + PANEL_GAP

  const specW = Math.floor((areaW - PANEL_GAP * 2) * 0.38)
  const oscW = Math.floor((areaW - PANEL_GAP * 2) * 0.34)
  const tracksW = areaW - PANEL_GAP * 2 - specW - oscW

  let rhythm: PanelRect | null = null
  let chroma: PanelRect
  if (hasRhythm) {
    const rhythmW = Math.floor((rightColW - PANEL_GAP) * 0.56)
    const chromaW = rightColW - PANEL_GAP - rhythmW
    rhythm = { x: rightColX, y: rightBottomY, w: rhythmW, h: rightBottomH }
    chroma = { x: rightColX + rhythmW + PANEL_GAP, y: rightBottomY, w: chromaW, h: rightBottomH }
  } else {
    chroma = { x: rightColX, y: rightBottomY, w: rightColW, h: rightBottomH }
  }

  return {
    noteFlow: { x: areaX, y: areaY, w: noteFlowW, h: topRowH },
    timeline: { x: rightColX, y: areaY, w: rightColW, h: timelineH },
    rhythm,
    chroma,
    chromaIsWide: !hasRhythm,
    spectrum: { x: areaX, y: bottomRowY, w: specW, h: bottomRowH },
    oscilloscope: { x: areaX + specW + PANEL_GAP, y: bottomRowY, w: oscW, h: bottomRowH },
    tracks: { x: areaX + specW + oscW + PANEL_GAP * 2, y: bottomRowY, w: tracksW, h: bottomRowH }
  }
}

export function getCircleOfFifthsIndex(pitchClass: number): number {
  const normalized = ((Math.round(pitchClass) % 12) + 12) % 12
  return PC_TO_FIFTHS_INDEX.get(normalized) ?? 0
}

/**
 * Returns unique Circle-of-Fifths vertex indices sorted clockwise for polygon rendering.
 */
export function buildChromaPolygonIndices(pitchClasses: readonly number[]): number[] {
  const seen = new Set<number>()
  for (const pc of pitchClasses) {
    seen.add(getCircleOfFifthsIndex(pc))
  }
  return Array.from(seen).sort((a, b) => a - b)
}

/** Formats seconds as MM:SS.t (e.g. 00:12.4) */
export function formatTimeDisplay(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const mins = Math.floor(safe / 60)
  const rem = safe - mins * 60
  const secs = Math.floor(rem)
  const tenths = Math.floor((rem - secs) * 10)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`
}

/**
 * Computes an octave-aligned keyboard range covering audible synth notes
 * with at least 3 octaves visible for balanced falling-note proportions.
 */
export function computeKeyboardRange(
  project: Project,
  audibleIds: ReadonlySet<string>
): { minPitch: number; maxPitch: number } {
  const spec = TRACK_TYPE_SPECS.synth
  let low = Infinity
  let high = -Infinity

  for (const track of project.tracks) {
    if (!audibleIds.has(track.id)) continue
    if (getTrackTypeSpec(track.type).usesDrumLanes) continue
    for (const note of track.notes) {
      if (note.pitch < low) low = note.pitch
      if (note.pitch > high) high = note.pitch
    }
  }

  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    return { minPitch: 48, maxPitch: 84 } // Default C3..C6 (3 octaves)
  }

  let minPitch = Math.max(spec.minPitch, Math.floor(low / 12) * 12)
  let maxPitch = Math.min(spec.maxPitch, Math.ceil((high + 1) / 12) * 12)

  // Ensure at least 3 octaves (36 semitones) so keys are never overly wide
  while (maxPitch - minPitch < 36) {
    if (maxPitch + 12 <= spec.maxPitch) {
      maxPitch += 12
    } else if (minPitch - 12 >= spec.minPitch) {
      minPitch -= 12
    } else {
      break
    }
  }

  return { minPitch, maxPitch }
}

/**
 * Computes exact x-coordinates and widths for every white and black key in [minPitch..maxPitch]
 * so falling notes align pixel-perfectly with the bottom keyboard.
 */
export function buildKeyboardLayout(
  minPitch: number,
  maxPitch: number,
  x: number,
  width: number
): KeyboardLayout {
  let whiteCount = 0
  for (let p = minPitch; p <= maxPitch; p++) {
    if (!isBlackKey(p)) whiteCount++
  }
  const safeWhiteCount = Math.max(1, whiteCount)
  const whiteKeyWidth = width / safeWhiteCount
  const blackKeyWidth = whiteKeyWidth * 0.62

  const slots = new Map<number, KeySlot>()
  const orderedWhite: KeySlot[] = []
  const orderedBlack: KeySlot[] = []

  let whiteIndex = 0
  for (let p = minPitch; p <= maxPitch; p++) {
    if (!isBlackKey(p)) {
      const slot: KeySlot = {
        pitch: p,
        x: x + whiteIndex * whiteKeyWidth,
        w: whiteKeyWidth,
        isBlack: false
      }
      slots.set(p, slot)
      orderedWhite.push(slot)
      whiteIndex++
    } else {
      const slot: KeySlot = {
        pitch: p,
        x: x + whiteIndex * whiteKeyWidth - blackKeyWidth / 2,
        w: blackKeyWidth,
        isBlack: true
      }
      slots.set(p, slot)
      orderedBlack.push(slot)
    }
  }

  return { minPitch, maxPitch, whiteKeyWidth, slots, orderedWhite, orderedBlack }
}

/**
 * Aggregates linear FFT frequency bins into logarithmically spaced bars (0..1)
 * so low, mid, and high bands are musically balanced like cava.
 */
export function computeSpectrumBands(
  frequency: Uint8Array<ArrayBuffer> | undefined,
  bandCount: number
): number[] {
  const bands = Array<number>(bandCount).fill(0)
  if (!frequency || frequency.length === 0) return bands

  const maxBin = Math.max(2, Math.floor(frequency.length * 0.78))
  const minBin = 1
  const logMin = Math.log(minBin)
  const logMax = Math.log(maxBin)

  for (let i = 0; i < bandCount; i++) {
    const t0 = i / bandCount
    const t1 = (i + 1) / bandCount
    const b0 = Math.floor(Math.exp(logMin + (logMax - logMin) * t0))
    const b1 = Math.max(b0 + 1, Math.floor(Math.exp(logMin + (logMax - logMin) * t1)))

    let peak = 0
    let sum = 0
    let count = 0
    for (let b = b0; b < Math.min(b1, frequency.length); b++) {
      const v = frequency[b] / 255
      if (v > peak) peak = v
      sum += v
      count++
    }
    const avg = count > 0 ? sum / count : 0
    const tilt = 0.92 + (i / Math.max(1, bandCount - 1)) * 0.25
    bands[i] = Math.min(1, (peak * 0.65 + avg * 0.35) * tilt)
  }

  return bands
}

/**
 * Finds a rising zero-crossing in the first half of the time-domain buffer
 * to stabilize oscilloscope rendering.
 */
export function findZeroCrossingIndex(waveform: Uint8Array<ArrayBuffer>): number {
  const searchLimit = Math.floor(waveform.length * 0.5)
  for (let i = 1; i < searchLimit; i++) {
    if (waveform[i - 1] < 128 && waveform[i] >= 128) {
      return i
    }
  }
  return 0
}
