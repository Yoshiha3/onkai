import { describe, expect, it, vi } from 'vitest'
import {
  advanceLfsr15,
  clampDuty,
  createPercussiveDecayCurve,
  createPulseFourierCoeffs,
  createQuantizeCurve,
  generateLfsrSamples,
  lfsrClockFreqForMidiPitch
} from '@audio/voices/chipWaveforms'
import { DrumVoice } from '@audio/voices/DrumVoice'
import { SynthVoice } from '@audio/voices/SynthVoice'
import type { InstrumentDef } from '@core/types'

function createMockAudioContext() {
  const createdOscs: Array<{
    type: string
    setPeriodicWave: ReturnType<typeof vi.fn>
    frequency: {
      setValueAtTime: ReturnType<typeof vi.fn>
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>
    }
    detune: { setValueAtTime: ReturnType<typeof vi.fn> }
    connect: ReturnType<typeof vi.fn>
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
  }> = []
  const createdBuffers: Array<{
    buffer: AudioBuffer | null
    loop: boolean
    playbackRate: { setValueAtTime: ReturnType<typeof vi.fn> }
    connect: ReturnType<typeof vi.fn>
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
  }> = []
  const createdShapers: Array<{
    curve: Float32Array | null
    oversample: string
    connect: ReturnType<typeof vi.fn>
  }> = []
  const createdFilters: Array<{
    type: string
    frequency: {
      setValueAtTime: ReturnType<typeof vi.fn>
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>
    }
    Q: { setValueAtTime: ReturnType<typeof vi.fn> }
    connect: ReturnType<typeof vi.fn>
  }> = []

  const createPeriodicWave = vi.fn((real: Float32Array, imag: Float32Array) => ({
    real,
    imag
  }))

  const context = {
    sampleRate: 44100,
    createPeriodicWave,
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine',
        setPeriodicWave: vi.fn(),
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        detune: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      }
      createdOscs.push(osc)
      return osc
    }),
    createBuffer: vi.fn((_channels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length)
      return {
        length,
        sampleRate,
        getChannelData: () => data
      }
    }),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null,
        loop: false,
        playbackRate: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      }
      createdBuffers.push(src)
      return src
    }),
    createWaveShaper: vi.fn(() => {
      const shaper = {
        curve: null,
        oversample: 'none',
        connect: vi.fn()
      }
      createdShapers.push(shaper)
      return shaper
    }),
    createBiquadFilter: vi.fn(() => {
      const filter = {
        type: 'lowpass',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn()
      }
      createdFilters.push(filter)
      return filter
    }),
    createGain: vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setValueCurveAtTime: vi.fn()
      },
      connect: vi.fn()
    }))
  } as unknown as BaseAudioContext

  return {
    context,
    destination: {} as AudioNode,
    createPeriodicWave,
    createdOscs,
    createdBuffers,
    createdShapers,
    createdFilters
  }
}

describe('chipWaveforms pure DSP helpers', () => {
  it('computes accurate band-limited pulse Fourier coefficients by duty cycle', () => {
    expect(clampDuty(0.01)).toBe(0.05)
    expect(clampDuty(0.99)).toBe(0.95)
    expect(clampDuty(undefined)).toBe(0.5)

    // 50% square wave has zero even harmonics
    const d50 = createPulseFourierCoeffs(0.5, 16)
    expect(Math.abs(d50.real[1])).toBeGreaterThan(0.6)
    expect(Math.abs(d50.real[2])).toBeLessThan(1e-6)
    expect(Math.abs(d50.real[4])).toBeLessThan(1e-6)

    // 25% pulse wave has strong 2nd harmonic and zero 4th harmonic
    const d25 = createPulseFourierCoeffs(0.25, 16)
    expect(Math.abs(d25.real[2])).toBeGreaterThan(0.3)
    expect(Math.abs(d25.real[4])).toBeLessThan(1e-6)
  })

  it('produces exact 93-step periodic metallic LFSR and long-period normal LFSR', () => {
    expect(advanceLfsr15(0, false)).toBe(advanceLfsr15(1, false))

    const metallic = generateLfsrSamples(93 * 3, true)
    for (let i = 0; i < 93; i++) {
      expect(metallic[i]).toBe(metallic[i + 93])
      expect(metallic[i]).toBe(metallic[i + 186])
      expect(Math.abs(metallic[i])).toBe(1)
    }

    const normal = generateLfsrSamples(512, false)
    let matchesAt93 = 0
    for (let i = 0; i < 93; i++) {
      if (normal[i] === normal[i + 93]) matchesAt93++
    }
    expect(matchesAt93).toBeLessThan(93)

    // Warmed-up initial attack should have both +1 and -1 within the first 8 steps (no DC stall)
    const head = Array.from(normal.slice(0, 8))
    expect(head).toContain(1)
    expect(head).toContain(-1)
  })

  it('creates discrete staircase quantization curve with exact step count', () => {
    const curve = createQuantizeCurve(16, 2048)
    const unique = new Set(Array.from(curve, (v) => v.toFixed(4)))
    expect(unique.size).toBe(16)
    expect(curve[0]).toBeCloseTo(-1, 5)
    expect(curve[curve.length - 1]).toBeCloseTo(1, 5)
  })

  it('maps metallic LFSR MIDI pitch to musical clock rate (freq * 93)', () => {
    // A4 = 440 Hz -> 440 * 93 = 40920 Hz
    expect(lfsrClockFreqForMidiPitch(69, 'metallic')).toBeCloseTo(440 * 93, 1)
    expect(lfsrClockFreqForMidiPitch(69, 'normal')).toBeCloseTo(440 * 16, 1)

    const decayCurve = createPercussiveDecayCurve(0.8, 1.6, 32)
    expect(decayCurve[0]).toBeCloseTo(0.0001, 4)
    expect(decayCurve[1]).toBeCloseTo(0.8, 4)
    expect(decayCurve[16]).toBeLessThan(0.4)
    expect(decayCurve[31]).toBeCloseTo(0.0001, 4)
  })
})

describe('SynthVoice & DrumVoice 8-bit synthesis', () => {
  it('triggers pulse PeriodicWave, quantized triangle WaveShaper, and LFSR noise in SynthVoice', () => {
    const mock = createMockAudioContext()
    const synth = new SynthVoice()

    const pulseInst: InstrumentDef = {
      id: 'pulse-25',
      name: 'Pulse 25%',
      type: 'synth',
      synth: {
        waveform: 'pulse',
        duty: 0.25,
        attack: 0.005,
        decay: 0.1,
        sustain: 0.6,
        release: 0.05
      }
    }
    synth.trigger({
      context: mock.context,
      destination: mock.destination,
      pitch: 60,
      startTime: 0.1,
      durationSeconds: 0.25,
      velocity: 0.8,
      instrument: pulseInst
    })
    expect(mock.createPeriodicWave).toHaveBeenCalledTimes(1)
    expect(mock.createdOscs[0].setPeriodicWave).toHaveBeenCalledTimes(1)

    const triInst: InstrumentDef = {
      id: 'tri-4bit',
      name: '4-Bit Triangle',
      type: 'synth',
      synth: {
        waveform: 'triangle',
        quantizeSteps: 16,
        attack: 0.003,
        decay: 0.05,
        sustain: 0.9,
        release: 0.03
      }
    }
    synth.trigger({
      context: mock.context,
      destination: mock.destination,
      pitch: 48,
      startTime: 0.5,
      durationSeconds: 0.25,
      velocity: 0.8,
      instrument: triInst
    })
    expect(mock.createdShapers).toHaveLength(1)
    expect(mock.createdOscs[1].connect).toHaveBeenCalledWith(mock.createdShapers[0])

    const noiseInst: InstrumentDef = {
      id: 'lfsr-metallic',
      name: 'Chip Noise (Metallic)',
      type: 'synth',
      synth: {
        waveform: 'lfsr-noise',
        noiseMode: 'metallic',
        attack: 0.002,
        decay: 0.1,
        sustain: 0.5,
        release: 0.04
      }
    }
    synth.trigger({
      context: mock.context,
      destination: mock.destination,
      pitch: 69,
      startTime: 1.0,
      durationSeconds: 0.2,
      velocity: 0.8,
      instrument: noiseInst
    })
    expect(mock.createdBuffers).toHaveLength(1)
    expect(mock.createdBuffers[0].loop).toBe(true)
    expect(mock.createdBuffers[0].playbackRate.setValueAtTime).toHaveBeenCalledWith(
      (440 * 93) / 44100,
      1.0
    )
  })

  it('triggers clocked LFSR noise without mandatory filter and quantized pulse tones in DrumVoice', () => {
    const mock = createMockAudioContext()
    const drum = new DrumVoice()

    const kit: InstrumentDef = {
      id: 'chip-kit',
      name: 'Chip Kit',
      type: 'drum',
      drum: {
        lanes: [
          {
            id: 'kick',
            label: 'Chip Kick',
            tone: {
              waveform: 'pulse',
              duty: 0.25,
              quantizeSteps: 16,
              startFreq: 180,
              endFreq: 45,
              pitchDecay: 0.08,
              decay: 0.16
            },
            noise: {
              source: 'lfsr-metallic',
              clockFreq: 8800,
              followNoteDuration: true,
              decay: 0.08,
              gain: 0.5
            }
          }
        ]
      }
    }

    drum.trigger({
      context: mock.context,
      destination: mock.destination,
      pitch: 0,
      startTime: 0.2,
      durationSeconds: 0.35,
      velocity: 0.9,
      instrument: kit
    })

    expect(mock.createdOscs).toHaveLength(1)
    expect(mock.createdOscs[0].setPeriodicWave).toHaveBeenCalledTimes(1)
    // 1 shaper for quantized drum tone + 1 zero-order-hold 2-level shaper for LFSR noise
    expect(mock.createdShapers).toHaveLength(2)
    expect(mock.createdBuffers).toHaveLength(1)
    expect(mock.createdBuffers[0].playbackRate.setValueAtTime).toHaveBeenCalledWith(
      8800 / 44100,
      0.2
    )
    // followNoteDuration uses durationSeconds (0.35) rather than fixed decay (0.08)
    expect(mock.createdBuffers[0].stop).toHaveBeenCalledWith(0.2 + 0.35 + 0.02)
    // Raw clocked LFSR drum noise skips BiquadFilter when filterType/filterFreq are omitted
    expect(mock.createdFilters).toHaveLength(0)
  })
})
