import { AudioEngine } from '@audio/AudioEngine'
import type { VoiceRegistry } from '@audio/VoiceRegistry'
import { TICKS_PER_BAR, type InstrumentDef, type Project, type ProjectVersion } from '@core/types'
import { projectFromVersion } from '@core/versions'

export interface PreviewAudioEngineLike {
  play(): void
  stop(): void
  seek(tick: number): void
  getCurrentTick(): number
  getIsPlaying(): boolean
  onPlayStateChange(listener: (playing: boolean) => void): () => void
}

export interface VersionPreviewControllerOptions {
  createEngine: (
    getProject: () => Project,
    getInstruments: () => readonly InstrumentDef[]
  ) => PreviewAudioEngineLike
  resolveInstruments: (project: Project) => readonly InstrumentDef[]
  onBeforePlay?: () => void
}

const EMPTY_PREVIEW_PROJECT: Project = {
  title: '',
  bpm: 120,
  bars: 1,
  loopEnabled: false,
  tracks: []
}

/**
 * Manages exclusive, seekable audio preview playback for project versions
 * independently from the main editor AudioEngine playhead.
 */
export class VersionPreviewController {
  private readonly engine: PreviewAudioEngineLike
  private readonly resolveInstruments: (project: Project) => readonly InstrumentDef[]
  private readonly onBeforePlay?: () => void
  private readonly listeners = new Set<(playingVersionId: string | null) => void>()

  private currentProject: Project = EMPTY_PREVIEW_PROJECT
  private currentInstruments: readonly InstrumentDef[] = []
  private playingVersionId: string | null = null
  private switching = false

  constructor(options: VersionPreviewControllerOptions) {
    this.resolveInstruments = options.resolveInstruments
    this.onBeforePlay = options.onBeforePlay
    this.engine = options.createEngine(
      () => this.currentProject,
      () => this.currentInstruments
    )
    this.engine.onPlayStateChange((playing) => {
      if (!playing && !this.switching && this.playingVersionId !== null) {
        this.playingVersionId = null
        this.notify()
      }
    })
  }

  getPlayingVersionId(): string | null {
    return this.playingVersionId
  }

  getCurrentTick(): number {
    return this.playingVersionId !== null ? this.engine.getCurrentTick() : 0
  }

  subscribe(listener: (playingVersionId: string | null) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.playingVersionId)
    }
  }

  play(title: string, version: ProjectVersion, startTick = 0): void {
    this.onBeforePlay?.()

    this.switching = true
    try {
      if (this.engine.getIsPlaying() || this.playingVersionId !== null) {
        this.engine.stop()
      }
      this.currentProject = projectFromVersion(title, version)
      this.currentInstruments = this.resolveInstruments(this.currentProject)
      this.playingVersionId = version.id

      const totalTicks = version.bars * TICKS_PER_BAR
      const clampedStart =
        totalTicks > 0 && startTick >= totalTicks ? 0 : Math.max(0, Math.round(startTick))
      this.engine.seek(clampedStart)
      this.engine.play()
    } finally {
      this.switching = false
    }

    if (!this.engine.getIsPlaying()) {
      this.playingVersionId = null
    }
    this.notify()
  }

  stop(): void {
    if (this.playingVersionId === null && !this.engine.getIsPlaying()) return
    this.switching = true
    try {
      this.playingVersionId = null
      this.engine.stop()
    } finally {
      this.switching = false
    }
    this.notify()
  }

  seek(versionId: string, tick: number): void {
    if (this.playingVersionId !== versionId) return
    this.engine.seek(Math.max(0, Math.round(tick)))
  }
}

export function createDefaultVersionPreviewController(options: {
  voiceRegistry: VoiceRegistry
  resolveInstruments: (project: Project) => readonly InstrumentDef[]
  onBeforePlay?: () => void
}): VersionPreviewController {
  return new VersionPreviewController({
    createEngine: (getProject, getInstruments) =>
      new AudioEngine(getProject, getInstruments, options.voiceRegistry),
    resolveInstruments: options.resolveInstruments,
    onBeforePlay: options.onBeforePlay
  })
}
