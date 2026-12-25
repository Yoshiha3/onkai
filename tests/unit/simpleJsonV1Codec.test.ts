import { describe, expect, it } from 'vitest'
import { type CodecRegistry, createDefaultCodecRegistry } from '@codecs/CodecRegistry'
import { SimpleJsonV1Codec } from '@codecs/SimpleJsonV1Codec'
import type { ProjectCodec } from '@codecs/types'
import { createDemoProject } from '@core/demoProject'
import type { Project } from '@core/types'

describe('SimpleJsonV1Codec & CodecRegistry', () => {
  it('round-trips a project losslessly with readable indented JSON', () => {
    const codec = new SimpleJsonV1Codec()
    const project = createDemoProject()

    const encoded = codec.encode(project)
    expect(encoded).toContain('"format": "onkai/v1"')
    expect(encoded).toContain('\n  "title": "Simple Sketch"')
    expect(codec.canDecode(encoded)).toBe(true)

    const decoded = codec.decode(encoded)
    expect(decoded).toEqual(project)

    // Backward compatibility: legacy tone-bone/v1 files remain readable
    const legacyRaw = encoded.replace('"format": "onkai/v1"', '"format": "tone-bone/v1"')
    expect(codec.canDecode(legacyRaw)).toBe(true)
    expect(codec.decode(legacyRaw)).toEqual(project)

    // Preserves per-project soundPacks metadata losslessly
    const withPacks: Project = {
      ...project,
      soundPacks: [
        { id: 'default-sounds', name: 'Default Electronic Kit', version: '1.0.0' },
        { id: 'sample-sound', name: 'Sample Sounds', version: '1.0.0' }
      ]
    }
    const encodedWithPacks = codec.encode(withPacks)
    expect(encodedWithPacks).toContain('"soundPacks"')
    expect(codec.decode(encodedWithPacks)).toEqual(withPacks)
  })

  it('rejects malformed or unsupported payloads', () => {
    const codec = new SimpleJsonV1Codec()
    expect(codec.canDecode('not json')).toBe(false)
    expect(codec.canDecode('{"format":"other/v9"}')).toBe(false)
    expect(() => codec.decode('{"format":"other/v9"}')).toThrow()
    expect(() =>
      codec.decode(
        JSON.stringify({ format: 'onkai/v1', ppqn: 0, title: 'Bad', bpm: 120, bars: 4, tracks: [] })
      )
    ).toThrow('PPQN')
  })

  it('normalizes out-of-range colorIndex and rescales note ticks when PPQN differs', () => {
    const codec = new SimpleJsonV1Codec()
    const raw = JSON.stringify({
      format: 'onkai/v1',
      ppqn: 240,
      title: 'Rescaled',
      bpm: 120,
      bars: 2,
      loopEnabled: true,
      tracks: [
        {
          id: 't1',
          name: 'Lead',
          type: 'synth',
          instrumentId: 'soft-sine',
          colorIndex: -1,
          volume: 0.8,
          muted: false,
          solo: false,
          notes: [{ id: 'n1', pitch: 60.4, startTick: 240, durationTick: 120, velocity: 0.9 }]
        }
      ]
    })

    const decoded = codec.decode(raw)
    expect(decoded.tracks[0].colorIndex).toBe(5)
    expect(decoded.tracks[0].notes[0]).toEqual({
      id: 'n1',
      pitch: 60,
      startTick: 480,
      durationTick: 240,
      velocity: 0.9
    })
  })

  it('defaults loopEnabled to false when omitted in project JSON', () => {
    const codec = new SimpleJsonV1Codec()
    const raw = JSON.stringify({
      format: 'onkai/v1',
      title: 'No Loop Field',
      bpm: 120,
      bars: 2,
      tracks: []
    })

    const decoded = codec.decode(raw)
    expect(decoded.loopEnabled).toBe(false)
  })

  it('supports swapping/adding custom codecs via CodecRegistry', () => {
    const registry: CodecRegistry = createDefaultCodecRegistry()
    const customCodec: ProjectCodec = {
      id: 'custom-v2',
      label: 'Custom v2',
      extensions: ['tb2'],
      canDecode: (raw) => raw.startsWith('CUSTOM_V2:'),
      encode: (p) => `CUSTOM_V2:${JSON.stringify(p)}`,
      decode: (raw) => JSON.parse(raw.slice('CUSTOM_V2:'.length)) as Project
    }
    registry.register(customCodec)

    const demo = createDemoProject()
    const defaultRaw = registry.encodeDefault(demo)
    expect(registry.decodeAuto(defaultRaw).codecId).toBe('simple-json-v2')

    const v1Raw = new SimpleJsonV1Codec().encode(demo)
    expect(registry.decodeAuto(v1Raw).codecId).toBe('simple-json-v1')

    const v2Raw = customCodec.encode(demo)
    const decodedV2 = registry.decodeAuto(v2Raw)
    expect(decodedV2.codecId).toBe('custom-v2')
    expect(decodedV2.project).toEqual(demo)
  })

  it('derives default extension, all extensions, and dialog file filters dynamically', () => {
    const registry = createDefaultCodecRegistry()
    expect(registry.getDefaultExtension()).toBe('json')
    expect(registry.getAllExtensions()).toEqual(['json'])
    expect(registry.getFileFilters()).toEqual([
      { name: 'All Supported Projects', extensions: ['json'] },
      { name: 'Onkai Project (.json)', extensions: ['json'] },
      { name: 'Onkai Project v1 (.json)', extensions: ['json'] }
    ])

    const custom: ProjectCodec = {
      id: 'v3',
      label: 'Onkai v3 (.ok3)',
      extensions: ['.OK3', 'json'],
      canDecode: () => false,
      encode: () => '',
      decode: () => createDemoProject()
    }
    registry.register(custom, true)

    expect(registry.getDefaultExtension()).toBe('ok3')
    expect(registry.getAllExtensions()).toEqual(['json', 'ok3'])
    expect(registry.getFileFilters()).toEqual([
      { name: 'All Supported Projects', extensions: ['json', 'ok3'] },
      { name: 'Onkai Project (.json)', extensions: ['json'] },
      { name: 'Onkai Project v1 (.json)', extensions: ['json'] },
      { name: 'Onkai v3 (.ok3)', extensions: ['ok3', 'json'] }
    ])
  })
})
