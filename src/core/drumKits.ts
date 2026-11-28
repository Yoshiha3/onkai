import { DRUM_LANES, type DrumKitParams, type DrumLaneDef, type InstrumentDef } from './types'

export interface ResolvedDrumLane extends DrumLaneDef {
  pitch: number
  label: string
}

const CYMBAL_METALLIC_FREQS = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0] as const

/**
 * Built-in baseline drum lane definitions matching the standard Basic Rhythm Kit.
 * Used as fallback when a drum instrument omits `drum.lanes`, or as the inherited base
 * when a sound pack enables `inheritDefaultDrumLanes: true`.
 */
export const DEFAULT_DRUM_LANE_DEFS: readonly (DrumLaneDef & { label: string })[] = [
  {
    id: 'kick',
    label: 'Kick',
    gainScale: 1.0,
    tone: {
      waveform: 'sine',
      startFreq: 145,
      endFreq: 42,
      pitchDecay: 0.11,
      decay: 0.24,
      gain: 1.0
    }
  },
  {
    id: 'snare',
    label: 'Snare',
    gainScale: 1.0,
    tone: {
      waveform: 'triangle',
      startFreq: 210,
      endFreq: 110,
      pitchDecay: 0.08,
      decay: 0.11,
      gain: 0.55
    },
    noise: {
      filterType: 'highpass',
      filterFreq: 1100,
      decay: 0.16,
      gain: 0.75
    }
  },
  {
    id: 'hihat-closed',
    label: 'Closed HH',
    gainScale: 0.65,
    noise: {
      filterType: 'highpass',
      filterFreq: 6500,
      decay: 0.06,
      gain: 0.5
    }
  },
  {
    id: 'hihat-open',
    label: 'Open HH',
    gainScale: 0.65,
    noise: {
      filterType: 'highpass',
      filterFreq: 6500,
      decay: 0.28,
      gain: 0.5
    }
  },
  {
    id: 'clap',
    label: 'Clap',
    gainScale: 0.75,
    noise: {
      filterType: 'bandpass',
      filterFreq: 1600,
      filterQ: 1.2,
      decay: 0.11,
      gain: 0.6,
      burstOffsets: [0, 0.012, 0.024]
    }
  },
  {
    id: 'rim',
    label: 'Rim',
    gainScale: 0.7,
    tone: {
      waveform: 'triangle',
      startFreq: 840,
      endFreq: 420,
      pitchDecay: 0.025,
      decay: 0.04,
      gain: 0.6
    }
  },
  {
    id: 'tom-low',
    label: 'Low Tom',
    gainScale: 0.85,
    tone: {
      waveform: 'sine',
      startFreq: 115,
      endFreq: 58,
      pitchDecay: 0.16,
      decay: 0.22,
      gain: 0.75
    }
  },
  {
    id: 'tom-high',
    label: 'High Tom',
    gainScale: 0.85,
    tone: {
      waveform: 'sine',
      startFreq: 185,
      endFreq: 95,
      pitchDecay: 0.16,
      decay: 0.22,
      gain: 0.75
    }
  },
  {
    id: 'cymbal',
    label: 'Cymbal',
    gainScale: 0.95,
    noise: {
      filterType: 'highpass',
      filterFreq: 2100,
      filterEndFreq: 4200,
      decay: 1.85,
      gain: 0.52
    },
    metallic: {
      freqs: CYMBAL_METALLIC_FREQS,
      filterFreq: 3200,
      decay: 1.65,
      gain: 0.08
    }
  }
]

export const DEFAULT_DRUM_KIT: DrumKitParams = {
  gainScale: 1.0,
  lanes: DEFAULT_DRUM_LANE_DEFS
}

const DEFAULT_LABEL_BY_ID = new Map<string, string>(DRUM_LANES.map((lane) => [lane.id, lane.label]))

/**
 * Resolves the effective ordered list of drum lanes for a given drum instrument.
 * - No `drum.lanes` provided -> falls back to `DEFAULT_DRUM_LANE_DEFS`.
 * - `inheritDefaultDrumLanes: true` -> starts from `DEFAULT_DRUM_LANE_DEFS`, replaces matching IDs
 *   in place, and appends any new lane IDs at the end.
 * - `inheritDefaultDrumLanes: false` (default) -> uses only the instrument's declared lanes.
 */
export function resolveDrumLanes(instrument?: InstrumentDef): readonly ResolvedDrumLane[] {
  const customLanes = instrument?.drum?.lanes
  if (!customLanes || customLanes.length === 0) {
    return DEFAULT_DRUM_LANE_DEFS.map((lane, pitch) => ({
      ...lane,
      pitch
    }))
  }

  if (instrument.inheritDefaultDrumLanes) {
    const merged: (DrumLaneDef & { label: string })[] = DEFAULT_DRUM_LANE_DEFS.map((lane) => ({
      ...lane
    }))
    const indexById = new Map<string, number>(merged.map((lane, idx) => [lane.id, idx]))

    for (const lane of customLanes) {
      if (!lane || typeof lane.id !== 'string' || lane.id.trim().length === 0) continue
      const existingIdx = indexById.get(lane.id)
      const label = lane.label?.trim() || DEFAULT_LABEL_BY_ID.get(lane.id) || lane.id
      if (existingIdx !== undefined) {
        merged[existingIdx] = { ...lane, label }
      } else {
        indexById.set(lane.id, merged.length)
        merged.push({ ...lane, label })
      }
    }

    return merged.map((lane, pitch) => ({ ...lane, pitch }))
  }

  const valid = customLanes.filter(
    (lane): lane is DrumLaneDef =>
      Boolean(lane) && typeof lane.id === 'string' && lane.id.trim().length > 0
  )
  if (valid.length === 0) {
    return DEFAULT_DRUM_LANE_DEFS.map((lane, pitch) => ({ ...lane, pitch }))
  }
  return valid.map((lane, pitch) => ({
    ...lane,
    label: lane.label?.trim() || DEFAULT_LABEL_BY_ID.get(lane.id) || lane.id,
    pitch
  }))
}
