import { resolveDrumLanes } from '@core/drumKits'
import { getAudibleTrackIds, ticksToSeconds } from '@core/musicMath'
import {
  TICKS_PER_BAR,
  type InstrumentDef,
  type Note,
  type Project,
  type Track,
  type TrackType
} from '@core/types'

export const MASTER_GAIN = 0.85
export const MIN_NOTE_DURATION_SEC = 0.03
export const MIN_AUDIBLE_VOLUME = 0.001

export interface ScheduledNoteItem {
  track: Track
  note: Note
  /** Monotonic absolute tick on the playback timeline (never wraps backward) */
  absTick: number
}

export function computeNoteDurationSeconds(durationTick: number, bpm: number): number {
  return Math.max(MIN_NOTE_DURATION_SEC, ticksToSeconds(durationTick, bpm))
}

/**
 * Estimates the release/decay tail (in seconds) needed after a note triggers
 * so offline exports do not truncate cymbals or long synth releases.
 */
export function estimateVoiceTailSeconds(
  trackType: TrackType,
  pitch: number,
  instrument?: InstrumentDef
): number {
  if (trackType === 'drum') {
    const lane = resolveDrumLanes(instrument)[pitch]
    if (!lane) return 0.1
    const toneTail =
      lane.tone && Number.isFinite(lane.tone.decay) ? Math.max(0, lane.tone.decay) : 0
    const burstMax =
      lane.noise?.burstOffsets && lane.noise.burstOffsets.length > 0
        ? Math.max(0, ...lane.noise.burstOffsets.filter(Number.isFinite))
        : 0
    const noiseTail =
      lane.noise && Number.isFinite(lane.noise.decay) ? Math.max(0, lane.noise.decay) + burstMax : 0
    const metallicTail =
      lane.metallic && Number.isFinite(lane.metallic.decay) ? Math.max(0, lane.metallic.decay) : 0
    return Math.max(toneTail, noiseTail, metallicTail) + 0.06
  }
  const release = instrument?.synth?.release
  const safeRelease = typeof release === 'number' && Number.isFinite(release) ? release : 0.2
  return Math.max(0.05, safeRelease + 0.05)
}

/**
 * Pure lookahead window collector using monotonic absolute ticks.
 * Because `windowStartAbs` and `windowEndAbs` never wrap backward, every note
 * is guaranteed to be scheduled at most once per loop iteration, even right
 * across bar/loop boundaries.
 */
export function collectScheduledNotes(
  project: Project,
  windowStartAbs: number,
  windowEndAbs: number
): ScheduledNoteItem[] {
  const totalTicks = project.bars * TICKS_PER_BAR
  if (totalTicks <= 0 || windowEndAbs <= windowStartAbs) {
    return []
  }

  const effectiveEnd = project.loopEnabled ? windowEndAbs : Math.min(windowEndAbs, totalTicks)
  if (effectiveEnd <= windowStartAbs) {
    return []
  }

  const audibleIds = getAudibleTrackIds(project.tracks)
  const firstLoop = Math.max(0, Math.floor(windowStartAbs / totalTicks))
  const lastLoop = project.loopEnabled ? Math.floor((effectiveEnd - 1e-9) / totalTicks) : 0

  const results: ScheduledNoteItem[] = []

  for (let loopIndex = firstLoop; loopIndex <= lastLoop; loopIndex++) {
    const loopBaseTick = loopIndex * totalTicks
    for (const track of project.tracks) {
      if (!audibleIds.has(track.id) || track.volume <= MIN_AUDIBLE_VOLUME) continue
      for (const note of track.notes) {
        if (note.startTick < 0 || note.startTick >= totalTicks) continue
        const absTick = loopBaseTick + note.startTick
        if (absTick >= windowStartAbs && absTick < effectiveEnd) {
          results.push({ track, note, absTick })
        }
      }
    }
  }

  return results
}
