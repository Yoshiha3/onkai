import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodePcmChannelsToWav, WavExporter } from '@audio/exporters/WavExporter'
import type { AudioVoice } from '@audio/types'
import { VoiceRegistry } from '@audio/VoiceRegistry'
import { PPQN, TICKS_PER_BAR, type InstrumentDef, type Project } from '@core/types'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('encodePcmChannelsToWav', () => {
  it('writes a valid 16-bit stereo PCM WAV header and non-silent audio payload', () => {
    const sampleRate = 44100
    const numFrames = 4410 // 0.1s
    const left = new Float32Array(numFrames)
    const right = new Float32Array(numFrames)

    for (let i = 0; i < numFrames; i++) {
      const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5
      left[i] = sample
      right[i] = sample
    }

    const wav = encodePcmChannelsToWav([left, right], sampleRate)
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)

    const riff = String.fromCharCode(wav[0], wav[1], wav[2], wav[3])
    const wave = String.fromCharCode(wav[8], wav[9], wav[10], wav[11])
    const fmt = String.fromCharCode(wav[12], wav[13], wav[14], wav[15])
    const data = String.fromCharCode(wav[36], wav[37], wav[38], wav[39])

    expect(riff).toBe('RIFF')
    expect(wave).toBe('WAVE')
    expect(fmt).toBe('fmt ')
    expect(data).toBe('data')
    expect(view.getUint16(20, true)).toBe(1) // PCM
    expect(view.getUint16(22, true)).toBe(2) // Stereo
    expect(view.getUint32(24, true)).toBe(sampleRate)
    expect(view.getUint16(34, true)).toBe(16) // 16-bit
    expect(view.getUint32(40, true)).toBe(numFrames * 2 * 2)
    expect(wav.byteLength).toBe(44 + numFrames * 4)

    // Verify signal is non-silent and within 16-bit bounds
    let maxAbs = 0
    for (let i = 44; i < wav.byteLength; i += 2) {
      const val = Math.abs(view.getInt16(i, true))
      if (val > maxAbs) maxAbs = val
    }
    expect(maxAbs).toBeGreaterThan(10000)
    expect(maxAbs).toBeLessThanOrEqual(32767)
  })
})

describe('WavExporter', () => {
  const instruments: InstrumentDef[] = [
    {
      id: 'long-pad',
      name: 'Long Pad',
      type: 'synth',
      synth: {
        waveform: 'sine',
        attack: 0.01,
        decay: 0.1,
        sustain: 0.8,
        release: 1.5
      }
    }
  ]

  function stubOfflineAudioContext() {
    const capturedLengths: number[] = []
    const fakeGain = { gain: { value: 0 }, connect: vi.fn() }
    const OfflineAudioContextMock = vi.fn(
      (channels: number, length: number, sampleRate: number) => {
        capturedLengths.push(length)
        return {
          destination: {},
          createGain: vi.fn(() => fakeGain),
          startRendering: vi.fn(async () => ({
            numberOfChannels: channels,
            sampleRate,
            getChannelData: () => new Float32Array(length)
          }))
        }
      }
    )
    vi.stubGlobal('OfflineAudioContext', OfflineAudioContextMock)
    return capturedLengths
  }

  function createExporter(): WavExporter {
    const voiceRegistry = new VoiceRegistry()
    const silentSynth: AudioVoice = { type: 'synth', trigger: vi.fn() }
    const silentDrum: AudioVoice = { type: 'drum', trigger: vi.fn() }
    voiceRegistry.register(silentSynth, true)
    voiceRegistry.register(silentDrum)
    return new WavExporter(voiceRegistry)
  }

  function createTestProject(loopEnabled: boolean, bpm = 120, withLongTailNote = true): Project {
    return {
      title: 'Export Tail Test',
      bpm,
      bars: 1,
      loopEnabled,
      tracks: [
        {
          id: 't1',
          name: 'Pad',
          type: 'synth',
          instrumentId: 'long-pad',
          colorIndex: 0,
          volume: 0.8,
          muted: false,
          solo: false,
          notes: withLongTailNote
            ? [
                {
                  id: 'n1',
                  pitch: 60,
                  startTick: TICKS_PER_BAR - PPQN,
                  durationTick: PPQN,
                  velocity: 0.8
                }
              ]
            : []
        }
      ]
    }
  }

  it('exports exact song length with no trailing tail when loopEnabled is true', async () => {
    const capturedLengths = stubOfflineAudioContext()
    const exporter = createExporter()

    // 1 bar at 120 BPM = 2.0s -> 88,200 frames even with a 1.5s release note at the end
    await exporter.export(createTestProject(true, 120, true), instruments)
    expect(capturedLengths[0]).toBe(88200)

    // Non-integer frame count (1 bar at 130 BPM = 240 / 130 s) uses Math.round
    await exporter.export(createTestProject(true, 130, true), instruments)
    expect(capturedLengths[1]).toBe(Math.round((240 / 130) * 44100))
  })

  it('preserves trailing tail and minimum export tail when loopEnabled is false', async () => {
    const capturedLengths = stubOfflineAudioContext()
    const exporter = createExporter()

    // Without notes: song (2.0s) + MIN_EXPORT_TAIL_SEC (0.8s) = 2.8s
    await exporter.export(createTestProject(false, 120, false), instruments)
    expect(capturedLengths[0]).toBe(Math.ceil(2.8 * 44100))

    // With long-release note ending at bar end (2.0s) + tail (1.5 + 0.05 = 1.55s) = 3.55s
    await exporter.export(createTestProject(false, 120, true), instruments)
    expect(capturedLengths[1]).toBe(Math.ceil(3.55 * 44100))
  })
})
