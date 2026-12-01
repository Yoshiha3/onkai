import { midiToFrequency } from '@core/musicMath'
import type { SynthParams, SynthWaveform } from '@core/types'
import type { AudioVoice, VoiceTriggerParams } from '../types'

const VALID_WAVEFORMS = new Set<SynthWaveform>(['sine', 'square', 'sawtooth', 'triangle'])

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

    const osc = context.createOscillator()
    osc.type = VALID_WAVEFORMS.has(cfg.waveform) ? cfg.waveform : DEFAULT_SYNTH.waveform
    osc.frequency.setValueAtTime(midiToFrequency(pitch), startTime)
    if (
      typeof cfg.detuneCents === 'number' &&
      Number.isFinite(cfg.detuneCents) &&
      cfg.detuneCents !== 0
    ) {
      osc.detune.setValueAtTime(cfg.detuneCents, startTime)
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

    if (
      typeof cfg.filterCutoff === 'number' &&
      Number.isFinite(cfg.filterCutoff) &&
      cfg.filterCutoff > 0
    ) {
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(cfg.filterCutoff, startTime)
      osc.connect(filter)
      filter.connect(env)
    } else {
      osc.connect(env)
    }

    env.connect(destination)
    osc.start(startTime)
    osc.stop(releaseEnd + 0.02)
  }
}
