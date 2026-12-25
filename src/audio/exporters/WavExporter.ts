import { ticksToSeconds } from '@core/musicMath'
import { TICKS_PER_BAR, type InstrumentDef, type Project } from '@core/types'
import {
  collectScheduledNotes,
  computeNoteDurationSeconds,
  estimateVoiceTailSeconds,
  MASTER_GAIN
} from '../scheduler'
import type { AudioExporter } from '../types'
import { createDefaultVoiceRegistry, type VoiceRegistry } from '../VoiceRegistry'

const MIN_EXPORT_TAIL_SEC = 0.8

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i))
  }
}

/**
 * Pure PCM-to-WAV (16-bit signed integer) encoder.
 * Works in Node.js and browsers alike for easy unit testing.
 */
export function encodePcmChannelsToWav(
  channels: readonly Float32Array[],
  sampleRate: number
): Uint8Array {
  const numChannels = channels.length
  if (numChannels === 0) {
    throw new Error('At least one audio channel is required')
  }
  const numFrames = channels[0].length
  const bytesPerSample = 2 // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample
  const byteRate = sampleRate * blockAlign
  const dataSize = numFrames * blockAlign

  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  // RIFF chunk descriptor
  writeString(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(view, 8, 'WAVE')

  // fmt sub-chunk
  writeString(view, 12, 'fmt ')
  view.setUint32(16, 16, true) // PCM header size
  view.setUint16(20, 1, true) // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true) // BitsPerSample

  // data sub-chunk
  writeString(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let frame = 0; frame < numFrames; frame++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][frame]))
      const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff)
      view.setInt16(offset, int16, true)
      offset += 2
    }
  }

  return new Uint8Array(buffer)
}

export function encodeAudioBufferToWav(audioBuffer: AudioBuffer): Uint8Array {
  const channels: Float32Array[] = []
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch))
  }
  return encodePcmChannelsToWav(channels, audioBuffer.sampleRate)
}

export class WavExporter implements AudioExporter {
  readonly id = 'wav-pcm16'
  readonly label = 'WAV Audio'
  readonly extension = 'wav'

  private readonly voiceRegistry: VoiceRegistry

  constructor(voiceRegistry: VoiceRegistry = createDefaultVoiceRegistry()) {
    this.voiceRegistry = voiceRegistry
  }

  async export(project: Project, instruments: readonly InstrumentDef[]): Promise<Uint8Array> {
    const sampleRate = 44100
    const totalTicks = project.bars * TICKS_PER_BAR
    const songDurationSec = ticksToSeconds(totalTicks, project.bpm)
    const scheduled = collectScheduledNotes({ ...project, loopEnabled: false }, 0, totalTicks)
    const instrumentById = new Map(instruments.map((inst) => [inst.id, inst]))

    let renderDurationSec = project.loopEnabled
      ? songDurationSec
      : songDurationSec + MIN_EXPORT_TAIL_SEC
    const triggerItems = scheduled.flatMap((item) => {
      const instrument = instrumentById.get(item.track.instrumentId)
      if (!instrument) return []
      const startTime = ticksToSeconds(item.absTick, project.bpm)
      const durationSeconds = computeNoteDurationSeconds(item.note.durationTick, project.bpm)
      if (!project.loopEnabled) {
        const tailSec = estimateVoiceTailSeconds(item.track.type, item.note.pitch, instrument)
        const noteEndSec =
          item.track.type === 'drum'
            ? startTime + Math.max(durationSeconds, tailSec)
            : startTime + durationSeconds + tailSec
        if (noteEndSec > renderDurationSec) {
          renderDurationSec = noteEndSec
        }
      }
      return [{ track: item.track, note: item.note, instrument, startTime, durationSeconds }]
    })

    const frameCount = Math.max(
      1,
      project.loopEnabled
        ? Math.round(renderDurationSec * sampleRate)
        : Math.ceil(renderDurationSec * sampleRate)
    )
    const offline = new OfflineAudioContext(2, frameCount, sampleRate)
    const masterGain = offline.createGain()
    masterGain.gain.value = MASTER_GAIN
    masterGain.connect(offline.destination)

    const trackGains = new Map<string, GainNode>()
    for (const item of triggerItems) {
      let trackGain = trackGains.get(item.track.id)
      if (!trackGain) {
        trackGain = offline.createGain()
        trackGain.gain.value = item.track.volume
        trackGain.connect(masterGain)
        trackGains.set(item.track.id, trackGain)
      }

      const voice = this.voiceRegistry.get(item.track.type)
      voice.trigger({
        context: offline,
        destination: trackGain,
        pitch: item.note.pitch,
        startTime: item.startTime,
        durationSeconds: item.durationSeconds,
        velocity: item.note.velocity,
        instrument: item.instrument
      })
    }

    const rendered = await offline.startRendering()
    return encodeAudioBufferToWav(rendered)
  }
}
