import { describe, expect, it } from 'vitest'
import { SimpleJsonV2Codec } from '@codecs/SimpleJsonV2Codec'
import { createDemoProject } from '@core/demoProject'
import {
  createDuplicatedVersion,
  DEFAULT_VERSION_ID,
  ensureProjectVersions,
  syncActiveVersion
} from '@core/versions'

describe('SimpleJsonV2Codec', () => {
  it('round-trips a multi-version project losslessly without duplicating top-level tracks in JSON', () => {
    const codec = new SimpleJsonV2Codec()
    const base = ensureProjectVersions(createDemoProject(), 1_700_000_000_000)
    const withV2 = createDuplicatedVersion(base, {
      id: 'ver-2',
      name: 'アレンジ案',
      nowMs: 1_700_000_010_000
    })!
    const edited = syncActiveVersion(
      {
        ...withV2,
        bpm: 136,
        bars: 8,
        loopEnabled: false,
        soundPacks: [{ id: 'default-sounds', name: 'Default Electronic Kit', version: '1.0.0' }]
      },
      1_700_000_020_000
    )

    const encoded = codec.encode(edited)
    expect(encoded).toContain('"format": "onkai/v2"')
    expect(encoded).toContain('"activeVersionId": "ver-2"')

    const parsedJson = JSON.parse(encoded) as Record<string, unknown>
    expect(parsedJson.tracks).toBeUndefined()
    expect(parsedJson.bpm).toBeUndefined()
    expect(Array.isArray(parsedJson.versions)).toBe(true)

    expect(codec.canDecode(encoded)).toBe(true)
    const decoded = codec.decode(encoded)
    expect(decoded).toEqual(edited)
    expect(decoded.bpm).toBe(136)
    expect(decoded.bars).toBe(8)
    expect(decoded.activeVersionId).toBe('ver-2')
    expect(decoded.versions).toHaveLength(2)
    expect(decoded.versions?.[0].id).toBe(DEFAULT_VERSION_ID)
    expect(decoded.versions?.[0].bpm).toBe(112)
  })

  it('normalizes PPQN scaling, fallback activeVersionId, empty names, and duplicate version IDs', () => {
    const codec = new SimpleJsonV2Codec()
    const raw = JSON.stringify({
      format: 'onkai/v2',
      ppqn: 240,
      title: 'Normalized V2',
      activeVersionId: 'non-existent',
      versions: [
        {
          id: 'v-a',
          name: '   ',
          updatedAtMs: -10,
          bpm: 500,
          bars: 0,
          tracks: [
            {
              id: 't1',
              name: 'Lead',
              type: 'synth',
              instrumentId: 'soft-sine',
              colorIndex: -1,
              volume: 1.5,
              muted: false,
              solo: false,
              notes: [{ id: 'n1', pitch: 60.2, startTick: 240, durationTick: 120, velocity: 0.9 }]
            }
          ]
        },
        {
          id: 'v-a',
          name: 'Duplicate should be skipped',
          updatedAtMs: 123,
          bpm: 100,
          bars: 2,
          tracks: []
        }
      ]
    })

    const decoded = codec.decode(raw)
    expect(decoded.activeVersionId).toBe('v-a')
    expect(decoded.versions).toHaveLength(1)
    expect(decoded.versions?.[0].name).toBe('バージョン 1')
    expect(decoded.versions?.[0].updatedAtMs).toBe(0)
    expect(decoded.bpm).toBe(300)
    expect(decoded.bars).toBe(1)
    expect(decoded.loopEnabled).toBe(false)
    expect(decoded.tracks[0].colorIndex).toBe(5)
    expect(decoded.tracks[0].volume).toBe(1)
    expect(decoded.tracks[0].notes[0]).toEqual({
      id: 'n1',
      pitch: 60,
      startTick: 480,
      durationTick: 240,
      velocity: 0.9
    })
  })

  it('rejects malformed or unsupported payloads', () => {
    const codec = new SimpleJsonV2Codec()
    expect(codec.canDecode('not json')).toBe(false)
    expect(codec.canDecode('{"format":"onkai/v1"}')).toBe(false)
    expect(() => codec.decode('{"format":"onkai/v1"}')).toThrow()
    expect(() =>
      codec.decode(JSON.stringify({ format: 'onkai/v2', title: 'Empty', versions: [] }))
    ).toThrow()
    expect(() =>
      codec.decode(
        JSON.stringify({
          format: 'onkai/v2',
          ppqn: 0,
          title: 'Bad PPQN',
          versions: [{ id: 'v1', name: 'v1', updatedAtMs: 0, bpm: 120, bars: 4, tracks: [] }]
        })
      )
    ).toThrow('PPQN')
  })
})
