import { afterEach, describe, expect, it, vi } from 'vitest'
import { AudioEngine } from '@audio/AudioEngine'
import { WavExporter } from '@audio/exporters/WavExporter'
import { DrumVoice } from '@audio/voices/DrumVoice'
import { SynthVoice } from '@audio/voices/SynthVoice'
import { DRUM_LANES, PPQN, TICKS_PER_BAR, type InstrumentDef, type Project } from '@core/types'

function createFakeAudioParam() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn()
  }
}

function createFakeAudioContext() {
  const oscillators: Array<{
    type: string
    frequency: ReturnType<typeof createFakeAudioParam>
    detune: ReturnType<typeof createFakeAudioParam>
    connect: ReturnType<typeof vi.fn>
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
  }> = []
  const bufferSources: Array<{
    buffer: unknown
    loop?: boolean
    connect: ReturnType<typeof vi.fn>
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
  }> = []
  const filters: Array<{
    type: string
    frequency: ReturnType<typeof createFakeAudioParam>
    Q: ReturnType<typeof createFakeAudioParam>
    connect: ReturnType<typeof vi.fn>
  }> = []
  const gains: Array<{
    gain: ReturnType<typeof createFakeAudioParam>
    connect: ReturnType<typeof vi.fn>
  }> = []

  const analyser = {
    fftSize: 0,
    smoothingTimeConstant: 0,
    connect: vi.fn(),
    getByteTimeDomainData: vi.fn((arr: Uint8Array) => arr.fill(150)),
    getByteFrequencyData: vi.fn((arr: Uint8Array) => arr.fill(80))
  }

  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    state: 'suspended' as AudioContextState,
    destination: { kind: 'destination' } as unknown as AudioDestinationNode,
    resume: vi.fn(async () => {
      ctx.state = 'running'
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed'
    }),
    createGain: vi.fn(() => {
      const node = { gain: createFakeAudioParam(), connect: vi.fn() }
      gains.push(node)
      return node
    }),
    createAnalyser: vi.fn(() => analyser),
    createOscillator: vi.fn(() => {
      const node = {
        type: 'sine',
        frequency: createFakeAudioParam(),
        detune: createFakeAudioParam(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      }
      oscillators.push(node)
      return node
    }),
    createBiquadFilter: vi.fn(() => {
      const node = {
        type: 'lowpass',
        frequency: createFakeAudioParam(),
        Q: createFakeAudioParam(),
        connect: vi.fn()
      }
      filters.push(node)
      return node
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: (ch: number) => data[ch]
      }
    }),
    createBufferSource: vi.fn(() => {
      const node = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
      bufferSources.push(node)
      return node
    }),
    _oscillators: oscillators,
    _bufferSources: bufferSources,
    _filters: filters,
    _gains: gains,
    _analyser: analyser
  }

  return ctx
}

function createSampleProject(loopEnabled = true): Project {
  return {
    title: 'Audio Test',
    bpm: 120,
    bars: 1,
    loopEnabled,
    tracks: [
      {
        id: 't-synth',
        name: 'Synth',
        type: 'synth',
        instrumentId: 'lead',
        colorIndex: 0,
        volume: 0.8,
        muted: false,
        solo: false,
        notes: [{ id: 'n1', pitch: 60, startTick: 0, durationTick: PPQN, velocity: 0.8 }]
      },
      {
        id: 't-drum',
        name: 'Drum',
        type: 'drum',
        instrumentId: 'basic-kit',
        colorIndex: 1,
        volume: 0.9,
        muted: false,
        solo: false,
        notes: [{ id: 'd1', pitch: 0, startTick: 0, durationTick: 120, velocity: 0.9 }]
      }
    ]
  }
}

const INSTRUMENTS: InstrumentDef[] = [
  {
    id: 'lead',
    name: 'Lead',
    type: 'synth',
    synth: {
      waveform: 'sawtooth',
      attack: 0.01,
      decay: 0.1,
      sustain: 0.6,
      release: 0.15,
      filterCutoff: 1800,
      detuneCents: 6,
      gainScale: 0.9
    }
  },
  { id: 'basic-kit', name: 'Basic Kit', type: 'drum' }
]

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('SynthVoice & DrumVoice', () => {
  it('triggers SynthVoice with default params, custom filter/detune, and short-note envelope branch', () => {
    const ctx = createFakeAudioContext()
    const voice = new SynthVoice()

    // Default params (no instrument provided)
    voice.trigger({
      context: ctx as unknown as BaseAudioContext,
      destination: ctx.destination,
      pitch: 69,
      startTime: 1.0,
      durationSeconds: 0.5,
      velocity: 0.8
    })
    expect(ctx._oscillators).toHaveLength(1)
    expect(ctx._oscillators[0].type).toBe('sine')
    expect(ctx._filters).toHaveLength(0)

    // Custom instrument with filterCutoff, detuneCents, and short duration (decayEnd >= noteOffTime)
    voice.trigger({
      context: ctx as unknown as BaseAudioContext,
      destination: ctx.destination,
      pitch: 60,
      startTime: 2.0,
      durationSeconds: 0.02,
      velocity: 0.7,
      instrument: INSTRUMENTS[0]
    })
    expect(ctx._oscillators).toHaveLength(2)
    expect(ctx._oscillators[1].type).toBe('sawtooth')
    expect(ctx._oscillators[1].detune.setValueAtTime).toHaveBeenCalledWith(6, 2.0)
    expect(ctx._filters).toHaveLength(1)
    expect(ctx._filters[0].frequency.setValueAtTime).toHaveBeenCalledWith(1800, 2.0)
  })

  it('triggers all default drum lanes, caches noise buffer, supports custom drum params, and ignores out-of-range pitches', () => {
    const ctx = createFakeAudioContext()
    const drum = new DrumVoice()

    for (const pitch of [...DRUM_LANES.map((l) => l.pitch), 99]) {
      drum.trigger({
        context: ctx as unknown as BaseAudioContext,
        destination: ctx.destination,
        pitch,
        startTime: 0.5,
        durationSeconds: 0.1,
        velocity: 0.85
      })
    }

    // Noise buffer should be created only once and reused across snare/hihats/clap/cymbal
    expect(ctx.createBuffer).toHaveBeenCalledTimes(1)
    expect(ctx.createBuffer.mock.calls[0][1]).toBeGreaterThanOrEqual(
      Math.floor(ctx.sampleRate * 2.0)
    )
    expect(ctx._oscillators.length).toBeGreaterThanOrEqual(11)
    expect(ctx._bufferSources.length).toBeGreaterThanOrEqual(7)

    // Verify cymbal synthesis (filtered noise + metallic square oscillators)
    const cymbalCtx = createFakeAudioContext()
    const cymbalLane = DRUM_LANES.find((l) => l.id === 'cymbal')!
    expect(cymbalLane).toBeDefined()
    drum.trigger({
      context: cymbalCtx as unknown as BaseAudioContext,
      destination: cymbalCtx.destination,
      pitch: cymbalLane.pitch,
      startTime: 1.0,
      durationSeconds: 0.1,
      velocity: 0.85
    })
    expect(cymbalCtx._oscillators.filter((o) => o.type === 'square')).toHaveLength(6)
    expect(cymbalCtx._bufferSources).toHaveLength(1)
    expect(cymbalCtx._bufferSources[0].loop).toBe(true)
    expect(cymbalCtx._filters.length).toBeGreaterThanOrEqual(2)

    // Verify custom data-driven drum kit with a custom lane (pitch 9 when inherited)
    const customCtx = createFakeAudioContext()
    const customKit: InstrumentDef = {
      id: 'sample:kit',
      name: 'Custom Kit',
      type: 'drum',
      inheritDefaultDrumLanes: true,
      drum: {
        gainScale: 0.9,
        lanes: [
          {
            id: 'cowbell',
            label: 'Cowbell',
            tone: { waveform: 'square', startFreq: 560, decay: 0.12 }
          }
        ]
      }
    }
    drum.trigger({
      context: customCtx as unknown as BaseAudioContext,
      destination: customCtx.destination,
      pitch: 9,
      startTime: 1.0,
      durationSeconds: 0.1,
      velocity: 0.8,
      instrument: customKit
    })
    expect(customCtx._oscillators).toHaveLength(1)
    expect(customCtx._oscillators[0].type).toBe('square')
    expect(customCtx._oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(560, 1.0)
  })
})

describe('AudioEngine', () => {
  it('handles play, pause, stop, seek, waveform/frequency reads, note trigger events, and dispose', () => {
    vi.useFakeTimers()
    const ctx = createFakeAudioContext()
    vi.stubGlobal('window', {
      AudioContext: vi.fn(() => ctx)
    })

    const project = createSampleProject(true)
    const engine = new AudioEngine(
      () => project,
      () => INSTRUMENTS
    )

    // Before AudioContext is initialized, analyser reads return false
    const wave = new Uint8Array(new ArrayBuffer(16))
    const freq = new Uint8Array(new ArrayBuffer(16))
    expect(engine.getWaveformData(wave)).toBe(false)
    expect(engine.getFrequencyData(freq)).toBe(false)

    const triggered: string[] = []
    const unsubscribe = engine.onNoteTrigger((evt) => triggered.push(evt.note.id))

    engine.play()
    expect(engine.getIsPlaying()).toBe(true)
    expect(ctx.resume).toHaveBeenCalled()
    expect(triggered).toEqual(['n1', 'd1'])

    // Waveform and frequency now populate via AnalyserNode
    expect(engine.getWaveformData(wave)).toBe(true)
    expect(wave[0]).toBe(150)
    expect(engine.getFrequencyData(freq)).toBe(true)
    expect(freq[0]).toBe(80)

    // Advance time by 0.5s (1 beat = 480 ticks at 120 BPM)
    ctx.currentTime = 0.5
    expect(Math.round(engine.getCurrentTick())).toBe(PPQN)

    // Pause freezes playhead and fades down the active playback bus
    engine.pause()
    expect(engine.getIsPlaying()).toBe(false)
    expect(ctx._gains[1].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expect.any(Number))
    ctx.currentTime = 2.0
    expect(Math.round(engine.getCurrentTick())).toBe(PPQN)

    // Seek clamps within [0, totalTicks]
    engine.seek(-100)
    expect(engine.getCurrentTick()).toBe(0)
    engine.seek(TICKS_PER_BAR + 500)
    // In loop mode totalTicks wraps to 0
    expect(engine.getCurrentTick()).toBe(0)

    // Preview synth & drum notes
    engine.previewNote(project.tracks[0], 64)
    engine.previewNote(project.tracks[1], 1)
    expect(ctx._oscillators.length).toBeGreaterThan(2)

    // Unsubscribe stops further notifications
    unsubscribe()
    engine.stop()
    expect(engine.getCurrentTick()).toBe(0)

    engine.dispose()
    expect(ctx.close).toHaveBeenCalledTimes(1)
    expect(engine.getWaveformData(wave)).toBe(false)
  })

  it('auto-stops at end of project when loopEnabled is false and restarts from 0 on next play', () => {
    vi.useFakeTimers()
    const ctx = createFakeAudioContext()
    vi.stubGlobal('window', {
      AudioContext: vi.fn(() => ctx)
    })

    const project = createSampleProject(false) // 1 bar at 120 BPM = 2.0 seconds
    const engine = new AudioEngine(
      () => project,
      () => INSTRUMENTS
    )
    const playStateEvents: boolean[] = []
    const unsubscribe = engine.onPlayStateChange((playing) => playStateEvents.push(playing))

    engine.play()
    expect(engine.getIsPlaying()).toBe(true)
    expect(playStateEvents).toEqual([true])

    // Move past 2.0s and fire scheduler interval
    ctx.currentTime = 2.5
    vi.advanceTimersByTime(30)
    expect(engine.getIsPlaying()).toBe(false)
    expect(engine.getCurrentTick()).toBe(0)
    expect(playStateEvents).toEqual([true, false])

    // Seeking to end and pressing play resets to 0
    engine.seek(TICKS_PER_BAR)
    expect(engine.getCurrentTick()).toBe(TICKS_PER_BAR)
    engine.play()
    expect(engine.getCurrentTick()).toBe(0)
    expect(playStateEvents).toEqual([true, false, true])

    unsubscribe()
    engine.dispose()
    expect(playStateEvents).toEqual([true, false, true])
  })

  it('stays silent on playback and preview when a track references a missing instrument', () => {
    vi.useFakeTimers()
    const ctx = createFakeAudioContext()
    vi.stubGlobal('window', {
      AudioContext: vi.fn(() => ctx)
    })

    const project = createSampleProject(false)
    project.tracks[0].instrumentId = 'missing-pack:unknown-lead'
    project.tracks[1].muted = true

    const engine = new AudioEngine(
      () => project,
      () => INSTRUMENTS
    )

    engine.previewNote(project.tracks[0], 60)
    expect(ctx._oscillators).toHaveLength(0)

    engine.play()
    expect(ctx._oscillators).toHaveLength(0)
    engine.dispose()
  })
})

describe('WavExporter.export', () => {
  it('renders audible tracks via OfflineAudioContext, skips missing instruments, and encodes valid WAV bytes', async () => {
    const fakeCtx = createFakeAudioContext()
    const renderedBuffer = {
      numberOfChannels: 2,
      sampleRate: 44100,
      getChannelData: () => new Float32Array([0.1, -0.1, 0.2, -0.2])
    }

    const OfflineAudioContextMock = vi.fn(() => ({
      ...fakeCtx,
      startRendering: vi.fn(async () => renderedBuffer)
    }))
    vi.stubGlobal('OfflineAudioContext', OfflineAudioContextMock)

    const project = createSampleProject(true)
    project.tracks[1].muted = true // muted track should be skipped

    const exporter = new WavExporter()
    const bytes = await exporter.export(project, INSTRUMENTS)

    expect(OfflineAudioContextMock).toHaveBeenCalledTimes(1)
    expect(fakeCtx._oscillators).toHaveLength(1) // only synth note rendered; muted drum skipped
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE')

    // Missing instrument should produce zero oscillators (silent)
    const silentCtx = createFakeAudioContext()
    vi.stubGlobal(
      'OfflineAudioContext',
      vi.fn(() => ({
        ...silentCtx,
        startRendering: vi.fn(async () => renderedBuffer)
      }))
    )
    const missingProject = createSampleProject(true)
    missingProject.tracks[0].instrumentId = 'missing-pack:lead'
    missingProject.tracks[1].muted = true
    await exporter.export(missingProject, INSTRUMENTS)
    expect(silentCtx._oscillators).toHaveLength(0)

    // Long cymbal hit near bar end extends render frame count beyond fixed +0.8s tail
    const cymbalCtx = createFakeAudioContext()
    const cymbalOfflineMock = vi.fn(() => ({
      ...cymbalCtx,
      startRendering: vi.fn(async () => renderedBuffer)
    }))
    vi.stubGlobal('OfflineAudioContext', cymbalOfflineMock)

    const cymbalProject = createSampleProject(false)
    cymbalProject.tracks[0].muted = true
    cymbalProject.tracks[1].notes = [
      { id: 'c1', pitch: 8, startTick: TICKS_PER_BAR - PPQN, durationTick: 120, velocity: 0.9 }
    ]
    await exporter.export(cymbalProject, INSTRUMENTS)
    // 1 bar at 120 BPM = 2.0s; cymbal at beat 4 (1.5s) + 1.85s decay + 0.06s = 3.41s > 2.8s
    const [, renderedFrames, sampleRate] = cymbalOfflineMock.mock.calls[0] as unknown as [
      number,
      number,
      number
    ]
    expect(renderedFrames / sampleRate).toBeGreaterThan(3.3)
  })
})
