import { resolveDrumLanes } from '@core/drumKits'
import type {
  DrumMetallicParams,
  DrumNoiseFilterType,
  DrumNoiseParams,
  DrumToneParams
} from '@core/types'
import type { AudioVoice, VoiceTriggerParams } from '../types'
import {
  configureOscillatorWaveform,
  createPercussiveDecayCurve,
  createQuantizeShaper,
  getLfsrNoiseBuffer,
  normalizeQuantizeSteps
} from './chipWaveforms'

const NOISE_BUFFER_DURATION_SEC = 2.4
const VALID_NOISE_FILTERS = new Set<DrumNoiseFilterType>(['highpass', 'bandpass', 'lowpass'])

function safeNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function createNoiseBuffer(context: BaseAudioContext, durationSeconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * durationSeconds))
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1
  }
  return buffer
}

export class DrumVoice implements AudioVoice {
  readonly type = 'drum' as const
  private noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>()

  private getNoiseBuffer(context: BaseAudioContext): AudioBuffer {
    let cached = this.noiseCache.get(context)
    if (!cached) {
      cached = createNoiseBuffer(context, NOISE_BUFFER_DURATION_SEC)
      this.noiseCache.set(context, cached)
    }
    return cached
  }

  trigger(params: VoiceTriggerParams): void {
    const { context, destination, pitch, startTime, durationSeconds, velocity, instrument } = params
    const lanes = resolveDrumLanes(instrument)
    const lane = lanes[pitch]
    if (!lane) return

    const kitScale = safeNumber(instrument?.drum?.gainScale, 1.0)
    const laneScale = safeNumber(lane.gainScale, 1.0)
    const baseGain =
      Math.max(0.05, Math.min(1, safeNumber(velocity, 0.8))) * 0.6 * kitScale * laneScale

    if (lane.tone) {
      this.triggerTone(context, destination, startTime, baseGain, lane.tone)
    }
    if (lane.noise) {
      this.triggerNoise(context, destination, startTime, durationSeconds, baseGain, lane.noise)
    }
    if (lane.metallic) {
      this.triggerMetallic(context, destination, startTime, baseGain, lane.metallic)
    }
  }

  private triggerTone(
    context: BaseAudioContext,
    destination: AudioNode,
    time: number,
    baseGain: number,
    cfg: DrumToneParams
  ): void {
    const osc = context.createOscillator()
    const env = context.createGain()
    const decay = Math.max(0.015, safeNumber(cfg.decay, 0.15))
    const startFreq = Math.max(20, safeNumber(cfg.startFreq, 120))
    const gainLevel = Math.max(0.001, baseGain * safeNumber(cfg.gain, 1.0))

    configureOscillatorWaveform(context, osc, cfg.waveform, cfg.duty, 'sine')
    osc.frequency.setValueAtTime(startFreq, time)
    if (
      typeof cfg.endFreq === 'number' &&
      Number.isFinite(cfg.endFreq) &&
      cfg.endFreq > 0 &&
      cfg.endFreq !== startFreq
    ) {
      const pitchDecay = Math.max(0.005, safeNumber(cfg.pitchDecay, decay * 0.5))
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, cfg.endFreq), time + pitchDecay)
    }

    env.gain.setValueAtTime(gainLevel, time)
    env.gain.exponentialRampToValueAtTime(0.001, time + decay)

    const quantizeSteps = normalizeQuantizeSteps(cfg.quantizeSteps)
    if (quantizeSteps !== null && typeof context.createWaveShaper === 'function') {
      const shaper = createQuantizeShaper(context, quantizeSteps)
      osc.connect(shaper)
      shaper.connect(env)
    } else {
      osc.connect(env)
    }

    env.connect(destination)
    osc.start(time)
    osc.stop(time + decay + 0.02)
  }

  private triggerNoise(
    context: BaseAudioContext,
    destination: AudioNode,
    time: number,
    durationSeconds: number,
    baseGain: number,
    cfg: DrumNoiseParams
  ): void {
    const offsets = cfg.burstOffsets && cfg.burstOffsets.length > 0 ? cfg.burstOffsets : [0]
    const baseDecay = Math.max(0.015, safeNumber(cfg.decay, 0.12))
    const decay =
      cfg.followNoteDuration && Number.isFinite(durationSeconds) && durationSeconds > 0
        ? Math.max(0.03, Math.min(2.4, durationSeconds))
        : baseDecay
    const gainLevel = Math.max(0.001, baseGain * safeNumber(cfg.gain, 0.6))
    const isLfsr = cfg.source === 'lfsr-normal' || cfg.source === 'lfsr-metallic'
    const hasFilter =
      cfg.filterType !== undefined ||
      (typeof cfg.filterFreq === 'number' && Number.isFinite(cfg.filterFreq))

    for (const offset of offsets) {
      const t = time + Math.max(0, safeNumber(offset, 0))
      const noise = context.createBufferSource()
      if (isLfsr) {
        const mode = cfg.source === 'lfsr-metallic' ? 'metallic' : 'normal'
        const buffer = getLfsrNoiseBuffer(context, mode)
        noise.buffer = buffer
        const defaultClock = mode === 'metallic' ? 6600 : 8800
        const clockFreq = Math.max(120, Math.min(96000, safeNumber(cfg.clockFreq, defaultClock)))
        noise.playbackRate.setValueAtTime(clockFreq / Math.max(1, buffer.sampleRate), t)
      } else {
        noise.buffer = this.getNoiseBuffer(context)
      }
      noise.loop = true

      const env = context.createGain()
      if (isLfsr && typeof env.gain.setValueCurveAtTime === 'function') {
        env.gain.setValueCurveAtTime(createPercussiveDecayCurve(gainLevel, 1.6), t, decay)
      } else {
        env.gain.setValueAtTime(gainLevel, t)
        env.gain.exponentialRampToValueAtTime(0.0008, t + decay)
      }

      let chainTail: AudioNode = noise
      if (isLfsr && typeof context.createWaveShaper === 'function') {
        // Snap interpolated buffer samples back to crisp zero-order-hold +1/-1 steps
        const holdShaper = createQuantizeShaper(context, 2)
        chainTail.connect(holdShaper)
        chainTail = holdShaper
      }

      if (!isLfsr || hasFilter) {
        const startFreq = Math.max(40, safeNumber(cfg.filterFreq, 1200))
        const filterType =
          cfg.filterType && VALID_NOISE_FILTERS.has(cfg.filterType) ? cfg.filterType : 'highpass'
        const filter = context.createBiquadFilter()
        filter.type = filterType
        filter.frequency.setValueAtTime(startFreq, t)
        if (
          typeof cfg.filterEndFreq === 'number' &&
          Number.isFinite(cfg.filterEndFreq) &&
          cfg.filterEndFreq > 0
        ) {
          filter.frequency.exponentialRampToValueAtTime(Math.max(40, cfg.filterEndFreq), t + decay)
        }
        if (typeof cfg.filterQ === 'number' && Number.isFinite(cfg.filterQ) && cfg.filterQ > 0) {
          filter.Q.setValueAtTime(cfg.filterQ, t)
        }
        chainTail.connect(filter)
        chainTail = filter
      }

      chainTail.connect(env)
      env.connect(destination)
      noise.start(t)
      noise.stop(t + decay + 0.02)
    }
  }

  private triggerMetallic(
    context: BaseAudioContext,
    destination: AudioNode,
    time: number,
    baseGain: number,
    cfg: DrumMetallicParams
  ): void {
    if (cfg.freqs.length === 0) return
    const decay = Math.max(0.02, safeNumber(cfg.decay, 0.5))
    const gainLevel = Math.max(0.001, baseGain * safeNumber(cfg.gain, 0.1))

    const hp = context.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(Math.max(40, safeNumber(cfg.filterFreq, 3200)), time)

    const env = context.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(gainLevel, time + 0.005)
    env.gain.exponentialRampToValueAtTime(0.0006, time + decay)

    hp.connect(env)
    env.connect(destination)

    for (const freq of cfg.freqs) {
      if (typeof freq !== 'number' || !Number.isFinite(freq)) continue
      const osc = context.createOscillator()
      osc.type = 'square'
      osc.frequency.setValueAtTime(Math.max(20, freq), time)
      osc.connect(hp)
      osc.start(time)
      osc.stop(time + decay + 0.05)
    }
  }
}
