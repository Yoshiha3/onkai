import { secondsToTicks, ticksToSeconds } from '@core/musicMath'
import { getTrackTypeSpec } from '@core/trackTypes'
import { TICKS_PER_BAR, type InstrumentDef, type Project, type Track } from '@core/types'
import { collectScheduledNotes, computeNoteDurationSeconds, MASTER_GAIN } from './scheduler'
import type { NoteTriggerEvent } from './types'
import { createDefaultVoiceRegistry, type VoiceRegistry } from './VoiceRegistry'

const LOOKAHEAD_MS = 25
const SCHEDULE_AHEAD_SEC = 0.12
const STOP_FADE_SEC = 0.015

export class AudioEngine {
  private context: AudioContext | null = null
  private masterGain: GainNode | null = null
  private playbackBus: GainNode | null = null
  private trackGainNodes = new Map<string, GainNode>()
  private analyser: AnalyserNode | null = null
  private readonly voiceRegistry: VoiceRegistry

  private isPlaying = false
  private timerId: ReturnType<typeof setInterval> | null = null

  /** Monotonic absolute ticks (never wrap backward while playing) */
  private currentAbsTick = 0
  private lastTickUpdateTime = 0
  private scheduledUntilAbsTick = 0

  private getProject: () => Project
  private getInstruments: () => readonly InstrumentDef[]
  private listeners = new Set<(event: NoteTriggerEvent) => void>()
  private playStateListeners = new Set<(isPlaying: boolean) => void>()
  private seekListeners = new Set<(tick: number) => void>()

  constructor(
    getProject: () => Project,
    getInstruments: () => readonly InstrumentDef[],
    voiceRegistry: VoiceRegistry = createDefaultVoiceRegistry()
  ) {
    this.getProject = getProject
    this.getInstruments = getInstruments
    this.voiceRegistry = voiceRegistry
  }

  private ensureContext(): AudioContext {
    if (!this.context) {
      const AudioCtx = window.AudioContext
      this.context = new AudioCtx()
      this.masterGain = this.context.createGain()
      this.masterGain.gain.value = MASTER_GAIN

      this.analyser = this.context.createAnalyser()
      this.analyser.fftSize = 1024
      this.analyser.smoothingTimeConstant = 0.82

      this.masterGain.connect(this.analyser)
      this.analyser.connect(this.context.destination)
    }
    if (this.context.state === 'suspended') {
      void this.context.resume()
    }
    return this.context
  }

  private ensurePlaybackBus(ctx: AudioContext): GainNode {
    if (!this.playbackBus) {
      const bus = ctx.createGain()
      bus.gain.value = 1
      if (this.masterGain) {
        bus.connect(this.masterGain)
      }
      this.playbackBus = bus
    }
    return this.playbackBus
  }

  private getTrackGainNode(ctx: AudioContext, track: Track): GainNode {
    const bus = this.ensurePlaybackBus(ctx)
    let node = this.trackGainNodes.get(track.id)
    if (!node) {
      node = ctx.createGain()
      node.connect(bus)
      this.trackGainNodes.set(track.id, node)
    }
    node.gain.value = track.volume
    return node
  }

  private resetPlaybackBus(): void {
    const prevBus = this.playbackBus
    this.playbackBus = null
    this.trackGainNodes.clear()
    if (!prevBus) return

    if (
      this.context &&
      typeof prevBus.gain.setValueAtTime === 'function' &&
      typeof prevBus.gain.linearRampToValueAtTime === 'function'
    ) {
      const now = this.context.currentTime
      prevBus.gain.setValueAtTime(prevBus.gain.value, now)
      prevBus.gain.linearRampToValueAtTime(0, now + STOP_FADE_SEC)
      if (typeof prevBus.disconnect === 'function') {
        setTimeout(() => {
          try {
            prevBus.disconnect()
          } catch {
            // Ignore disconnect failures after context close
          }
        }, 30)
      }
      return
    }

    prevBus.gain.value = 0
    if (typeof prevBus.disconnect === 'function') {
      prevBus.disconnect()
    }
  }

  onNoteTrigger(listener: (event: NoteTriggerEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  onPlayStateChange(listener: (isPlaying: boolean) => void): () => void {
    this.playStateListeners.add(listener)
    return () => this.playStateListeners.delete(listener)
  }

  onSeek(listener: (tick: number) => void): () => void {
    this.seekListeners.add(listener)
    return () => this.seekListeners.delete(listener)
  }

  private notifyPlayStateChange(playing: boolean): void {
    for (const listener of this.playStateListeners) {
      listener(playing)
    }
  }

  private notifySeek(tick: number): void {
    for (const listener of this.seekListeners) {
      listener(tick)
    }
  }

  getWaveformData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false
    this.analyser.getByteTimeDomainData(target)
    return true
  }

  getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false
    this.analyser.getByteFrequencyData(target)
    return true
  }

  getIsPlaying(): boolean {
    return this.isPlaying
  }

  getCurrentTick(): number {
    const project = this.getProject()
    const totalTicks = project.bars * TICKS_PER_BAR
    if (totalTicks <= 0) return 0

    let absTick = this.currentAbsTick
    if (this.isPlaying && this.context) {
      const elapsedSec = Math.max(0, this.context.currentTime - this.lastTickUpdateTime)
      absTick += secondsToTicks(elapsedSec, project.bpm)
    }

    if (project.loopEnabled) {
      return ((absTick % totalTicks) + totalTicks) % totalTicks
    }
    return Math.min(totalTicks, absTick)
  }

  seek(tick: number): void {
    const project = this.getProject()
    const totalTicks = project.bars * TICKS_PER_BAR
    const clamped = Math.max(0, Math.min(totalTicks, tick))
    this.currentAbsTick = clamped
    this.scheduledUntilAbsTick = clamped
    if (this.context) {
      this.lastTickUpdateTime = this.context.currentTime
    }
    if (this.isPlaying) {
      this.resetPlaybackBus()
    }
    this.notifySeek(clamped)
  }

  play(): void {
    if (this.isPlaying) return
    const ctx = this.ensureContext()
    const project = this.getProject()
    const totalTicks = project.bars * TICKS_PER_BAR
    if (totalTicks > 0) {
      if (project.loopEnabled) {
        this.currentAbsTick = ((this.currentAbsTick % totalTicks) + totalTicks) % totalTicks
      } else if (this.currentAbsTick >= totalTicks) {
        this.currentAbsTick = 0
      }
    }
    this.lastTickUpdateTime = ctx.currentTime
    this.scheduledUntilAbsTick = this.currentAbsTick
    this.isPlaying = true
    this.notifyPlayStateChange(true)

    this.scheduleLoop()
    if (this.isPlaying) {
      this.timerId = setInterval(() => this.scheduleLoop(), LOOKAHEAD_MS)
    }
  }

  pause(): void {
    if (!this.isPlaying) return
    this.currentAbsTick = this.getCurrentTick()
    this.scheduledUntilAbsTick = this.currentAbsTick
    this.isPlaying = false
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
    this.resetPlaybackBus()
    this.notifyPlayStateChange(false)
  }

  stop(): void {
    this.pause()
    this.currentAbsTick = 0
    this.scheduledUntilAbsTick = 0
    this.notifySeek(0)
  }

  previewNote(track: Track, pitch: number, durationSeconds = 0.22): void {
    const instrument = this.getInstruments().find((i) => i.id === track.instrumentId)
    if (!instrument) return
    const ctx = this.ensureContext()
    if (!this.masterGain) return

    const trackGain = ctx.createGain()
    trackGain.gain.value = track.volume
    trackGain.connect(this.masterGain)

    const now = ctx.currentTime + 0.005
    const voice = this.voiceRegistry.get(track.type)
    voice.trigger({
      context: ctx,
      destination: trackGain,
      pitch,
      startTime: now,
      durationSeconds,
      velocity: getTrackTypeSpec(track.type).previewVelocity,
      instrument
    })
  }

  private scheduleLoop(): void {
    if (!this.isPlaying || !this.context || !this.masterGain) return
    const ctx = this.context
    const project = this.getProject()
    const totalTicks = project.bars * TICKS_PER_BAR
    if (totalTicks <= 0) return

    const now = ctx.currentTime
    const elapsedSec = Math.max(0, now - this.lastTickUpdateTime)
    const playheadAbsTick = this.currentAbsTick + secondsToTicks(elapsedSec, project.bpm)

    if (!project.loopEnabled && playheadAbsTick >= totalTicks) {
      this.stop()
      return
    }

    this.currentAbsTick = playheadAbsTick
    this.lastTickUpdateTime = now

    const lookaheadTicks = secondsToTicks(SCHEDULE_AHEAD_SEC, project.bpm)
    const windowStartAbs = Math.max(this.scheduledUntilAbsTick, playheadAbsTick)
    const windowEndAbs = playheadAbsTick + lookaheadTicks

    if (windowEndAbs <= windowStartAbs) return

    const scheduled = collectScheduledNotes(project, windowStartAbs, windowEndAbs)
    const instruments = this.getInstruments()

    for (const item of scheduled) {
      const instrument = instruments.find((i) => i.id === item.track.instrumentId)
      if (!instrument) continue

      const deltaTicks = item.absTick - playheadAbsTick
      const startTime = Math.max(now, now + ticksToSeconds(deltaTicks, project.bpm))
      const durationSeconds = computeNoteDurationSeconds(item.note.durationTick, project.bpm)

      const trackGain = this.getTrackGainNode(ctx, item.track)

      const voice = this.voiceRegistry.get(item.track.type)
      voice.trigger({
        context: ctx,
        destination: trackGain,
        pitch: item.note.pitch,
        startTime,
        durationSeconds,
        velocity: item.note.velocity,
        instrument
      })

      const evt: NoteTriggerEvent = {
        trackId: item.track.id,
        colorIndex: item.track.colorIndex,
        note: item.note,
        scheduledTime: startTime
      }
      for (const listener of this.listeners) {
        listener(evt)
      }
    }

    this.scheduledUntilAbsTick = windowEndAbs
  }

  dispose(): void {
    this.stop()
    this.resetPlaybackBus()
    this.listeners.clear()
    this.playStateListeners.clear()
    if (this.context) {
      void this.context.close()
      this.context = null
      this.masterGain = null
      this.analyser = null
    }
  }
}
