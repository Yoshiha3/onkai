import { describe, expect, it, vi } from 'vitest'
import { TICKS_PER_BAR, type InstrumentDef, type Project, type ProjectVersion } from '@core/types'
import {
  type PreviewAudioEngineLike,
  VersionPreviewController
} from '@renderer/versionPreviewAudio'

function createFakeEngine() {
  let playing = false
  let currentTick = 0
  const stateListeners = new Set<(playing: boolean) => void>()

  const engine: PreviewAudioEngineLike & {
    simulateEnd(): void
    playSpy: ReturnType<typeof vi.fn>
    stopSpy: ReturnType<typeof vi.fn>
    seekSpy: ReturnType<typeof vi.fn>
  } = {
    playSpy: vi.fn(),
    stopSpy: vi.fn(),
    seekSpy: vi.fn(),
    play() {
      this.playSpy()
      playing = true
      for (const l of stateListeners) l(true)
    },
    stop() {
      this.stopSpy()
      playing = false
      currentTick = 0
      for (const l of stateListeners) l(false)
    },
    seek(tick: number) {
      this.seekSpy(tick)
      currentTick = tick
    },
    getCurrentTick() {
      return currentTick
    },
    getIsPlaying() {
      return playing
    },
    onPlayStateChange(listener) {
      stateListeners.add(listener)
      return () => stateListeners.delete(listener)
    },
    simulateEnd() {
      playing = false
      currentTick = 0
      for (const l of stateListeners) l(false)
    }
  }

  return engine
}

function makeVersion(id: string, name: string, bpm = 120, bars = 4): ProjectVersion {
  return {
    id,
    name,
    updatedAtMs: 1_000,
    bpm,
    bars,
    loopEnabled: true,
    tracks: []
  }
}

describe('VersionPreviewController', () => {
  it('plays versions exclusively, stops the previous version and main playback before switching, and seeks cleanly', () => {
    const engine = createFakeEngine()
    let observedProject: Project | null = null
    const onBeforePlay = vi.fn()
    const instruments: InstrumentDef[] = []

    const controller = new VersionPreviewController({
      createEngine: (getProject) => {
        const wrapped = {
          ...engine,
          play() {
            observedProject = getProject()
            engine.play()
          }
        }
        return wrapped
      },
      resolveInstruments: () => instruments,
      onBeforePlay
    })

    const changes: Array<string | null> = []
    const unsub = controller.subscribe((id) => changes.push(id))

    const v1 = makeVersion('ver-1', 'バージョン 1', 110, 4)
    const v2 = makeVersion('ver-2', 'バージョン 2', 140, 8)

    // Start v1 at bar 2 (1920 ticks)
    controller.play('My Song', v1, TICKS_PER_BAR)
    expect(onBeforePlay).toHaveBeenCalledTimes(1)
    expect(controller.getPlayingVersionId()).toBe('ver-1')
    expect(controller.getCurrentTick()).toBe(TICKS_PER_BAR)
    expect(observedProject).toMatchObject({ title: 'My Song', bpm: 110, loopEnabled: false })

    // Seek while playing matching version updates tick; seeking another version is ignored
    controller.seek('ver-2', 480)
    expect(controller.getCurrentTick()).toBe(TICKS_PER_BAR)
    controller.seek('ver-1', 2400)
    expect(controller.getCurrentTick()).toBe(2400)

    // Starting v2 stops v1 first and notifies only once with 'ver-2' (no intermediate null flicker)
    controller.play('My Song', v2, 0)
    expect(engine.stopSpy).toHaveBeenCalledTimes(1)
    expect(controller.getPlayingVersionId()).toBe('ver-2')
    expect(observedProject).toMatchObject({ bpm: 140, bars: 8, loopEnabled: false })
    expect(changes).toEqual(['ver-1', 'ver-2'])

    // Natural playback completion resets playingVersionId to null
    engine.simulateEnd()
    expect(controller.getPlayingVersionId()).toBeNull()
    expect(controller.getCurrentTick()).toBe(0)
    expect(changes).toEqual(['ver-1', 'ver-2', null])

    // Playing past total ticks clamps back to 0
    controller.play('My Song', v1, v1.bars * TICKS_PER_BAR + 100)
    expect(controller.getCurrentTick()).toBe(0)

    // Explicit stop notifies once and clears state
    controller.stop()
    expect(controller.getPlayingVersionId()).toBeNull()
    expect(changes).toEqual(['ver-1', 'ver-2', null, 'ver-1', null])

    unsub()
  })
})
