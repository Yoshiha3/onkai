import { midiToFrequency } from '@core/musicMath'
import type { LfsrNoiseMode, SynthParams } from '@core/types'
import type { AudioVoice, VoiceTriggerParams } from '../types'
import {
  configureOscillatorWaveform,
  createQuantizeShaper,
  getLfsrNoiseBuffer,
  lfsrClockFreqForMidiPitch,
  normalizeQuantizeSteps
} from './chipWaveforms'

const DEFAULT_SYNTH: SynthParams = {
  waveform: 'sine',
  attack: 0.01,
  decay: 0.15,
  sustain: 0.55,
  release: 0.2,
  gainScale: 0.85
}

function safeNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export class SynthVoice implements AudioVoice {
  readonly type = 'synth' as const

  trigger(params: VoiceTriggerParams): void {
    const { context, destination, pitch, startTime, durationSeconds, velocity, instrument } = params
    const cfg = instrument?.synth ?? DEFAULT_SYNTH

    let sourceNode: AudioScheduledSourceNode
    if (cfg.waveform === 'lfsr-noise') {
      const mode: LfsrNoiseMode = cfg.noiseMode === 'metallic' ? 'metallic' : 'normal'
      const buffer = getLfsrNoiseBuffer(context, mode)
      const noise = context.createBufferSource()
      noise.buffer = buffer
      noise.loop = true
      const clockFreq = lfsrClockFreqForMidiPitch(pitch, mode)
      noise.playbackRate.setValueAtTime(
        Math.max(0.005, clockFreq / Math.max(1, buffer.sampleRate)),
        startTime
      )
      sourceNode = noise
    } else {
      const osc = context.createOscillator()
      configureOscillatorWaveform(context, osc, cfg.waveform, cfg.duty, 'sine')
      osc.frequency.setValueAtTime(midiToFrequency(pitch), startTime)
      if (
        typeof cfg.detuneCents === 'number' &&
        Number.isFinite(cfg.detuneCents) &&
        cfg.detuneCents !== 0
      ) {
        osc.detune.setValueAtTime(cfg.detuneCents, startTime)
      }
      sourceNode = osc
    }

    const env = context.createGain()
    const safeVelocity = Math.max(0, Math.min(1, safeNumber(velocity, 0.8)))
    const gainScale = Math.max(0, safeNumber(cfg.gainScale, 0.8))
    const sustain = Math.max(0, Math.min(1, safeNumber(cfg.sustain, DEFAULT_SYNTH.sustain)))
    const peakGain = Math.max(0.001, safeVelocity * gainScale * 0.35)
    const sustainGain = Math.max(0.0005, peakGain * sustain)

    const attackEnd = startTime + Math.max(0.002, safeNumber(cfg.attack, DEFAULT_SYNTH.attack))
    const decayEnd = attackEnd + Math.max(0.005, safeNumber(cfg.decay, DEFAULT_SYNTH.decay))
    const noteOffTime = Math.max(attackEnd, startTime + Math.max(0.005, durationSeconds))
    const releaseEnd = noteOffTime + Math.max(0.01, safeNumber(cfg.release, DEFAULT_SYNTH.release))

    env.gain.setValueAtTime(0.0001, startTime)
    env.gain.linearRampToValueAtTime(peakGain, attackEnd)
    if (decayEnd < noteOffTime) {
      env.gain.exponentialRampToValueAtTime(sustainGain, decayEnd)
      env.gain.setValueAtTime(sustainGain, noteOffTime)
    } else if (noteOffTime > attackEnd) {
      env.gain.exponentialRampToValueAtTime(sustainGain, noteOffTime)
    }
    env.gain.exponentialRampToValueAtTime(0.0001, releaseEnd)

    let chainTail: AudioNode = sourceNode

    if (cfg.waveform === 'lfsr-noise' && typeof context.createWaveShaper === 'function') {
      // Snap Web Audio's linear interpolation back to crisp hardware +1/-1 LFSR steps
      const holdShaper = createQuantizeShaper(context, 2)
      chainTail.connect(holdShaper)
      chainTail = holdShaper
    }

    const quantizeSteps = normalizeQuantizeSteps(cfg.quantizeSteps)
    if (
      quantizeSteps !== null &&
      cfg.waveform !== 'lfsr-noise' &&
      typeof context.createWaveShaper === 'function'
    ) {
      const shaper = createQuantizeShaper(context, quantizeSteps)
      chainTail.connect(shaper)
      chainTail = shaper
    }

    if (
      typeof cfg.filterCutoff === 'number' &&
      Number.isFinite(cfg.filterCutoff) &&
      cfg.filterCutoff > 0
    ) {
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(cfg.filterCutoff, startTime)
      chainTail.connect(filter)
      chainTail = filter
    }

    chainTail.connect(env)
    env.connect(destination)
    sourceNode.start(startTime)
    sourceNode.stop(releaseEnd + 0.02)
  }
}
