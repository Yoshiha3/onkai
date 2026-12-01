import { describe, expect, it } from 'vitest'
import { DEFAULT_DRUM_LANE_DEFS, resolveDrumLanes, resolveTrackMaxPitch } from '@core/drumKits'
import type { InstrumentDef } from '@core/types'

describe('drumKits', () => {
  it('falls back to DEFAULT_DRUM_LANE_DEFS when drum lanes are omitted', () => {
    const resolved = resolveDrumLanes({ id: 'basic-kit', name: 'Basic', type: 'drum' })
    expect(resolved).toHaveLength(DEFAULT_DRUM_LANE_DEFS.length)
    expect(resolved[0].id).toBe('kick')
    expect(resolved[0].pitch).toBe(0)
    expect(resolved[8].id).toBe('cymbal')
    expect(resolved[8].pitch).toBe(8)
  })

  it('uses only declared lanes when inheritDefaultDrumLanes is false or omitted', () => {
    const minimalKit: InstrumentDef = {
      id: 'sample:mini',
      name: 'Mini Kit',
      type: 'drum',
      drum: {
        lanes: [
          {
            id: 'kick',
            tone: { waveform: 'sine', startFreq: 120, decay: 0.15 }
          },
          {
            id: 'cowbell',
            label: 'Cowbell',
            tone: { waveform: 'square', startFreq: 560, decay: 0.14 }
          }
        ]
      }
    }

    const resolved = resolveDrumLanes(minimalKit)
    expect(resolved.map((l) => ({ pitch: l.pitch, id: l.id, label: l.label }))).toEqual([
      { pitch: 0, id: 'kick', label: 'Kick' },
      { pitch: 1, id: 'cowbell', label: 'Cowbell' }
    ])
  })

  it('overrides matching default lanes and appends custom lanes when inheritDefaultDrumLanes is true', () => {
    const inheritedKit: InstrumentDef = {
      id: 'sample:custom',
      name: 'Custom Kit',
      type: 'drum',
      inheritDefaultDrumLanes: true,
      drum: {
        lanes: [
          {
            id: 'kick',
            tone: { waveform: 'sine', startFreq: 110, endFreq: 38, pitchDecay: 0.08, decay: 0.18 }
          },
          {
            id: 'cowbell',
            label: 'Cowbell',
            tone: { waveform: 'square', startFreq: 560, decay: 0.14 }
          }
        ]
      }
    }

    const resolved = resolveDrumLanes(inheritedKit)
    expect(resolved).toHaveLength(DEFAULT_DRUM_LANE_DEFS.length + 1)
    expect(resolved[0].id).toBe('kick')
    expect(resolved[0].label).toBe('Kick')
    expect(resolved[0].tone?.startFreq).toBe(110)
    expect(resolved[1].id).toBe('snare')
    expect(resolved[9]).toMatchObject({ pitch: 9, id: 'cowbell', label: 'Cowbell' })

    expect(
      resolveTrackMaxPitch({ type: 'drum', instrumentId: 'sample:custom', notes: [] }, [
        inheritedKit
      ])
    ).toBe(9)
    expect(
      resolveTrackMaxPitch(
        {
          type: 'drum',
          instrumentId: 'missing:kit',
          notes: [{ id: 'n1', pitch: 12, startTick: 0, durationTick: 120, velocity: 0.8 }]
        },
        [],
        { extendForMissingInstrumentNotes: true }
      )
    ).toBe(12)
  })
})
