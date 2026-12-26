import { TRACK_TYPE_SPECS } from '@core/trackTypes'
import { DRUM_LANES, type Note } from '@core/types'

/**
 * Traces a rounded rectangle path on a 2D canvas context.
 */
export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

/**
 * Computes the minimum drum lane count needed to display all notes on a drum track
 * without allocating intermediate arrays or risking Math.max spread stack limits.
 */
export function computeDrumLaneCount(notes: readonly Pick<Note, 'pitch'>[]): number {
  let maxCount: number = DRUM_LANES.length
  for (let i = 0; i < notes.length; i++) {
    const candidate = notes[i].pitch + 1
    if (candidate > maxCount) {
      maxCount = candidate
    }
  }
  return maxCount
}

/**
 * Maps a synth MIDI pitch or drum lane pitch to a normalized vertical ratio [0..1]
 * used consistently by Stage Mode renderers and ripple emitters.
 */
export function pitchToVisualYRatio(
  pitch: number,
  isDrum: boolean,
  drumLaneCount: number = DRUM_LANES.length
): number {
  if (isDrum) {
    const clamped = Math.max(0, Math.min(drumLaneCount, pitch))
    return 0.84 - (clamped / Math.max(1, drumLaneCount)) * 0.18
  }
  const { minPitch, maxPitch } = TRACK_TYPE_SPECS.synth
  const norm = (pitch - minPitch) / Math.max(1, maxPitch - minPitch)
  return 0.76 - Math.max(0, Math.min(1, norm)) * 0.68
}
