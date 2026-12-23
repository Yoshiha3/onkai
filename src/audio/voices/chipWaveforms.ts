import { midiToFrequency } from '@core/musicMath'
import type { LfsrNoiseMode, SynthWaveform } from '@core/types'

const STANDARD_OSC_WAVEFORMS = new Set<OscillatorType>(['sine', 'square', 'sawtooth', 'triangle'])

const PULSE_HARMONICS = 64
const LFSR_NORMAL_PERIOD = 32767
const LFSR_METALLIC_PERIOD = 93
const LFSR_METALLIC_REPEATS = 32
const QUANTIZE_TABLE_SIZE = 2048

const pulseWaveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>()
const lfsrBufferCache = new WeakMap<BaseAudioContext, Partial<Record<LfsrNoiseMode, AudioBuffer>>>()
const quantizeCurveCache = new Map<number, Float32Array<ArrayBuffer>>()

export function clampDuty(raw: unknown, fallback = 0.5): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  return Math.max(0.05, Math.min(0.95, raw))
}

export function normalizeQuantizeSteps(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  const steps = Math.round(raw)
  if (steps < 2) return null
  return Math.min(256, steps)
}

/**
 * Computes band-limited Fourier coefficients for an arbitrary-duty pulse wave
 * (`duty` in `(0, 1)`). Centered symmetry gives real-only cosine terms.
 */
export function createPulseFourierCoeffs(
  duty: number,
  harmonics = PULSE_HARMONICS
): { real: Float32Array<ArrayBuffer>; imag: Float32Array<ArrayBuffer> } {
  const d = clampDuty(duty)
  const count = Math.max(2, Math.round(harmonics))
  const real = new Float32Array(new ArrayBuffer((count + 1) * 4))
  const imag = new Float32Array(new ArrayBuffer((count + 1) * 4))
  for (let k = 1; k <= count; k++) {
    real[k] = (2 / (Math.PI * k)) * Math.sin(Math.PI * k * d)
  }
  return { real, imag }
}

export function getPulsePeriodicWave(context: BaseAudioContext, duty: number): PeriodicWave {
  const clamped = clampDuty(duty)
  const key = clamped.toFixed(3)
  let byDuty = pulseWaveCache.get(context)
  if (!byDuty) {
    byDuty = new Map<string, PeriodicWave>()
    pulseWaveCache.set(context, byDuty)
  }
  let cached = byDuty.get(key)
  if (!cached) {
    const { real, imag } = createPulseFourierCoeffs(clamped)
    cached = context.createPeriodicWave(real, imag)
    byDuty.set(key, cached)
  }
  return cached
}

/**
 * Advances a 15-bit linear-feedback shift register by one clock step.
 * - `metallic = false`: tap bit 1 (32,767-step pseudo-random white chip noise)
 * - `metallic = true`: tap bit 6 (93-step short-loop metallic buzz)
 */
export function advanceLfsr15(state: number, metallic: boolean): number {
  const reg = state & 0x7fff || 1
  const bit0 = reg & 1
  const tapBit = metallic ? (reg >> 6) & 1 : (reg >> 1) & 1
  const feedback = bit0 ^ tapBit
  return (reg >> 1) | (feedback << 14)
}

export function generateLfsrSamples(length: number, metallic: boolean): Float32Array<ArrayBuffer> {
  const count = Math.max(1, Math.round(length))
  const samples = new Float32Array(new ArrayBuffer(count * 4))
  // Balanced 15-bit seed (instead of sparse 0x0001) so the attack never starts with a DC stall
  let lfsr = 0x5a3c
  for (let i = 0; i < count; i++) {
    lfsr = advanceLfsr15(lfsr, metallic)
    samples[i] = (lfsr & 1) === 0 ? 1 : -1
  }
  return samples
}

export function getLfsrNoiseBuffer(context: BaseAudioContext, mode: LfsrNoiseMode): AudioBuffer {
  let byMode = lfsrBufferCache.get(context)
  if (!byMode) {
    byMode = {}
    lfsrBufferCache.set(context, byMode)
  }
  let cached = byMode[mode]
  if (!cached) {
    const metallic = mode === 'metallic'
    const length = metallic ? LFSR_METALLIC_PERIOD * LFSR_METALLIC_REPEATS : LFSR_NORMAL_PERIOD
    const samples = generateLfsrSamples(length, metallic)
    cached = context.createBuffer(1, length, context.sampleRate)
    cached.getChannelData(0).set(samples)
    byMode[mode] = cached
  }
  return cached
}

/**
 * Maps a MIDI pitch to an LFSR clock frequency (Hz).
 * In metallic mode (93-step loop), scaling by 93 tunes the fundamental buzzy
 * loop pitch accurately to the musical scale.
 */
export function lfsrClockFreqForMidiPitch(pitch: number, mode: LfsrNoiseMode): number {
  const freq = midiToFrequency(pitch)
  if (mode === 'metallic') {
    return Math.max(120, Math.min(96000, freq * LFSR_METALLIC_PERIOD))
  }
  return Math.max(220, Math.min(44100, freq * 16))
}

/**
 * Creates a staircase WaveShaper transfer curve with `steps` discrete levels
 * across `[-1, 1]` (e.g. `16` for 4-bit quantized retro waveforms).
 */
export function createQuantizeCurve(
  steps: number,
  tableSize = QUANTIZE_TABLE_SIZE
): Float32Array<ArrayBuffer> {
  const clampedSteps = Math.max(2, Math.min(256, Math.round(steps)))
  const cached =
    tableSize === QUANTIZE_TABLE_SIZE ? quantizeCurveCache.get(clampedSteps) : undefined
  if (cached) return cached

  const curve = new Float32Array(new ArrayBuffer(tableSize * 4))
  const maxIndex = clampedSteps - 1
  for (let i = 0; i < tableSize; i++) {
    const x = (i / (tableSize - 1)) * 2 - 1
    const level = Math.round((x + 1) * 0.5 * maxIndex)
    curve[i] = (level / maxIndex) * 2 - 1
  }

  if (tableSize === QUANTIZE_TABLE_SIZE) {
    quantizeCurveCache.set(clampedSteps, curve)
  }
  return curve
}

export function createQuantizeShaper(context: BaseAudioContext, steps: number): WaveShaperNode {
  const shaper = context.createWaveShaper()
  shaper.curve = createQuantizeCurve(steps)
  shaper.oversample = 'none'
  return shaper
}

/**
 * Generates a percussive power-law decay curve `(1 - t)^exponent` with a
 * click-free 1-step ramp-in, matching classic 8-bit noise percussion envelopes.
 */
export function createPercussiveDecayCurve(
  peakGain: number,
  exponent = 1.6,
  points = 64
): Float32Array<ArrayBuffer> {
  const count = Math.max(4, Math.round(points))
  const safePeak = Math.max(0.001, peakGain)
  const curve = new Float32Array(new ArrayBuffer(count * 4))
  curve[0] = 0.0001
  for (let i = 1; i < count; i++) {
    const progress = (i - 1) / (count - 1)
    curve[i] = Math.max(0.0001, safePeak * (1 - progress) ** exponent)
  }
  curve[count - 1] = 0.0001
  return curve
}

/**
 * Applies either a standard Web Audio oscillator type or a custom band-limited
 * pulse `PeriodicWave` with the requested duty cycle.
 */
export function configureOscillatorWaveform(
  context: BaseAudioContext,
  osc: OscillatorNode,
  waveform: SynthWaveform,
  duty?: number,
  fallback: OscillatorType = 'sine'
): void {
  if (waveform === 'pulse' && typeof context.createPeriodicWave === 'function') {
    osc.setPeriodicWave(getPulsePeriodicWave(context, clampDuty(duty)))
    return
  }
  if (waveform === 'pulse') {
    osc.type = 'square'
    return
  }
  osc.type = STANDARD_OSC_WAVEFORMS.has(waveform as OscillatorType)
    ? (waveform as OscillatorType)
    : fallback
}
